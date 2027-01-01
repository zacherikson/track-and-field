import { CONFIG } from '../config.js';
import { aiLevel } from '../survival/survival.js';
import { clamp } from '../core/math.js';
import { Hurdler } from '../athletes/hurdler.js';
import { LaneRace } from './laneRace.js';
import { ButtonSet, HurdleRun, HurdleAI, hurdlePositions, stepHurdles } from './hurdleRules.js';
import { liveRandom } from '../core/random.js';
import { hurdlePose, tripPose } from '../athletes/stickFigure.js';
import { ORANGE, RIM, blinkLit, drawPad, drawX, drawNumberButton } from '../render/pads.js';
import { isTrace, TracePlayer } from '../online/trace.js';
import { kidsMode } from '../core/storage.js';
import { pickGhost } from '../online/ghosts.js';

const SLOT_KEYS = [['ArrowLeft', 'KeyA'], ['ArrowDown', 'KeyS'], ['ArrowRight', 'KeyD']];
const NUMBER_KEYS = { Digit1: 1, Numpad1: 1, Digit2: 2, Numpad2: 2, Digit3: 3, Numpad3: 3 };
const DIP_KEYS = ['Space', 'ArrowUp'];

/**
 * 110m Hurdles, by the original's rules (the numbered buttons are its phone
 * version's; the course and running are Playman Summer Games 3's):
 * - At GO, and as you pass over each hurdle, three blue numbered buttons
 *   appear along the top in a shuffled order. Tap 1, 2, 3 wherever they are.
 *   Each tapped button vanishes, leaving an expanding ring.
 * - A wrong number turns into a red ✕ and is lost (no stride for it); carry on
 *   with the lowest number left.
 * - With no buttons left your speed holds to the next hurdle. ANY error in the
 *   set (a wrong number, or a button not tapped in time) and you trip there:
 *   you knock it down and stumble on, slower the more mistakes you made.
 * - 7 hurdles. After the last one the two outer spots turn orange: press both
 *   to lean, as in the 100m.
 * Each button's hit zone is its third of the screen. Rules in hurdleRules.js;
 * start, rivals and finish are the shared lane race.
 */
const RUN_LEAN = 0.28; // a runner's torso lean at full speed (stickFigure.js runPose): more than LEAN_SEEN is the lean at the line
const LEAN_SEEN = 0.45;
const LIVE_FRAMES = 1800; // a minute: a small child's race, as the others see it, can outlast a ghost's 20 s

/**
 * True if a recording was run over this course: it was at the line at its time.
 * A best tournament's ghosts are kept by event, not by board, so one can still
 * be from before the course was the original's (110 m, the hurdles elsewhere).
 */
export function ranCourse(data, distance) {
  const f = new TracePlayer(data).at(data.mark);
  return !!f && Math.abs(f.x - distance) < 3;
}

export class Hurdles110 extends LaneRace {
  constructor(ev) {
    super(ev, { ...CONFIG.sprint100, ...CONFIG.hurdles110 });
    // Same rival skill levels, with set-reading speeds for hurdles.
    this.difficulty = { ...aiLevel(CONFIG.ai, this.level), ...aiLevel(this.cfg.ai, this.level) };
    this.kids = kidsMode();
    this.traceProps = ev.traceProps; // one number per frame: the hurdles knocked down so far (a bit each)
  }

  enter() {
    if (this.kids) {
      const K = CONFIG.kids;
      this.cfg = { ...this.cfg, ...K.lane, forgiving: true, slipGap: K.numbers.missGap, hurdles: { ...this.cfg.hurdles, ...K.course }, buttons: { ...this.cfg.buttons, radius: K.numbers.radius } };
    }
    this.runnerParams = { ...CONFIG.runner, ...this.cfg.runner };
    this.positions = hurdlePositions(this.cfg.hurdles);
    this.liveFrames = LIVE_FRAMES;
    if (this.kids && this.live) this.traceOpts = { maxFrames: LIVE_FRAMES };
    this.slotPos = [0, 1, 2].map(() => ({ x: 0, y: 0 }));
    this.rings = []; // { slot, t0 }
    this.ghostSpec = this.live ? null : pickGhost(this.ev, (d) => isTrace(d, this.ev.id, this.traceProps) && ranCourse(d, this.cfg.distance)); // a live race has real people instead
    super.enter();
    this.set = new ButtonSet(this.player.runner, this.cfg, liveRandom(this.live, this.stage, 'buttons')); // live: the same sets for everyone
  }

  makeRunner(startX, isPlayer) {
    if (this.kids && isPlayer) {
      const r = new Hurdler({ ...this.runnerParams, ...CONFIG.kids.mash, ...CONFIG.kids.hurdles }, undefined, startX);
      return r;
    }
    return new Hurdler(this.runnerParams, undefined, startX);
  }

  createAI(runner, prev = null) {
    return new HurdleAI(runner, this.difficulty, prev?.skill);
  }

  onResetField() {
    for (const a of this.athletes) a.hurdles = new HurdleRun(a.course ?? this.positions, this.cfg.clear);
  }

  /** Live, one of you may be in kids mode (their doc says so): everyone's lane has the hurdles they have on their own phone. */
  openLive() {
    super.openLive();
    const people = new Map(this.athletes.filter((a) => a.live).map((a) => [a.uid, a]));
    const normal = CONFIG.hurdles110.hurdles;
    const stop = this.live.listen((uid, doc) => {
      const a = people.get(uid);
      if (!a || a.kids === !!doc.kids) return;
      a.kids = !!doc.kids;
      a.course = hurdlePositions(a.kids ? { ...normal, ...CONFIG.kids.course } : normal);
      a.hurdles = new HurdleRun(a.course, this.cfg.clear);
    });
    const unlisten = this.unlisten;
    this.unlisten = () => {
      unlisten();
      stop();
    };
  }

  onResize(view) {
    super.onResize(view);
    const b = this.cfg.buttons;
    const r = b.radius;
    this.slotPos = b.slotsX.map((fx) => ({
      x: clamp(view.w * fx, view.safe.l + r + 12, view.w - view.safe.r - r - 12),
      y: view.h * b.y,
    }));
  }

  onCountdown() {
    this.rings = [];
    if (this.set) this.set.slots = null;
  }

  onGo() {
    this.set.start(this.goT);
  }

  /** After each physics step: hurdle takeoffs, and the new button set over each one. */
  afterStep(a, t) {
    if (!a.hurdles) return;
    const hop = stepHurdles(a.hurdles, a.runner, a.isPlayer ? this.set : a.ai, t);
    if (a.isPlayer && hop?.trip) navigator.vibrate?.(80);
  }

  traceFrameProps(a) {
    let mask = 0;
    for (const i of a.hurdles?.knocked.keys() ?? []) mask |= 1 << i;
    return [mask];
  }

  /**
   * The ghost knocks down the hurdles its recording did, in its own lane. A live
   * runner drawn now (followLive) trips there: from when their frame says they
   * did (at takeoff, so the catch is at the bar), their hop cut short as yours is.
   */
  onTraceFrame(a, f, rt) {
    const mask = f.pa[0];
    a.hurdles.positions.forEach((hx, i) => {
      if (!(mask & (1 << i)) || a.hurdles.knocked.has(i)) return;
      a.hurdles.knocked.set(i, this.goT + rt);
      if (!a.live) return;
      const h = a.hurdles;
      h.tripT = this.goT + (a.live.drawnT ?? rt); // the frame that first shows it: their takeoff
      h.trips++;
      if (h.hop?.i === i) Object.assign(h.hop, { trip: true, x1: hx + 0.2 }); // as HurdleRun.update ends a tripping hop
    });
  }

  /** Live hurdlers are drawn where they are now: carried on from their frames, their hops worked out here (followLive). */
  drawnNow(a) {
    return !!a.live;
  }

  stepAthlete(a, dt, t) {
    super.stepAthlete(a, dt, t);
    if (a.live && a.frame) this.followLive(a, t + dt);
  }

  /**
   * Another player's hurdler, where they are now, as the 100m and the relay draw
   * theirs: their frames carried on at their speed (LiveTrace.ahead), stride by
   * stride, and their hops worked out from there over the same hurdles as yours
   * (HurdleRun: a hop is where you are; a kid's are their own, openLive). A trip comes with their frames, a moment
   * late (onTraceFrame); their lean at the line, as much as their frames show.
   */
  followLive(a, t) {
    const L = a.live;
    const r = a.runner;
    const v = L.speed();
    r.v = v;
    L.dx = v * L.ahead;
    const x = r.x + L.dx;
    const p = this.runnerParams;
    if (a.shownX != null && x > a.shownX) r.phase = (r.phase ?? 0) + ((x - a.shownX) / (p.strideBase + p.stridePerMps * v)) * Math.PI * 2;
    a.shownX = x;
    const lean = a.frame.pose.lean; // running carries it under RUN_LEAN; the lean at the line takes it toward 1.4
    r.mode = lean > LEAN_SEEN && this.cfg.distance - x < 15 ? 'lean' : 'run';
    r.leanAmount = clamp((lean - RUN_LEAN) / (1.4 - RUN_LEAN), 0, 1);
    r.finished = x >= this.cfg.distance;
    a.hurdles.update({ x }, t, 0); // a clean hop here; a trip comes with their frames
  }

  /** Player numbers for the results screen. */
  raceStats() {
    const trips = this.player.hurdles.trips;
    const st = this.set.setTimes;
    return {
      hits: this.set.hits,
      misses: this.set.misses,
      topSpeed: this.playerTopV ?? 0,
      input: this.inputStats(),
      extra: `${trips} ${trips === 1 ? 'trip' : 'trips'}`,
      paceText: st.length ? `avg set ${(st.reduce((a, b) => a + b, 0) / st.length).toFixed(2)}s` : null,
    };
  }

  /** Taps: the slot (0 left, 1 centre, 2 right) by screen third; halves in the lean zone. */
  mapInput(e) {
    const carry = this.player.runner.mode === 'carry';
    if (e.type === 'down') {
      const w = this.game.view.w;
      if (carry) return e.x < w / 2 ? 'L' : 'R';
      return e.x < w / 3 ? 0 : e.x < (2 * w) / 3 ? 1 : 2;
    }
    if (DIP_KEYS.includes(e.code)) return 'DIP';
    const slot = SLOT_KEYS.findIndex((keys) => keys.includes(e.code));
    if (slot >= 0) return carry ? (slot === 0 ? 'L' : slot === 2 ? 'R' : null) : slot;
    const n = NUMBER_KEYS[e.code]; // a number key presses wherever that number is
    if (n && !carry && this.set?.slots) return this.set.slots.indexOf(n);
    return null;
  }

  onPlayerAction(slot, t) {
    if (typeof slot !== 'number') return 'ignored';
    const result = this.set.press(slot, t);
    if (result === 'hit') this.rings.push({ slot, t0: t });
    else if (result === 'miss') navigator.vibrate?.(40);
    return result;
  }

  updateControls() {
    const now = this.game.time;
    this.rings = this.rings.filter((ring) => now - ring.t0 < this.cfg.pads.hitRing.duration);
  }

  /** A short athlete (Joey) bounces up over each hurdle: the shorter, the bigger the hop (m). */
  liftFor(a) {
    if (a.trace || (a.frame && !this.drawnNow(a))) return 0; // a ghost's lift is in its recording
    const tall = a.colors.height ?? 1;
    if (tall >= 1 || (this.state !== 'race' && this.state !== 'finished')) return 0;
    const k = a.hurdles?.hopProgress(a.runner.x + (a.live?.dx ?? 0));
    if (k == null || a.hurdles.hop?.trip) return 0;
    return Math.sin(Math.PI * k) * (1 - tall) * 1.3;
  }

  faceFor(a) {
    return a.hurdles?.tripAge(this.game.time) != null ? 'shock' : super.faceFor(a);
  }

  poseFor(a) {
    let pose = super.poseFor(a);
    if (a.trace || (a.frame && !this.drawnNow(a)) || (this.state !== 'race' && this.state !== 'finished')) return pose; // a ghost's pose is recorded as drawn
    const k = a.hurdles?.hopProgress(a.runner.x + (a.live?.dx ?? 0));
    if (k != null) pose = hurdlePose(pose, Math.pow(Math.sin(Math.PI * k), 0.6));
    // Caught the hurdle: stumble on from the hurdling pose.
    const trip = a.hurdles?.tripAge(this.game.time);
    return trip != null ? tripPose(pose, trip, this.cfg.clear.trip) : pose;
  }

  // ---------------------------------------------------------------- drawing

  drawControls(ctx) {
    if (this.state !== 'race') return;
    const mode = this.player.runner.mode;
    const now = this.game.time;
    const r = this.cfg.buttons.radius;
    const set = this.set;
    if (mode === 'run' && set.slots) {
      const fade = clamp((now - set.shownT) / this.cfg.buttons.fadeIn, 0, 1);
      set.slots.forEach((n, i) => {
        const { x, y } = this.slotPos[i];
        if (set.state[i] === 'lost') {
          // A wrong number turns into a red ✕, then it's gone.
          if (now - set.lostT[i] < this.cfg.pads.missX + 0.05) drawX(ctx, x, y);
          return;
        }
        if (set.state[i] !== 'live') return;
        // Kids mode: a ✕ where a wrong number was tapped (it comes back); they're all grey while you mash.
        const mash = this.kids && this.player.runner.mashing;
        if (this.kids && (now - set.lostT[i] < this.cfg.pads.missX)) return drawX(ctx, x, y);
        ctx.save();
        ctx.globalAlpha = fade;
        // Kids mode: stuck for a moment, and the number to tap next pulses.
        const stuck = this.kids && n === set.next && now - set.hitT > CONFIG.kids.numbers.hint;
        drawNumberButton(ctx, x, y, stuck ? r * (1.06 + 0.1 * Math.sin(now * 7)) : r, n, mash);
        ctx.restore();
      });
    } else if (mode === 'carry' && !this.kids && blinkLit(now - this.carryT, CONFIG.dip.blink)) {
      // The lean pads blink, as in the original (looks only: a press counts lit or not).
      drawPad(ctx, ORANGE, this.slotPos[0].x, this.slotPos[0].y, r);
      drawPad(ctx, ORANGE, this.slotPos[2].x, this.slotPos[2].y, r);
    }
    for (const ring of this.rings) this.drawHitRing(ctx, this.slotPos[ring.slot], r, now - ring.t0);
  }

  drawHitRing(ctx, pos, r, age) {
    const cfg = this.cfg.pads.hitRing;
    const k = clamp(age / cfg.duration, 0, 1);
    const grow = 1 - (1 - k) * (1 - k);
    ctx.save();
    ctx.globalAlpha = Math.pow(1 - k, 1.2);
    ctx.strokeStyle = RIM;
    ctx.lineWidth = r * (0.12 - 0.06 * k);
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, r * (0.95 + (cfg.grow - 0.95) * grow), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /**
   * The hurdles in one lane, drawn just before that lane's athlete. Two posts
   * inset from the lane lines (the top bar follows the perspective), little
   * feet pointing back toward the start, and a striped top bar. A hurdle you
   * trip over tips forward and lies flat.
   */
  drawLaneProps(ctx, view, a) {
    const tr = this.track;
    const cam = this.camera;
    const now = this.game.time;
    const pxPerM = cam.ppm * tr.figureScale(a.lane); // same scale as the athletes
    const hh = this.cfg.hurdles.height * pxPerM;
    const zN = tr.zNear + a.lane - 1 + 0.3;
    const zF = tr.zNear + a.lane - 0.3;
    (a.course ?? this.positions).forEach((hx, i) => {
      const n = tr.project(cam, view, hx, zN);
      const f = tr.project(cam, view, hx, zF);
      if (Math.max(n.x, f.x) < -hh || Math.min(n.x, f.x) > view.w + hh) return;
      n.y += 4;
      f.y += 4;
      // Knocked down: starts to tip as the body reaches it (~0.18 s after takeoff).
      const kt = a.hurdles?.knocked.get(i);
      const ang = kt == null ? 0 : clamp((now - kt - 0.18) / 0.22, 0, 1) * 1.45;
      const dx = Math.sin(ang) * hh;
      const dy = -Math.cos(ang) * hh;
      const lw = Math.max(2, 0.035 * pxPerM);
      ctx.lineCap = 'round';
      for (const p of [f, n]) {
        ctx.strokeStyle = '#2d3340';
        ctx.lineWidth = lw * 1.3;
        ctx.beginPath();
        ctx.moveTo(p.x - 0.45 * pxPerM, p.y);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.strokeStyle = '#8b93a3';
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + dx, p.y + dy);
        ctx.stroke();
      }
      const bw = Math.max(4, 0.09 * pxPerM);
      const x0 = f.x + dx, y0 = f.y + dy, x1 = n.x + dx, y1 = n.y + dy;
      ctx.lineCap = 'butt';
      ctx.lineWidth = bw;
      const bands = 5;
      for (let b = 0; b < bands; b++) {
        ctx.strokeStyle = b % 2 ? '#111' : '#fff';
        ctx.beginPath();
        ctx.moveTo(x0 + ((x1 - x0) * b) / bands, y0 + ((y1 - y0) * b) / bands);
        ctx.lineTo(x0 + ((x1 - x0) * (b + 1)) / bands, y0 + ((y1 - y0) * (b + 1)) / bands);
        ctx.stroke();
      }
    });
  }
}
