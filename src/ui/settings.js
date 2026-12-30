// Settings, How to play and Credits screens (from the title screen and the pause menu).
import { html, uiRoot, onPress, onTap, toast, confirmBox } from './dom.js';
import { settings, setSetting, resetSettings } from '../core/settings.js';
import { ROSTER } from '../heroes/registry.js';
import { LAYOUTS, saveCustomLayout } from '../input/buttons.js';

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Row builders: each returns HTML; wire() hooks them up afterwards. */
const slider = (key, label, min, max, step, fmt) =>
  `<div class="set-row"><label>${label}</label><input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}"><span class="set-val" data-v="${key}" data-fmt="${fmt}"></span></div>`;
const toggle = (key, label) =>
  `<div class="set-row"><label>${label}</label><button class="set-tog" data-k="${key}"><i></i></button></div>`;
const choice = (key, label, opts) =>
  `<div class="set-row"><label>${label}</label><div class="set-seg" data-k="${key}">${opts.map(([v, t]) => `<button data-val="${v}">${t}</button>`).join('')}</div></div>`;

const FMT = {
  pct: (v) => Math.round(v * 100) + '%',
  deg: (v) => Math.round(v) + '\u00b0',
  x: (v) => (+v).toFixed(1) + '\u00d7',
};

/**
 * @param {object} o { inGame, onClose, onEditControls, onHowTo, onCredits, onNewGame, onTutorial }
 */
export function showSettings(o) {
  const el = html(`
    <div class="screen settings-screen">
      <div class="panel set-panel">
        <div class="set-head"><h2 class="comic-title">Settings</h2><button class="btn small set-reset" data-a="reset">Reset to default</button><button class="btn set-done" data-a="close">Done</button></div>
        <div class="set-body scroll">
          <h3>Sound</h3>
          ${slider('musicVolume', 'Music volume', 0, 1, 0.05, 'pct')}
          ${slider('sfxVolume', 'Sound effects volume', 0, 1, 0.05, 'pct')}
          <h3>View and camera</h3>
          ${choice('defaultView', 'Default view', [['third', 'Third person'], ['first', 'First person']])}
          ${slider('fov', 'First-person field of view', 70, 100, 1, 'deg')}
          ${toggle('headBob', 'Head bob (first person)')}
          ${slider('screenShake', 'Screen shake', 0, 1, 0.05, 'pct')}
          ${slider('camSensitivity', 'Camera sensitivity', 0.3, 2.5, 0.1, 'x')}
          ${toggle('invertY', 'Invert up/down look')}
          <h3>Controls</h3>
          ${toggle('leftHanded', 'Left-handed layout (buttons on the left)')}
          ${toggle('floatingJoystick', 'Floating joystick (appears where you touch)')}
          ${toggle('autoAim', 'Auto-aim')}
          ${toggle('lockSwitch', 'Lock-on jumps to the next enemy')}
          ${'vibrate' in navigator ? toggle('haptics', 'Vibrate on hits') : ''}
          ${slider('buttonScale', 'Button size', 0.7, 1.4, 0.05, 'pct')}
          ${slider('buttonOpacity', 'Button opacity', 0.2, 1, 0.05, 'pct')}
          <div class="set-row"><label>Move and resize buttons</label><button class="btn small" data-a="edit">Edit controls</button></div>
          <h3>VOID (Eclipse\u2019s AI)</h3>
          ${toggle('voidVoice', 'VOID speaks out loud')}
          ${choice('voidChat', 'How much VOID talks', [['quiet', 'Quiet'], ['normal', 'Normal'], ['chatty', 'Chatty']])}
          ${toggle('voidHud', 'VOID\u2019s holographic display')}
          <h3>Multiplayer chat</h3>
          ${toggle('filterWords', 'Filter rude words (shows **** instead)')}
          <h3>Game</h3>
          ${choice('dayNight', 'Day and night', [['cycle', 'Cycle'], ['day', 'Always day'], ['night', 'Always night']])}
          ${choice('weather', 'Weather', [['auto', 'Changes'], ['clear', 'Sunny'], ['cloudy', 'Cloudy'], ['fog', 'Fog'], ['rain', 'Rain'], ['storm', 'Storm']])}
          ${choice('heroIntros', 'Hero intros', [['always', 'Always'], ['first', 'First time only'], ['off', 'Off']])}
          ${choice('quality', 'Graphics quality', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']])}
          ${choice('fps', 'Frame rate', [[60, '60 fps'], [120, '120 fps (ProMotion)']])}
          <div class="set-links">
            <button class="btn small" data-a="howto">How to play</button>
            ${o.onTutorial ? '<button class="btn small" data-a="tutorial">Play the tutorial</button>' : ''}
            <button class="btn small" data-a="credits">Credits</button>
            ${o.onNewGame ? '<button class="btn small danger" data-a="newgame">Start a new game</button>' : ''}
          </div>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);

  const refresh = () => {
    for (const r of el.querySelectorAll('input[type=range]')) r.value = settings[r.dataset.k];
    for (const v of el.querySelectorAll('.set-val')) v.textContent = FMT[v.dataset.fmt](settings[v.dataset.v]);
    for (const t of el.querySelectorAll('.set-tog')) t.classList.toggle('on', !!settings[t.dataset.k]);
    for (const s of el.querySelectorAll('.set-seg')) for (const b of s.children) b.classList.toggle('sel', String(settings[s.dataset.k]) === b.dataset.val);
  };
  for (const r of el.querySelectorAll('input[type=range]')) {
    r.addEventListener('input', () => {
      setSetting(r.dataset.k, parseFloat(r.value));
      refresh();
    });
  }
  for (const t of el.querySelectorAll('.set-tog')) onTap(t, () => { setSetting(t.dataset.k, !settings[t.dataset.k]); refresh(); });
  for (const s of el.querySelectorAll('.set-seg')) {
    for (const b of s.children) {
      onTap(b, () => {
        const v = b.dataset.val;
        setSetting(s.dataset.k, s.dataset.k === 'fps' ? +v : v);
        if (s.dataset.k === 'fps' && +v === 120) toast('120 fps needs a 120 Hz screen (ProMotion iPads and iPhones, some Android phones); others stay at 60.');
        refresh();
      });
    }
  }
  const close = () => { el.remove(); o.onClose?.(); };
  onPress(el.querySelector('[data-a=close]'), close);
  const hide = (fn) => () => {
    el.style.display = 'none';
    fn(() => { el.style.display = ''; refresh(); });
  };
  onTap(el.querySelector('[data-a=edit]'), hide((back) => o.onEditControls?.(back)));
  onTap(el.querySelector('[data-a=howto]'), hide((back) => showHowTo(back)));
  onTap(el.querySelector('[data-a=credits]'), hide((back) => showCredits(back)));
  onTap(el.querySelector('[data-a=reset]'), () => confirmBox('Reset settings?', 'Every setting, and where your buttons are, goes back to how it was when you first got the game. Your level, coins and story are not touched.', 'Reset', 'Cancel', () => {
    resetSettings();
    saveCustomLayout({});
    refresh();
    toast('Settings are back to default');
  }));
  const tut = el.querySelector('[data-a=tutorial]');
  if (tut) onTap(tut, () => { el.remove(); o.onTutorial(); });
  const ng = el.querySelector('[data-a=newgame]');
  if (ng) {
    onTap(ng, () => confirmBox('Start again?', 'This wipes your level, upgrades, colours, data shards, story and map on this device. Your settings stay.', 'Wipe and restart', 'Keep my game', () => {
      el.remove();
      o.onNewGame();
    }));
  }
  refresh();
  return el;
}

// ------------------------------------------------------------------ how to play
function layoutPic(name, def) {
  const L = LAYOUTS[name];
  const btns = Object.entries(L).filter(([k]) => !['team', 'context'].includes(k) && !(name === 'default' && k === 'punch')).map(([k, b]) => {
    const label = (name === 'default' && def?.[k]) || b.label;
    return `<div class="ht-btn" style="right:${b.r * 0.42}px;bottom:${b.b * 0.42}px;width:${b.size * 0.42}px;height:${b.size * 0.42}px"><span>${esc(label)}</span></div>`;
  }).join('');
  return `<div class="ht-screen"><div class="ht-joy"><span>MOVE</span></div><div class="ht-look">Drag here to look around</div>${btns}</div>`;
}

export function showHowTo(back) {
  const el = html(`
    <div class="screen howto-screen">
      <div class="panel ht-panel">
        <div class="set-head"><h2 class="comic-title">How to play</h2><button class="btn set-done" data-a="close">Back</button></div>
        <div class="set-body scroll">
          <div class="ht-grid">
            <div><h3>Every hero</h3>${layoutPic('default')}
              <ul>
                <li><b>Joystick</b> (left thumb) moves. <b>Drag the right side</b> to turn the camera.</li>
                <li><b>ATTACK</b> basic attack, <b>SPECIAL</b> power with a cooldown, <b>MOVE</b> the hero's move ability.</li>
                <li><b>ULT</b> lights up when your ultimate is charged: hit enemies to fill it.</li>
                <li><b>JUMP</b> (hold to fly for flyers), <b>DOWN</b> to fly down. <b>ACTION</b> appears for grab, throw and hero swap.</li>
                <li>Glizzy Gobbler and Curry Muncher have an extra <b>PUNCH</b> button for close fights.</li>
                <li>The button above SPECIAL is a <b>second special</b>, different for every hero.</li>
                <li><b>DODGE</b> dashes out of the way. Dodge just before a hit lands for a <b>PERFECT DODGE</b>: time slows and your next hit is stronger.</li>
                <li>Vexmor's <b>CYCLE</b> picks his special; <b>SHIELD</b> blocks.</li>
              </ul>
            </div>
            <div><h3>Eclipse</h3>${layoutPic('eclipse')}
              <ul>
                <li><b>FLY</b> hold to rise. <b>GRIP</b>: tap something to lift it, swipe to throw.</li>
                <li><b>WARP</b>: turn it on, then tap anywhere to teleport (again and again); tap WARP to turn it off. <b>FREEZE</b> stops time until tapped again.</li>
                <li><b>SLOW</b> and <b>FAST</b> change how fast the whole city runs (tap again for normal). <b>Hold REWIND</b> to play the last ten seconds backwards, falling buildings and all.</li>
                <li><b>SLAM</b> gets bigger each time in a row. <b>BLAST</b> fires shards in every direction. <b>SUPERNOVA</b>.</li>
                <li><b>PUNCH</b> for close fights, <b>DODGE</b> to dash out of the way.</li>
                <li>Four buttons switch your power type: <b>ECLIPSE</b> (the ones above), <b>SHADOW</b>, <b>COSMOS</b> and <b>RUIN</b>. Your other buttons change to match.</li>
                <li>SHADOW: <b>ARMY</b> calls your shadow soldiers out (or in). <b>ARISE</b>: enemies knocked out nearby join you for good, and rank up as they fight. There is no limit, and any that get beaten come back. <b>GUARD / HUNT / HOLD</b> is their order.</li>
                <li><b>SWAP</b> places with a soldier. <b>SPIKES</b> tear along the ground. <b>GRASP</b> grabs a whole crowd. <b>SHADE</b> makes you a shadow nobody can see.</li>
                <li><b>GLOAM</b> is your giant. <b>TOTALITY</b> puts the sun out: your army gets stronger and everyone else slows down.</li>
                <li>COSMOS: <b>FARAWAY</b>: anything that comes near you slows down and never arrives. <b>SINK</b> drags everything into a dark star that goes where you look. <b>FLARE</b> throws everything away. <b>CORONA</b> is both at once, and goes through buildings.</li>
                <li><b>STARWELL</b>: whoever is inside can only stare at the stars. <b>ALL-SEE</b> shows everyone through walls. <b>BLINK</b> takes you straight to whoever you look at. <b>MEND</b> heals you. <b>CRUSH</b> makes punches heavier.</li>
                <li>RUIN: <b>SLICE</b> cuts from far away, and nobody sees it coming. <b>CARVE</b> cuts deeper the tougher they are, but only up close. <b>WEB</b> cracks the ground open. <b>PYRE</b> is an arrow of fire. <b>SPLIT</b> cuts through whole buildings.</li>
                <li><b>SHRINE</b> raises a black shrine that cuts up everything near it, again and again. Use <b>PYRE</b> while it stands for a much bigger fire. <b>POUNCE</b> dashes through a crowd. <b>REGROW</b> heals you. <b>LEARN</b> turns your ring one notch. Everyone you keep hitting in RUIN takes more each time.</li>
                <li><b>TITAN</b> makes you 60 m tall until you tap it again (<b>SHRINK</b>). Buildings you walk into come down, but landmarks stop you. <b>PUNCH</b> smashes what is in front of you, <b>STOMP</b> shakes the whole street, <b>GRAB</b> rips up a building (tap again to <b>THROW</b> it), hold <b>BEAM</b> to burn what you look at, <b>ROAR</b> stuns everyone around and <b>LEAP</b> jumps several blocks.</li>
                <li>The <b>ring</b> on your back learns each kind of attack that hits you (this matters with the orbit shield off in Stat control). Every moon that lights up means that attack hurts less, and with all six lit it does nothing. A new kind of attack starts from zero.</li>
              </ul>
            </div>
          </div>
          <h3>Gestures</h3>
          <ul>
            <li><b>Tap an enemy</b> to lock the camera on. Tap again to let go.</li>
            <li><b>Eye button</b> switches first person / third person. <b>Tap the minimap</b> for the full map.</li>
            <li><b>Two-finger tap</b> anywhere pauses. On the map: drag to move, pinch or use + and \u2212 to zoom, tap a lit beacon to fast travel.</li>
          </ul>
          <h3>Moving fast</h3>
          <ul>
            <li>Tap <b>SPRINT</b> to run or fly faster. It stays on until you stop, or tap it again.</li>
            <li><b>Smash through buildings:</b> turn on SPRINT and run straight at one, or fly at it at speed. Without SPRINT you run up the wall instead (if your hero can). The hole stays open for a while, and too many bring the building down.</li>
          </ul>
          <h3>Keyboard and controller</h3>
          <ul>
            <li><b>Keyboard:</b> WASD move, mouse look, Space jump/fly, C down, J attack, K special, L ultimate, Shift move, E action, Q cycle, H second special, N punch, Z sprint, X dodge, R lock on, B emotes, V view, M map, P or Esc pause. Eclipse: keys 1 to 7, J punch.</li>
            <li><b>Controller:</b> left stick move, right stick look (click to switch view), click the left stick while moving to sprint, A jump, X attack, Y special, B move, R2 ultimate, L2 down, LB cycle or second special, RB dodge, D-pad up action, D-pad right punch (Eclipse dodges with D-pad down), Start pause, Select map.</li>
          </ul>
          <h3>Getting stronger</h3>
          <ul>
            <li>Events, story missions, knockouts and data shards give <b>XP</b>. Each level gives upgrade points: spend them in <b>Pause \u203a Upgrades</b>.</li>
            <li>Walk into a glowing <b>diamond</b> to start a race, delivery, balloon hunt or survival challenge. Medals pay coins.</li>
            <li>When a worn-out enemy is close, <b>ACTION</b> says <b>TAKEDOWN</b>. Enemies with a crown are <b>elites</b>: tougher, but worth more.</li>
            <li><b>Pause \u203a Journal</b> has daily challenges, achievements, wanted posters and the wardrobe (hats and trails for coins). <b>Photo mode</b> is in the pause menu too.</li>
            <li>50 <b>data shards</b> are hidden around the city. Spend them on new hero colours.</li>
            <li>Light <b>hero beacons</b> (reach the top) to fast travel and swap heroes.</li>
            <li>Hold <b>ATTACK</b> to charge a heavy hit. <b>ACTION</b> also says <b>RIDE</b> at the Ferris wheel and rollercoaster, <b>SUBWAY</b> at station entrances and <b>RACE</b> at the Outskirts start flag. Land on the elevated train's roof to ride it.</li>
          </ul>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=close]'), () => { el.remove(); back?.(); });
  return el;
}

// ------------------------------------------------------------------ credits
export function showCredits(back) {
  const heroes = ROSTER.map((h) => `<div class="cr-hero" style="--hc:${h.color}"><b>${esc(h.name)}</b><span>created by ${esc(h.player)}</span></div>`).join('');
  const el = html(`
    <div class="screen credits-screen">
      <div class="panel cr-panel">
        <div class="set-head"><h2 class="comic-title">Credits</h2><button class="btn set-done" data-a="close">Back</button></div>
        <div class="set-body scroll">
          <p class="cr-lead">Novaport Heroes was designed by our class. Every hero was dreamed up by a classmate:</p>
          <div class="cr-grid">${heroes}</div>
          <p class="cr-lead">Story, villains and the city of Novaport are all original. Everything you see and hear is made in code: no downloaded models, pictures or sounds.</p>
          <p class="cr-small">Built with Three.js, Rapier physics and PeerJS.</p>
        </div>
      </div>
    </div>`);
  uiRoot().appendChild(el);
  onPress(el.querySelector('[data-a=close]'), () => { el.remove(); back?.(); });
  return el;
}

