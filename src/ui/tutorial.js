// The Docks tutorial: step by step, a comic coach box explains one control at a time
// and a bouncing arrow points at it (the joystick side, the look side, each button,
// the view toggle, the minimap). Each step finishes when the player has done it.
// Different steps for Eclipse's own button layout.
import { html, uiRoot, onPress } from './dom.js';
import { input } from '../input/inputState.js';
import { MODE_FLY } from '../heroes/controller.js';
import { settings } from '../core/settings.js';
import { ui } from './uiScale.js';

/** Camera-turn tracking for the "look around" step (whatever the input device). */
const lookInit = (s) => (t) => { t.turn = 0; t.y = s.cam.yaw; t.p = s.cam.pitch; };
const lookDone = (s) => (t) => {
  let dy = s.cam.yaw - t.y;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  t.turn += Math.abs(dy) + Math.abs(s.cam.pitch - t.p);
  t.y = s.cam.yaw;
  t.p = s.cam.pitch;
  return t.turn > 1.4;
};

/** Step lists. target: CSS selector of a HUD element, or 'left' / 'right' screen areas. */
function defaultSteps(s) {
  const def = s.hero.def;
  const L = def.buttons || {};
  const flyer = s.ctrl.canFly;
  const st = [
    { text: 'Welcome to Novaport, hero! Put your thumb on the LEFT side and push to walk around.', target: 'left', init: (t) => { t.x0 = s.ctrl.pos.x; t.z0 = s.ctrl.pos.z; }, done: (t) => Math.hypot(s.ctrl.pos.x - t.x0, s.ctrl.pos.z - t.z0) > 7 },
    { text: 'Drag anywhere on the RIGHT side of the screen to look around.', target: 'right', init: lookInit(s), done: lookDone(s) },
    { text: flyer ? 'Tap JUMP to jump. Hold it to take off and fly!' : 'Tap JUMP to jump. Some heroes can jump twice or run up walls!', target: '[data-b=jump]', done: () => s.ctrl.pos.y - s.ctrl.groundY > 0.8 || s.ctrl.mode === MODE_FLY },
    { text: `Tap ${L.attack || 'ATTACK'} to attack. The practice bots just ahead are good targets!`, target: '[data-b=attack]', done: () => s.hero.cd.attack > 0 },
    { text: `${L.special || 'SPECIAL'} is your special power. It needs a moment to recharge after you use it.`, target: '[data-b=special]', done: () => s.hero.cd.special > 0 || s.hero.channel?.btn === 'special' },
    ...(def.punch ? [{ text: 'Tap PUNCH when someone gets close. Every third hit is a big one!', target: '[data-b=punch]', done: () => s.hero.cd.punch > 0 }] : []),
    ...(s.hero.extra ? [{ text: `${s.hero.extra.label} is your second special. ${s.hero.extra.text}`, target: '[data-b=extra]', done: () => s.hero.cd.extra > 0 }] : []),
    { text: `${L.move || 'MOVE'} is ${def.name}'s move ability. Give it a try!`, target: '[data-b=move]', done: (t) => (t.m = (t.m || 0) + (input.btn.move.held ? 1 : 0)) > 3 || s.hero.cd.move > 0 },
    { text: `Hitting enemies charges your ultimate. It's full: tap ${L.ultimate || 'ULT'}!`, target: '[data-b=ultimate]', init: () => { s.hero.ult = 1; }, done: () => s.hero.ult < 0.5 },
  ];
  if (flyer) st.splice(3, 0, { text: 'While flying, hold DOWN to fly down. Land on the ground to walk again.', target: '[data-b=descend]', skipIf: () => s.ctrl.mode !== MODE_FLY, done: (t) => (t.d = (t.d || 0) + (input.btn.descend.held ? 1 : 0)) > 10 || s.ctrl.grounded });
  return st;
}

function eclipseSteps(s) {
  return [
    { text: 'Welcome, Eclipse. Push on the LEFT side of the screen to move.', target: 'left', init: (t) => { t.x0 = s.ctrl.pos.x; t.z0 = s.ctrl.pos.z; }, done: (t) => Math.hypot(s.ctrl.pos.x - t.x0, s.ctrl.pos.z - t.z0) > 7 },
    { text: 'Drag on the RIGHT side to look around.', target: 'right', init: lookInit(s), done: lookDone(s) },
    { text: 'Hold FLY to rise into the air. Let go to hover.', target: '[data-b=fly]', done: () => s.ctrl.pos.y - s.ctrl.groundY > 3 },
    { text: 'Hold DOWN to come back down.', target: '[data-b=descend]', done: () => s.ctrl.pos.y - s.ctrl.groundY < 1.2 },
    { text: 'SUPER SPEED: push the stick all the way and keep it there, running or flying.', target: 'left', skipIf: () => !s.ctrl.p.superRun, done: () => s.ctrl.rush > 0.8 },
    { text: 'Tap GRIP, then tap a bot, a bin or a car to lift it. Swipe to throw it! Tap GRIP again to stop.', target: '[data-b=grip]', done: (t) => { if (s.grip.mode) t.on = true; return t.on && !s.grip.mode; } },
    { text: 'Tap WARP, then tap anywhere to teleport there.', target: '[data-b=warp]', done: () => s.hero.cd.warp > 0 },
    { text: 'SLAM sends out a shockwave. Slam again quickly for a bigger one!', target: '[data-b=slam]', done: () => s.hero.cd.slam > 0 },
    { text: 'Tap PUNCH for a close-up combo. Every third hit is a big one!', target: '[data-b=punch]', done: () => s.hero.cd.punch > 0 },
    { text: 'BLAST fires shards out in every direction.', target: '[data-b=blast]', done: () => s.hero.cd.blast > 0 },
    { text: 'FREEZE stops time for everyone but you. Tap it on, then off again.', target: '[data-b=freeze]', done: (t) => { if (s.hero.state.frozen) t.on = true; return t.on && !s.hero.state.frozen; } },
    { text: 'You control time! SLOW and FAST change how fast the city runs. Try one, then tap it again.', target: '[data-b=slow]', done: (t) => { if (s.hero.state.tm) t.on = true; return t.on && !s.hero.state.tm; } },
    { text: 'Hold REWIND to play the last ten seconds backwards. Even fallen buildings get back up!', target: '[data-b=rewind]', init: (t) => { t.t = 0; }, done: (t) => s.hero.state.back && ++t.t > 30 },
    { text: 'And SUPERNOVA\u2026 try it.', target: '[data-b=nova]', done: () => s.hero.cd.nova > 0 },
    { text: 'One more secret. Tap SHADOW: your buttons turn into a whole new set.', target: '[data-b=shadow]', skipIf: () => !s.shadows.allowed, done: () => s.shadows.page },
    { text: 'Tap ARMY. Your two guards, Dusk and Nocturne, climb out of your shadow.', target: '[data-b=freeze]', skipIf: () => s.shadows.type !== 'shadow', done: () => s.shadows.out || s.shadows.type !== 'shadow' },
    { text: 'Knock enemies out, then tap ARISE: they get back up on YOUR side, and stay in your army. Now tap COSMOS.', target: '[data-b=void]', skipIf: () => s.shadows.type !== 'shadow', done: () => s.shadows.type !== 'shadow' },
    { text: 'Tap SINK: a dark star drags everything into it, and it follows where you look. FLARE does the opposite, and CORONA is the two together.', target: '[data-b=slam]', skipIf: () => s.shadows.type !== 'void', done: () => s.shadows.void.sinkT > 0 || s.shadows.type !== 'void' },
    { text: 'FARAWAY slows down anything that comes near, so it never reaches you. Now tap RUIN.', target: '[data-b=ruin]', skipIf: () => s.shadows.type !== 'void', done: () => s.shadows.type !== 'void' },
    { text: 'SLICE cuts from far away, and nobody sees it coming. Tap it as fast as you like! CARVE is for close up, PYRE is an arrow of fire, and SPLIT cuts whole buildings.', target: '[data-b=slam]', skipIf: () => s.shadows.type !== 'ruin', done: () => s.shadows.ruin.cd.slam > 0 || s.shadows.type !== 'ruin' },
    { text: 'The ring on your back learns every attack that hits you: each moon that lights up means it hurts less. Now tap ECLIPSE.', target: '[data-b=first]', skipIf: () => !s.shadows.page, done: () => !s.shadows.page },
    { text: 'Last one, and it\u2019s a big one. Tap TITAN.', target: '[data-b=colossus]', skipIf: () => !s.shadows.allowed || !s.isCity, done: () => s.shadows.big.k > 0.99 },
    { text: 'You\u2019re 60 m tall! Walk through a few buildings, STOMP, or hold BEAM. When you\u2019ve had enough, tap SHRINK.', target: '[data-b=colossus]', skipIf: () => !s.shadows.big.on, done: () => !s.shadows.big.on },
  ];
}

function commonSteps(s) {
  return [
    { text: 'Tap the EYE button to switch to first-person view.', target: '.tb-view', done: () => s.cam.fpWanted },
    { text: 'Tap it again to go back to third person. Set your favourite as the Default view in Settings.', target: '.tb-view', done: () => !s.cam.fpWanted },
    { text: 'Tap a practice bot to lock the camera on to it. Tap again to let go.', target: 'right', skipIf: () => !s.combat.targets.some((t) => t.alive && Math.hypot(t.position.x - s.ctrl.pos.x, t.position.z - s.ctrl.pos.z) < 45), done: () => !!s.cam.lockTarget },
    { text: 'DODGE dashes out of the way. Dodge just before a hit lands and time slows down!', target: '[data-b=dodge]', done: () => s.feel.dodgeT > 0 },
    { text: 'Tap SPRINT, then move: you go much faster until you stop. Sprint straight at a building and you\u2019ll smash right through it!', target: '[data-b=sprint]', done: () => s.ctrl.sprintK > 0.8 },
    { text: 'Tap the MINIMAP to open the city map. Close it to carry on.', target: '.minimap', init: (t) => { t.n = s.mapOpens || 0; }, done: (t) => (s.mapOpens || 0) > t.n && !s._mapUi },
    { text: 'The PAUSE button (or a two-finger tap) has Upgrades, your Journal, Photo mode, Settings and How to play.', target: '.tb-pause', auto: 5 },
    { text: 'That\u2019s it! Follow the ! alerts for events, the \u2605 marker for the story, and look out for data shards and glowing diamonds (races and challenges). Go save Novaport!', auto: 5 },
  ];
}

export class Tutorial {
  constructor(session, onDone) {
    this.s = session;
    this.onDone = onDone;
    this.steps = [...(session.hero.def.layout === 'eclipse' ? eclipseSteps(session) : defaultSteps(session)), ...commonSteps(session)];
    this.i = -1;
    this.t = {};
    this.time = 0;
    this.el = html(`
      <div class="tutorial">
        <div class="tut-box"><div class="tut-step"></div><div class="tut-text"></div><button class="tut-skip">Skip tutorial</button></div>
        <div class="tut-arrow"></div>
        <div class="tut-zone"></div>
      </div>`);
    uiRoot().appendChild(this.el);
    this.textEl = this.el.querySelector('.tut-text');
    this.stepEl = this.el.querySelector('.tut-step');
    this.arrow = this.el.querySelector('.tut-arrow');
    this.zone = this.el.querySelector('.tut-zone');
    onPress(this.el.querySelector('.tut-skip'), () => this.finish(true));
    this._rectT = 0;
    this.next();
  }

  next() {
    this.i++;
    while (this.i < this.steps.length && this.steps[this.i].skipIf?.()) this.i++;
    if (this.i >= this.steps.length) return this.finish(false);
    const st = this.steps[this.i];
    this.t = {};
    this.time = 0;
    st.init?.(this.t);
    this.textEl.textContent = st.text;
    this.stepEl.textContent = `TUTORIAL ${this.i + 1}/${this.steps.length}`;
    this.el.querySelector('.tut-box').classList.remove('pop');
    void this.el.offsetWidth;
    this.el.querySelector('.tut-box').classList.add('pop');
    this._rectT = 0;
    this._aim();
  }

  /** Point the arrow at the current target. */
  _aim() {
    const st = this.steps[this.i];
    const tg = st?.target;
    const a = this.arrow.style, z = this.zone.style;
    a.display = z.display = 'none';
    if (!tg) return;
    // the tutorial is drawn at HUD scale (smaller on phones): screen px -> HUD px
    const k = 1 / ui.hud;
    const W = window.innerWidth * k, H = window.innerHeight * k;
    if (tg === 'left' || tg === 'right') {
      const lh = settings.leftHanded;
      const left = tg === 'left' ? !lh : lh;
      z.display = 'block';
      z.left = left ? '0' : '50%';
      z.width = '50%';
      a.display = 'block';
      a.left = (left ? W * 0.22 : W * 0.68) + 'px';
      a.top = H * 0.48 + 'px';
      this.arrow.className = 'tut-arrow down';
      return;
    }
    const el = document.querySelector('.hud ' + tg);
    if (!el || el.offsetParent === null) return;
    const r = el.getBoundingClientRect();
    a.display = 'block';
    // arrow above the target, or below it for things at the top of the screen
    const below = r.top * k < H * 0.3;
    a.left = (r.left + r.width / 2) * k + 'px';
    a.top = (below ? r.bottom * k + 8 : r.top * k - 8) + 'px';
    this.arrow.className = 'tut-arrow ' + (below ? 'up' : 'down');
  }

  /** Per simulation step (after the hero has acted, before input is cleared). */
  update(dt) {
    const st = this.steps[this.i];
    if (!st) return;
    this.time += dt;
    this._rectT -= dt;
    if (this._rectT <= 0) {
      this._rectT = 0.5;
      this._aim();
    }
    const ok = st.auto ? this.time > st.auto : this.time > 0.4 && st.done(this.t, dt);
    if (ok) {
      if (!st.auto) this.s.fx && this.s.combat.popups.word(this.s.ctrl.pos.x, this.s.ctrl.pos.y + 2.6, this.s.ctrl.pos.z, 'NICE!', '#7cff6a');
      this.next();
    }
  }

  finish(skipped) {
    if (!this.el) return;
    this.el.remove();
    this.el = null;
    this.steps = [];
    this.onDone?.(skipped);
  }
}
