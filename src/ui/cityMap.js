// The city map: a rotating minimap in the corner of the HUD and a full-screen top-down
// map (tap the minimap, M on a keyboard, Select on a controller). The full map shows
// districts (fogged until explored), hero beacons, the active event, landmarks and the
// hero. Tap a lit beacon to fast travel there.
//
// The minimap is one canvas inside a clipped circle that only moves with a CSS transform
// (compositor work, no per-frame drawing); it is redrawn when the map state changes.
import { html, uiRoot, onPress } from './dom.js';
import { drawCity, toMap } from '../map/mapImage.js';
import { mapState, LAND_DISTRICTS } from '../map/mapState.js';
import { BEACON_LIST } from '../world/beacons.js';
import { showScanList } from '../void/scanList.js';
import { DISTRICTS, PLACES, CITY_HALF, districtAt } from '../world/map.js';
import { ACTIVITIES, TYPE_INFO } from '../game/activities.js';
import { ui } from './uiScale.js';
import { playUiPop } from '../audio/audio.js';

const MINI = 768; // minimap canvas: 0.5 px per metre (the 150 px circle shows ~300 m)
const hexs = (n) => '#' + n.toString(16).padStart(6, '0');
const pct = (v) => (((v + CITY_HALF) / (CITY_HALF * 2)) * 100).toFixed(2) + '%';

// district label positions (roughly the middle of each district)
const LABELS = {
  docks: [-520, -40], oldtown: [-272, -150], downtown: [16, -178], heights: [0, -600],
  park: [-40, 430], industrial: [372, 52], outskirts: [616, -250],
};
const POIS = [
  ['bank', 'Novaport Bank'], ['marketSquare', 'Market Square'], ['station', 'Station'], ['cinema', 'Cinema'],
  ['mall', 'Shopping Centre'], ['code67', 'Code 67'], ['foodTruck', 'Food Truck'], ['containerYard', 'Container Yard'],
  ['ferrisWheel', 'Funfair'], ['pettingZoo', 'Petting Zoo'], ['skatepark', 'Skatepark'], ['pitch', 'Football Pitch'],
  ['foodFactory', 'Food Factory'], ['scrapyard', 'Scrapyard'], ['quarry', 'Quarry'], ['turbines', 'Wind Turbines'],
];

// ------------------------------------------------------------------ minimap
export class Minimap {
  /** @param {HTMLElement} el the HUD's .minimap  @param {object} s session */
  constructor(el, s) {
    this.s = s;
    this.el = el;
    el.classList.add('live');
    this.clip = html(`<div class="mm-clip"><div class="mm-layer"><canvas width="${MINI}" height="${MINI}"></canvas><i class="mm-ev"></i><i class="mm-mis"></i></div></div>`);
    el.prepend(this.clip);
    this.layer = this.clip.querySelector('.mm-layer');
    this.canvas = this.clip.querySelector('canvas');
    this.evEl = this.clip.querySelector('.mm-ev');
    this.misEl = this.clip.querySelector('.mm-mis');
    this._misOn = false; this._misX = -1; this._misY = -1;
    this.beaconEls = BEACON_LIST.map((b) => {
      const d = html(`<b class="mm-beacon" style="left:${toMap(b.x, MINI)}px;top:${toMap(b.z, MINI)}px;--c:${hexs(b.color)}"></b>`);
      this.layer.appendChild(d);
      return d;
    });
    this._v = -1;
    this._x = 1e9; this._z = 1e9; this._a = 1e9;
    this._evOn = false; this._evX = -1; this._evY = -1;
  }

  redraw() {
    const s = this.s;
    drawCity(this.canvas.getContext('2d'), MINI, { world: s.arena.world, builder: s.arena.builder, explored: mapState.explored, detail: false });
    for (let i = 0; i < BEACON_LIST.length; i++) this.beaconEls[i].classList.toggle('lit', mapState.isLit(BEACON_LIST[i].id));
  }

  /** Render rate. Only writes styles when something moved enough to see. */
  update(x, z, yaw, ev, mis = null) {
    if (this._v !== mapState.v) {
      this._v = mapState.v;
      this.redraw();
    }
    const px = Math.round(toMap(x, MINI) * 2) / 2, pz = Math.round(toMap(z, MINI) * 2) / 2;
    const a = Math.round(yaw * 200) / 200;
    if (px !== this._x || pz !== this._z || a !== this._a) {
      this._x = px; this._z = pz; this._a = a;
      this.layer.style.transform = `translate(75px,75px) rotate(${-a}rad) translate(${-px}px,${-pz}px)`;
    }
    const on = !!ev;
    if (on !== this._evOn) {
      this._evOn = on;
      this.evEl.style.display = on ? 'block' : 'none';
    }
    if (on) {
      const ex = Math.round(toMap(ev.x, MINI)), ey = Math.round(toMap(ev.z, MINI));
      if (ex !== this._evX || ey !== this._evY) {
        this._evX = ex; this._evY = ey;
        this.evEl.style.left = ex + 'px';
        this.evEl.style.top = ey + 'px';
      }
    }
    const mOn = !!mis;
    if (mOn !== this._misOn) {
      this._misOn = mOn;
      this.misEl.style.display = mOn ? 'block' : 'none';
    }
    if (mOn) {
      const mx = Math.round(toMap(mis.x, MINI)), my = Math.round(toMap(mis.z, MINI));
      if (mx !== this._misX || my !== this._misY) {
        this._misX = mx; this._misY = my;
        this.misEl.style.left = mx + 'px';
        this.misEl.style.top = my + 'px';
      }
    }
  }

  /** Multiplayer: teammates (or opponents) as coloured dots. list: [{ x, z, color }] */
  setPlayers(list) {
    const els = this.plEls || (this.plEls = []);
    for (let i = 0; i < Math.max(list.length, els.length); i++) {
      let d = els[i];
      const p = list[i];
      if (!p) {
        if (d && d._on) { d.style.display = 'none'; d._on = false; }
        continue;
      }
      if (!d) {
        d = els[i] = html('<i class="mm-pl"></i>');
        d._x = d._y = -1;
        this.layer.appendChild(d);
      }
      if (!d._on) { d.style.display = 'block'; d._on = true; }
      if (d._c !== p.color) { d._c = p.color; d.style.background = p.color; }
      const x = Math.round(toMap(p.x, MINI)), y = Math.round(toMap(p.z, MINI));
      if (x !== d._x || y !== d._y) {
        d._x = x; d._y = y;
        d.style.left = x + 'px';
        d.style.top = y + 'px';
      }
    }
  }

  destroy() {
    this.clip.remove();
    this.el.classList.remove('live');
  }
}

// ------------------------------------------------------------------ full-screen map
const MAX_ZOOM = 5;
/**
 * Drag, pinch, mouse wheel and +/- buttons. The picture grows but the markers keep their
 * size, so crowded ones spread apart. Phones open zoomed in on the hero.
 */
function zoomable(frame, hp) {
  const world = frame.querySelector('.cm-world');
  const scale = frame.querySelector('.cm-scale');
  const [plus, minus] = frame.querySelectorAll('.cm-zoom button');
  let z = 1, cx = 0.5, cy = 0.5; // zoom, and the map point (0..1) in the middle of the frame
  const apply = () => {
    const h = 0.5 / z;
    cx = Math.min(1 - h, Math.max(h, cx));
    cy = Math.min(1 - h, Math.max(h, cy));
    world.style.width = world.style.height = z * 100 + '%';
    world.style.left = (0.5 - cx * z) * 100 + '%';
    world.style.top = (0.5 - cy * z) * 100 + '%';
    // the scale bar keeps about the same length and changes its number
    const m = z >= 3 ? 50 : z >= 1.6 ? 100 : 200;
    scale.style.width = (m / (CITY_HALF * 2)) * z * 100 + '%';
    scale.querySelector('span').textContent = m + ' m';
    plus.classList.toggle('off', z >= MAX_ZOOM);
    minus.classList.toggle('off', z <= 1);
  };
  /** Zoom by k, keeping the map point under (fx, fy) (0..1 of the frame) where it is. */
  const zoom = (k, fx = 0.5, fy = 0.5) => {
    const mx = cx + (fx - 0.5) / z, my = cy + (fy - 0.5) / z;
    z = Math.min(MAX_ZOOM, Math.max(1, z * k));
    cx = mx - (fx - 0.5) / z;
    cy = my - (fy - 0.5) / z;
    apply();
  };
  const ptrs = new Map();
  frame.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.cm-zoom')) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }, true); // before the markers, which keep the press to themselves
  window.addEventListener('pointermove', function move(e) {
    if (!frame.isConnected) return window.removeEventListener('pointermove', move);
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const r = frame.getBoundingClientRect();
    let other = null;
    for (const [id, q] of ptrs) if (id !== e.pointerId) other = q;
    const share = other ? 0.5 : 1; // two fingers: each moves the middle by half
    cx -= ((e.clientX - p.x) / r.width / z) * share;
    cy -= ((e.clientY - p.y) / r.height / z) * share;
    if (other) {
      const d0 = Math.hypot(p.x - other.x, p.y - other.y), d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (d0 > 10 && d1 > 10) zoom(d1 / d0, ((e.clientX + other.x) / 2 - r.left) / r.width, ((e.clientY + other.y) / 2 - r.top) / r.height);
    }
    p.x = e.clientX;
    p.y = e.clientY;
    apply();
  });
  const up = function up(e) {
    ptrs.delete(e.pointerId);
    if (!frame.isConnected) for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, up, true);
  };
  for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, up, true);
  frame.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = frame.getBoundingClientRect();
    zoom(Math.exp(-e.deltaY * 0.002), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  }, { passive: false });
  onPress(plus, () => zoom(1.5));
  onPress(minus, () => zoom(1 / 1.5));
  if (ui.phone) {
    z = 2.2;
    cx = (hp.x + CITY_HALF) / (CITY_HALF * 2);
    cy = (hp.z + CITY_HALF) / (CITY_HALF * 2);
  }
  apply();
}

/**
 * @param {object} o { session, onClose(), onTravel(beacon) }
 * @returns {{ close() }}
 */
export function showCityMap({ session: s, onClose, onTravel }) {
  const nExplored = LAND_DISTRICTS.filter((d) => mapState.explored.has(d)).length;
  const nLit = BEACON_LIST.filter((b) => mapState.isLit(b.id)).length;
  const ev = s.events?.ev;
  const el = html(`
    <div class="screen city-map">
      <div class="cm-frame">
        <div class="cm-world"><canvas></canvas><div class="cm-icons"></div></div>
        <div class="cm-zoom"><button aria-label="Zoom in">+</button><button aria-label="Zoom out">\u2212</button></div>
        <div class="cm-compass"><b>N</b></div>
        <div class="cm-scale"><i></i><span>200 m</span></div>
      </div>
      <div class="cm-side panel">
        <h2 class="comic-title cm-title">Novaport City</h2>
        <div class="cm-stats">
          <div><b>${nExplored}/${LAND_DISTRICTS.length}</b> districts explored</div>
          <div><b>${nLit}/${BEACON_LIST.length}</b> hero beacons lit</div>
          ${s.shards ? `<div><b>${s.shards.found}/${s.shards.list.length}</b> data shards found</div>` : ''}
          ${s.activities ? `<div><b>${s.activities.total()}/${ACTIVITIES.length}</b> activity medals</div>` : ''}
          ${ev ? `<div class="cm-ev-line"><i></i>${ev.def.title}</div>` : ''}
          ${s.missions?.enabled ? `<div class="cm-story">\u2605 ${s.missions.storyLine()}</div>` : ''}
        </div>
        <div class="cm-legend">
          <span><i class="lg-you"></i>You</span><span><i class="lg-beacon"></i>Beacon</span>
          <span><i class="lg-ev">!</i>Alert</span><span><i class="lg-mis"></i>Story</span>
          ${s.shards ? '<span><i class="lg-shard"></i>Shard</span>' : ''}
        </div>
        <div class="cm-info">Tap a hero beacon or an activity. Light beacons by reaching the top: they unlock fast travel and hero swapping.</div>
        <button class="btn big cm-travel" style="display:none">Fast travel</button>
        ${s.voidAI?.on ? '<button class="btn cm-scans">VOID: Scanned</button>' : ''}
        <button class="btn cm-close">Back to city</button>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  // draw at the screen's real resolution (sharp on Retina iPads), capped for memory
  const scans = el.querySelector('.cm-scans');
  let list = null;
  if (scans) onPress(scans, () => { list = showScanList(s.voidAI.scanned, () => { list = null; }); });
  const cv = el.querySelector('canvas');
  const px = el.querySelector('.cm-frame').clientWidth * Math.min(3, window.devicePixelRatio || 1);
  const FULL = Math.max(768, Math.min(2048, Math.ceil(px / 256) * 256));
  cv.width = cv.height = FULL;
  drawCity(cv.getContext('2d'), FULL, { world: s.arena.world, builder: s.arena.builder, explored: mapState.explored, detail: true });
  const icons = el.querySelector('.cm-icons');
  const add = (h) => {
    const n = html(h);
    icons.appendChild(n);
    return n;
  };
  // district names
  for (const d of LAND_DISTRICTS) {
    const [x, z] = LABELS[d];
    const known = mapState.explored.has(d);
    add(`<div class="cm-district ${known ? '' : 'fog'}" style="left:${pct(x)};top:${pct(z)};--c:${hexs(DISTRICTS[d].palette.accent)}">${known ? DISTRICTS[d].name.replace(/^The /, '').replace('Skyscraper ', '') : '???'}</div>`);
  }
  // landmarks in explored districts
  for (const [id, name] of POIS) {
    const p = PLACES[id];
    if (!p) continue;
    if (!mapState.explored.has(districtAt(p.x, p.z))) continue;
    add(`<div class="cm-poi" style="left:${pct(p.x)};top:${pct(p.z)}"><i></i><span>${name}</span></div>`);
  }
  // data shards already found
  if (s.shards) for (const sh of s.shards.list) if (sh.taken) add(`<div class="cm-shard" style="left:${pct(sh.x)};top:${pct(sh.z)}"></div>`);
  // the active event
  if (ev) add(`<div class="cm-event" style="left:${pct(s.events.mx)};top:${pct(s.events.mz)}">!</div>`);
  // story mission (next marker or current objective)
  const mp = s.missions?.mapPoint();
  if (mp) add(`<div class="cm-mission" style="left:${pct(mp.x)};top:${pct(mp.z)}"></div>`);
  // the hero
  const hp = s.ctrl.pos;
  add(`<div class="cm-you" style="left:${pct(hp.x)};top:${pct(hp.z)}"></div>`);
  add(`<div class="cm-player" style="left:${pct(hp.x)};top:${pct(hp.z)};transform:translate(-50%,-50%) rotate(${s.ctrl.heading}rad)"></div>`);
  // beacons (tappable)
  const info = el.querySelector('.cm-info');
  const travel = el.querySelector('.cm-travel');
  let chosen = null;
  const beaconEls = BEACON_LIST.map((b) => {
    const lit = mapState.isLit(b.id);
    const n = add(`<button class="cm-beacon ${lit ? 'lit' : ''}" style="left:${pct(b.x)};top:${pct(b.z)};--c:${hexs(b.color)}" aria-label="${b.name}"><span>${lit ? '\u2605' : '?'}</span></button>`);
    onPress(n, () => {
      playUiPop();
      chosen = b;
      icons.querySelectorAll('.sel').forEach((e) => e.classList.remove('sel'));
      n.classList.add('sel');
      el.classList.add('picked');
      const dist = Math.round(Math.hypot(b.x - hp.x, b.z - hp.z));
      if (lit) {
        info.innerHTML = `<b style="color:${hexs(b.color)}">${b.name}</b><br>${DISTRICTS[b.district].name} \u00b7 ${dist} m away${b.view ? '<br>The best view in Novaport.' : ''}`;
        travel.style.display = s.hero.ko > 0 ? 'none' : '';
      } else {
        info.innerHTML = `<b>${b.name}</b><br>Not lit yet \u00b7 ${dist} m away.<br>Reach the top to light it${b.view ? ' and reveal the whole city' : ''}.`;
        travel.style.display = 'none';
      }
    });
    return n;
  });
  // activities (tappable): what they are, your medal, and a ride to the start
  if (s.activities && (!s.net || s.net.coop)) for (const a of ACTIVITIES) {
    if (!mapState.explored.has(districtAt(a.x, a.z))) continue;
    const m = s.activities.medal(a);
    const n = add(`<button class="cm-act m${m}" style="left:${pct(a.x)};top:${pct(a.z)}" aria-label="${a.name}">${TYPE_INFO[a.type].icon}</button>`);
    onPress(n, () => {
      playUiPop();
      icons.querySelectorAll('.sel').forEach((e) => e.classList.remove('sel'));
      n.classList.add('sel');
      el.classList.add('picked');
      info.innerHTML = `<b>${a.name}</b><br>${a.tip || TYPE_INFO[a.type].tip}${a.type === 'sky' ? ' Flying heroes only.' : ''}<br>${s.activities.line(a)}`;
      chosen = { id: a.id, name: a.name, x: a.x, z: a.z, land: [a.x + 6, a.y, a.z], color: TYPE_INFO[a.type].color };
      travel.style.display = s.hero.ko > 0 || s.missions.active || s.activities.run ? 'none' : '';
    });
  }
  zoomable(el.querySelector('.cm-frame'), hp);
  // landmark names: if one would sit on top of another label or a beacon, move it
  // above, right or left of its dot instead (done once, when the map opens)
  const taken = [...icons.querySelectorAll('.cm-district, .cm-beacon, .cm-player')].map((e) => e.getBoundingClientRect());
  const overlap = (r) => taken.reduce((sum, t) => sum + Math.max(0, Math.min(r.right, t.right) - Math.max(r.left, t.left)) * Math.max(0, Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top)), 0);
  for (const poi of icons.querySelectorAll('.cm-poi')) {
    const span = poi.querySelector('span');
    let best = '', bestO = Infinity;
    for (const side of ['', 'up', 'right', 'left']) {
      poi.className = 'cm-poi ' + side;
      const o = overlap(span.getBoundingClientRect());
      if (o < bestO) { best = side; bestO = o; }
      if (o < 2) break;
    }
    poi.className = 'cm-poi ' + best;
    taken.push(span.getBoundingClientRect());
  }
  const onKey = (e) => {
    if (e.code !== 'KeyM' && e.code !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
    onClose();
  };
  const close = () => {
    list?.close();
    el.remove();
    window.removeEventListener('keydown', onKey, true);
  };
  // pressed straight away it would be the same key that opened the map
  setTimeout(() => el.isConnected && window.addEventListener('keydown', onKey, true), 200);
  onPress(travel, () => {
    if (!chosen) return;
    close();
    onTravel(chosen);
  });
  onPress(el.querySelector('.cm-close'), () => {
    close();
    onClose();
  });
  return { el, close };
}

