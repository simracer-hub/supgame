// Eclipse's STAT CONTROL screen (pause menu > Stat control, only while playing him).
// Sliders for his power, speed and jump height, and his ORBIT SHIELD on/off, so in a
// game with friends he can look like any other hero. Only he sees this screen.
import { html, uiRoot, onPress, onTap } from './dom.js';
import { tune, saveTune, TUNE_LIMITS, TUNE_DEFAULT, TUNE_BLEND } from '../heroes/eclipseTune.js';

const ROWS = [
  ['power', 'Power', 'how hard your attacks hit', 0.05],
  ['speed', 'Speed', 'running and flying', 0.05],
  ['jump', 'Jump height', 'how high you jump', 0.05],
  ['health', 'Health', 'how many hits you can take with the shield off', 0.05],
];

export function showStatControl(session, back) {
  const el = html(`
    <div class="screen stat-ctl">
      <div class="panel set-panel sc-panel">
        <div class="set-head"><h2 class="comic-title">Stat control</h2><button class="btn set-done" data-a="done">Done</button></div>
        <p class="sc-tip">\ud83d\udd12 Only you can see this. Turn your stats down so nobody guesses who they\u2019re playing with. 100% is your full level.</p>
        <div class="set-body scroll">
          ${ROWS.map(([k, label, sub, step]) => `<div class="set-row"><label>${label}<small>${sub}</small></label><input type="range" data-k="${k}" min="${TUNE_LIMITS[k][0]}" max="${TUNE_LIMITS[k][1]}" step="${step}"><span class="set-val" data-v="${k}"></span></div>`).join('')}
          <div class="set-row"><label>Orbit shield<small>on: no damage and hits bounce back \u00b7 off: you get hurt like everyone else</small></label><button class="set-tog" data-k="shield"><i></i></button></div>
          <div class="set-row"><label>Super speed<small>on: hold the stick right over to run and fly much faster \u00b7 off: ordinary speed</small></label><button class="set-tog" data-k="rush"><i></i></button></div>
          <div class="set-row sc-presets"><button class="btn small" data-p="blend">Blend in</button><button class="btn small" data-p="full">Full power</button></div>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  const draw = () => {
    for (const r of el.querySelectorAll('input[type=range]')) r.value = tune[r.dataset.k];
    for (const v of el.querySelectorAll('[data-v]')) v.textContent = Math.round(tune[v.dataset.v] * 100) + '%';
    el.querySelector('[data-v=health]').textContent += ` \u00b7 ${session.hero.maxHp} HP`;
    for (const b of el.querySelectorAll('.set-tog')) b.classList.toggle('on', tune[b.dataset.k]);
  };
  const apply = () => {
    saveTune();
    session.retune();
    draw();
  };
  for (const r of el.querySelectorAll('input[type=range]')) {
    r.addEventListener('input', () => {
      tune[r.dataset.k] = +r.value;
      apply();
    });
    r.addEventListener('keydown', (e) => e.stopPropagation()); // arrow keys move the slider, not the hero
  }
  for (const b of el.querySelectorAll('.set-tog')) onTap(b, () => { tune[b.dataset.k] = !tune[b.dataset.k]; apply(); });
  for (const b of el.querySelectorAll('[data-p]')) onPress(b, () => { Object.assign(tune, b.dataset.p === 'blend' ? TUNE_BLEND : TUNE_DEFAULT); apply(); });
  onPress(el.querySelector('[data-a=done]'), () => { el.remove(); back?.(); });
  draw();
  return el;
}
