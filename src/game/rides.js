// Things to ride and do around the city, all through the CONTEXT button:
//  - RIDE the Ferris wheel (sit on top of a cabin) or the rollercoaster (one lap);
//    JUMP or the context button gets you off.
//  - SUBWAY: stations in every district; pick a stop and the train takes you there
//    (fast travel underground).
//  - RACE: a checkpoint race round the Outskirts roads for speed heroes, with a timer
//    and your best time saved.
// The elevated train needs none of this: land on its roof and it carries you.
import { PLACES } from '../world/map.js';
import { FERRIS } from '../world/landmarks.js';
import { COASTER_STATION } from '../world/coaster.js';
import { html, onPress, uiRoot, toast } from '../ui/dom.js';
import { sfx } from '../audio/audio.js';
import { feats, track } from './feats.js';
import { InstancedMesh, TorusGeometry, Object3D } from 'three';
import { glow } from '../renderer/materials.js';

const _o = new Object3D();

const FW = PLACES.ferrisWheel;
const FERRIS_R = 22, FERRIS_Y = 29;

export const SUBWAY = [
  { id: 'docks', name: 'Container Yard', x: -452, z: -150 },
  { id: 'oldtown', name: 'Market Square', x: -246, z: 88 },
  { id: 'downtown', name: 'Central Station', x: 62, z: 104 },
  { id: 'heights', name: 'Novaport Tower', x: 22, z: -456 },
  { id: 'park', name: 'Funfair', x: -50, z: 610 },
  { id: 'industrial', name: 'Water Tower', x: 336, z: 144 },
  { id: 'outskirts', name: 'Wind Farm', x: 600, z: -440 },
];

export const RACE = {
  start: { x: 512, z: -128 },
  rings: [[512, -40], [512, 60], [512, 160], [600, 192], [704, 160], [704, 60], [704, -40], [680, -128], [600, -128], [512, -128]],
  best: 'nvp.raceBest',
};

export class Rides {
  constructor(s) {
    this.s = s;
    this.seat = null; // 'ferris' | 'coaster'
    this.cab = 0;
    this.race = null; // { i, t, count }
    this._picker = null;
    this.ringPos = new Float32Array(RACE.rings.length * 3);
    for (let i = 0; i < RACE.rings.length; i++) {
      this.ringPos[i * 3] = RACE.rings[i][0];
      this.ringPos[i * 3 + 1] = 3.5;
      this.ringPos[i * 3 + 2] = RACE.rings[i][1];
    }
    try { this.best = +localStorage.getItem(RACE.best) || 0; } catch { this.best = 0; }
    // checkpoint rings: the next one bright, the one after it smaller
    this.rings = new InstancedMesh(new TorusGeometry(4, 0.35, 6, 24), glow(0xffd23f, 2.2, { instanced: true }), 2);
    this.rings.frustumCulled = false;
    this.rings.visible = false;
    s.scene.add(this.rings);
  }

  _showRings() {
    const r = this.race;
    const R = this.ringPos;
    const n = RACE.rings.length;
    this.rings.visible = !!r;
    if (!r) return;
    for (let k = 0; k < 2; k++) {
      const i = r.i + k;
      if (i >= n) {
        _o.scale.setScalar(0.001);
      } else {
        const o = i * 3;
        // face along the route: from the previous checkpoint to this one
        const px = i > 0 ? R[o - 3] : RACE.start.x, pz = i > 0 ? R[o - 1] : RACE.start.z;
        _o.position.set(R[o], R[o + 1] + Math.sin(this.s.time * 3 + k) * 0.2, R[o + 2]);
        _o.rotation.set(0, Math.atan2(R[o] - px, R[o + 2] - pz), 0);
        _o.scale.setScalar(k ? 0.6 : 1);
      }
      _o.updateMatrix();
      this.rings.setMatrixAt(k, _o.matrix);
    }
    this.rings.instanceMatrix.needsUpdate = true;
  }

  get seated() {
    return this.seat !== null;
  }

  // ------------------------------------------------------------------ context button
  /** Label for the context button ('' = nothing here); handles the press itself. */
  ctx(down, consume) {
    const s = this.s;
    if (down || s.missions.active) {
      if (this.seat) this.leave();
      return '';
    }
    const p = s.ctrl.pos;
    if (this.seat) {
      if (consume('context')) this.leave();
      return 'GET OFF';
    }
    // Ferris wheel: the lowest cabin
    const fi = this._lowestCab();
    const fa = (fi / 12) * Math.PI * 2 + FERRIS.phase;
    const fx = FW.x + Math.cos(fa) * FERRIS_R;
    if (Math.abs(p.x - fx) < 7 && Math.abs(p.z - FW.z) < 9 && p.y < 12) {
      if (consume('context')) this._sit('ferris', fi);
      return 'RIDE';
    }
    // rollercoaster station
    const cs = COASTER_STATION;
    if (!s.arena.coaster.running && Math.abs(p.x - cs.x) < 6 && Math.abs(p.z - cs.z) < 5 && p.y < cs.y + 4) {
      if (consume('context')) this._sit('coaster', 0);
      return 'RIDE';
    }
    // subway entrances
    for (let i = 0; i < SUBWAY.length; i++) {
      const st = SUBWAY[i];
      const dx = p.x - st.x, dz = p.z - st.z;
      if (dx * dx + dz * dz < 4.5 * 4.5 && p.y < 3) {
        if (consume('context')) this._openSubway(i);
        return 'SUBWAY';
      }
    }
    // race start
    if (!this.race) {
      const dx = p.x - RACE.start.x, dz = p.z - RACE.start.z;
      if (dx * dx + dz * dz < 7 * 7 && p.y < 6) {
        if (consume('context')) this._startRace();
        return 'RACE';
      }
    }
    return null;
  }

  // ------------------------------------------------------------------ seats
  _lowestCab() {
    let best = 0, by = 1e9;
    for (let i = 0; i < 12; i++) {
      const y = Math.sin((i / 12) * Math.PI * 2 + FERRIS.phase);
      if (y < by) { by = y; best = i; }
    }
    return best;
  }

  _sit(kind, cab) {
    const s = this.s;
    this.seat = kind;
    this.cab = cab;
    s.hero.channelEnd?.();
    if (kind === 'coaster') {
      s.arena.coaster.start();
      s.hud?.say('Hands in the air!', 1600);
    } else s.hud?.say('Great view from up here!', 1600);
    sfx('cast');
  }

  leave() {
    const s = this.s;
    const c = s.ctrl;
    this.seat = null;
    c.vel.set(0, 6, 0); // hop off
    s.hud?.say('Wheee!', 900);
  }

  /** Called instead of the controller while seated: keep the hero on the seat. */
  holdSeat(c, consume) {
    const s = this.s;
    if (consume('jump') || consume('fly')) {
      this.leave();
      return false;
    }
    if (this.seat === 'ferris') {
      const a = (this.cab / 12) * Math.PI * 2 + FERRIS.phase;
      c.pos.set(FW.x + Math.cos(a) * FERRIS_R, FERRIS_Y + Math.sin(a) * FERRIS_R + 1.2, FW.z);
    } else {
      const co = s.arena.coaster;
      c.pos.copy(co.seat);
      c.heading = co.heading;
      if (!co.running) {
        // lap over: step out onto the station deck
        this.seat = null;
        c.pos.set(COASTER_STATION.x + 3, COASTER_STATION.y + 0.1, COASTER_STATION.z - 2.4);
        s.hud?.say('Again! Again!', 1400);
        return false;
      }
    }
    c.vel.set(0, 0, 0);
    c.grounded = true;
    return true;
  }

  // ------------------------------------------------------------------ subway
  _openSubway(from) {
    const s = this.s;
    if (this._picker) return;
    const solo = !s.net;
    if (solo) {
      s.paused = true;
      s.loop.pause();
    }
    s.touch?.reset();
    const close = () => {
      this._picker?.remove();
      this._picker = null;
      if (solo) {
        s.paused = false;
        s.loop.resume();
      }
    };
    const rows = SUBWAY.map((st, i) => `<button class="btn small sub-stop${i === from ? ' here' : ''}" data-i="${i}" ${i === from ? 'disabled' : ''}>${st.name}${i === from ? ' (you are here)' : ''}</button>`).join('');
    const el = html(`
      <div class="screen subway-screen">
        <div class="panel set-panel sub-panel">
          <div class="set-head"><h2 class="comic-title">Subway</h2><button class="btn set-done" data-a="close">Back</button></div>
          <p class="sub-tip">Where to? The underground train gets you there in seconds.</p>
          <div class="sub-list">${rows}</div>
        </div>
      </div>`);
    uiRoot().appendChild(el);
    this._picker = el;
    onPress(el.querySelector('[data-a=close]'), close);
    for (const b of el.querySelectorAll('.sub-stop:not([disabled])')) {
      onPress(b, () => {
        close();
        this._travel(+b.dataset.i);
      });
    }
  }

  _travel(i) {
    const s = this.s;
    const st = SUBWAY[i];
    const w = s.arena.world;
    const x = st.x + 3, z = st.z;
    const y = w.groundHeight(x, z, 0.4, 30);
    sfx('beacon');
    const f = document.createElement('div');
    f.className = 'subway-fade';
    uiRoot().appendChild(f);
    setTimeout(() => f.remove(), 1300);
    s.ctrl.teleport(x, y + 0.1, z, Math.PI / 2);
    s.cam.snapBehind(s.ctrl.pos, Math.PI / 2, s.hero.eyeHeight);
    toast(`Next stop: ${st.name}`);
  }

  // ------------------------------------------------------------------ race
  _startRace() {
    const s = this.s;
    this.race = { i: 0, t: -3, count: 3 };
    this._showRings();
    s.hud?.setEvent('RACE', 'event');
    s.hud?.say('3...', 900);
    sfx('alert');
  }

  _endRace(won) {
    const s = this.s;
    const r = this.race;
    this.race = null;
    s.hud?.setEvent(null);
    this._showRings();
    if (!won) {
      s.hud?.showAlert('Race over', 'Too slow! Try again from the start flag.', 'fail', 'DNF');
      return;
    }
    const t = r.t;
    const best = !this.best || t < this.best;
    if (best) {
      this.best = t;
      try { localStorage.setItem(RACE.best, String(t)); } catch { /* storage off */ }
    }
    track('races');
    track('activities');
    feats.addCoins(best ? 40 : 25);
    const xp = best ? 150 : 100;
    s.gainXp(xp, true);
    s.hud?.showAlert(`${t.toFixed(2)} s`, `${best ? 'NEW BEST TIME!' : `Best: ${this.best.toFixed(2)} s`} \u00b7 +${xp} XP`, 'win', 'RACE COMPLETE!');
    s.victory?.();
  }

  update(dt) {
    const s = this.s;
    s.arena.coaster?.update(dt);
    const r = this.race;
    if (!r) return;
    if (s.missions.active) return this._endRace(false);
    r.t += dt;
    if (r.t < 0) {
      const n = Math.ceil(-r.t);
      if (n !== r.count) {
        r.count = n;
        s.hud?.say(n + '...', 900);
        sfx('alert');
      }
      return;
    }
    if (r.count !== 0) {
      r.count = 0;
      s.hud?.say('GO!', 900);
      sfx('win');
    }
    const p = s.ctrl.pos;
    const R = this.ringPos;
    const o = r.i * 3;
    const dx = p.x - R[o], dy = p.y - R[o + 1], dz = p.z - R[o + 2];
    if (dx * dx + dy * dy * 0.4 + dz * dz < 5 * 5) {
      r.i++;
      sfx('shard', p.x, p.y, p.z);
      if (r.i >= RACE.rings.length) return this._endRace(true);
    }
    if (r.t > 120) return this._endRace(false);
    const key = r.i * 10000 + Math.floor(r.t * 10);
    if (key !== r.key) { // change-only (ten times a second)
      r.key = key;
      s.hud?.setEventState(`Checkpoint ${r.i + 1}/${RACE.rings.length} \u00b7 ${r.t.toFixed(1)} s`, -1);
    }
    this._showRings();
  }

  clear() {
    this.seat = null;
    if (this.race) {
      this.race = null;
      this.s.hud?.setEvent(null);
      this._showRings();
    }
    this._picker?.remove();
    this._picker = null;
  }
}
