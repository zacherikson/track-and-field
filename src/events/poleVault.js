import { CONFIG } from '../config.js';
import { aiLevel } from '../survival/survival.js';
import { Camera } from '../core/camera.js';
import { clamp, damp, rand, shuffle } from '../core/math.js';
import { text, roundRect } from '../core/ui.js';
import { player as chosenPlayer, rivals as rivalRoster, heightOf } from '../athletes/roster.js';
import { drawFigure, drawHand, armIK, shoulderPos, lerpPose, sampleTrack, handPos, vaultPolePose, wrapNear, VAULT_POSES, POSES } from '../athletes/stickFigure.js';
import { RunUp } from './runUp.js';
import { Thumbs } from '../core/thumbs.js';
import { runUpSpeed, runUpPose } from './runUpRules.js';
import { liveRandom } from '../core/random.js';
import { newVault, rivalVault, plantX as plantXOf } from './poleVaultRules.js';
import { bestRelease, polePose, FreePole } from './vaultPhysics.js';
import { VaultRenderer } from '../render/vaultArena.js';
import { MarkLines, fieldBest } from './markLines.js';
import { worldRecord } from '../online/worldRecords.js';
import { getDifficulty, hasRivals, kidsMode } from '../core/storage.js';
import { drawKidButton } from '../render/kidButton.js';
import { venueFor } from '../render/venues.js';
import { flow } from '../flow.js';
import { Venue, FIELD_DEPTH } from '../brawl/venue.js';
import { startFieldLateHits, fieldLateStep, fieldLateRender } from '../brawl/fieldLateHits.js';
import { FieldGhost } from '../online/fieldGhost.js';
import { FieldReplay, tallOf } from './fieldReplay.js';
import { LiveField } from '../online/liveField.js';
import * as audio from '../core/audio.js';

const LEFT_KEYS = ['ArrowLeft', 'KeyA', 'KeyZ', 'KeyF'];
const RIGHT_KEYS = ['ArrowRight', 'KeyD', 'KeyX', 'KeyJ'];
const BOTH_KEYS = ['Space', 'ArrowUp'];
const ease = (k) => k * k * (3 - 2 * k);
/** The same pose seen in the mirror (for the turn at the top of the pole). */
const mirror = (p) => ({
  ...p,
  flip: !p.flip,
  hipX: -p.hipX,
  lean: -p.lean,
  legs: p.legs.map((l) => ({ ...l, thigh: -l.thigh, shin: -l.shin, toe: -(l.toe ?? 0) })),
  arms: p.arms.map((a) => ({ upper: -a.upper, fore: -a.fore })),
});
const G = 9.81;
const FLY_BLEND = 0.35; // s: off the pole, your hips settle from where the swing had them onto the physics' body
const PLANT_BLEND = 0.16; // s: the run's pose and hips blend into the swing's at the plant
const LUNGE_BLEND = 0.07; // s: pressed early, the run drops into the lunge and the pole is driven down
const RISE_POSES = 0.6; // s: off the pole, from the handstand to face down over the bar
const SIXTHS = [['hang', 1], ['upright', 2], ['drop', 3], ['landBack', 4]]; // coming down: each pose's sixth of the way from your peak to the ground
// Thrown off onto the runway: poses by s after you start to fall. On your back, over, and up on your feet.
const CRASH_POSES = [[0, 'tumble'], [0.12, 'tumble'], [0.34, 'landBack'], [0.52, 'landBack'], [0.64, 'lie'], [0.74, 'pushUp'], [0.88, 'stand']];
const FAR_ARM_RATE = 28; // 1/s: how quickly the bottom hand's arm follows its target (no snaps)
const FAR_ARM_MAX = 12; // rad/s: and never faster than this (letting go of the pole)
const FIG_H = CONFIG.figure.height;
// Ghost frames keep the pole (registry traceProps = 9): shown (1/0), then its
// end, hands, bend and tip, each x, y in m from where the figure is drawn.
/** Getting up after a crash, facing the bar (mirrored angles, to follow the others). */
const PUSH_UP = mirror({ hipX: 0, hipY: -0.34, lean: 0.75, legs: [{ thigh: 0.9, shin: -0.2, toe: 0 }, { thigh: -0.5, shin: -1.1, toe: 0.5 }], arms: [{ upper: 0.5, fore: 0.7 }, { upper: 0.2, fore: 0.6 }] });
const UP_AGAIN = mirror(POSES.stand);

/**
 * Pole vault, the original's way (rules in poleVaultRules.js, the physics in
 * vaultPhysics.js):
 * - Three attempts; your best height counts against five rivals' best.
 * - Run-up: the 100m's green targets, carrying the pole.
 * - Plant zone: the pads turn orange and blink, strides stop, your speed
 *   holds and the physics takes over. The pole comes down and a spark runs
 *   from your hands to its tip, reaching it as the tip plants in the box.
 * - Press and HOLD both as it plants. Early costs you height for every bit of
 *   pole still short of the box; a little late costs little, but by
 *   `lateMiss` you've run through. Thumbs already down as the zone starts
 *   (one still down from the last stride) press then. Let go before the
 *   plant and you bail out.
 * - The bent pole throws you up. The spark climbs back up it, reaching your
 *   hands at the best moment to let go: early and the pole hasn't thrown you
 *   yet, late (worse) and you're on your way down. Hold on and you come down
 *   with the pole. You hold the very end of the pole the whole way; the
 *   figure hangs from your hands where the physics has them, posed by how high
 *   your body is (as the original picks its frames).
 * - Way too early (about 0.4 s or more) or let go before the plant, and the pole
 *   throws you off onto the runway: the physics has where you go, and you tumble,
 *   roll and get up. Whoever lets go of it, the pole falls on its own.
 * - Off the pole you fly where the physics throws you: over the bar and onto
 *   the mat, or short of it. The camera rises with you, and so does the bar
 *   (as in the original): it waits at `bar.rest`, rides up with your hips and
 *   stops where your body crosses it. Every attempt starts it from rest again.
 * - No press at all: you run through. No height.
 *
 * States: 'ready' → 'run' → 'vault' (on the pole) → 'fly' → 'landed' →
 * ['replay' (fieldReplay.js)] → 'mark'; or 'run' → 'balk' (no press) → the same. Then the next attempt, or results.
 */
export class PoleVault {
  constructor(ev) {
    this.ev = ev;
    this.cfg = CONFIG.poleVault;
    this.level = getDifficulty();
    this.lv = { ...aiLevel(CONFIG.ai, this.level), ...aiLevel(this.cfg.ai, this.level) }; // survival: blended to the rival's skill
    this.wantsReleases = true; // hold-and-release controls
    this.thumbs = new Thumbs(); // which thumbs are down, strides included
    this.kids = kidsMode(); // one VAULT button, and always a height (CONFIG.kids)
  }

  enter() {
    const cfg = this.cfg;
    // A shorter athlete (Joey) is smaller all over and plants with the hands lower.
    this.tall = heightOf(chosenPlayer(this.ev.id).colors);
    this.figH = FIG_H * this.tall;
    this.measurePole();
    this.track = new VaultRenderer(cfg, venueFor(this.live));
    this.lines = new MarkLines(worldRecord(this.ev));
    this.camera = new Camera();
    const me = chosenPlayer(this.ev.id);
    this.player = { name: this.live ? this.live.name : me.name, colors: me.colors, isPlayer: true, jumps: [] }; // live: your username, as the others see you
    this.rivals = shuffle(rivalRoster(this.ev.id, this.level))
      .slice(0, 5)
      .map((r) => ({ name: r.name, colors: r.colors, isPlayer: false, jumps: [], cadence: rand(...this.lv.cadence) }));
    this.exitBtn = { x: 0, y: 0, w: 44, h: 40 };
    this.stats = { hits: 0, misses: 0, topSpeed: 0 };
    this.runUp = new RunUp(this.stats, this.kids); // the 100m's targets and running (runUp.js)
    this.round = 0;
    this.liveField = this.live ? new LiveField(this) : null;
    if (this.liveField) this.rivals = this.liveField.people; // live: just the other players, so every phone has the same results
    else if (!hasRivals()) this.rivals = []; // Training: just you (and your ghost)
    this.ghost = new FieldGhost(this.ev, this.liveField);
    this.replay = new FieldReplay(this);
    this.onResize(this.game.view);
    this.startRound();
  }

  /** The pole's geometry, from config (again every attempt, so tuning applies from the next one). */
  measurePole() {
    this.L = this.cfg.physics.pole.length;
    this.plantX = plantXOf(this.cfg); // about where the tip reaches the box: the zone is laid out from it
  }

  exit() {
    if (this.handedOver) return; // still running under the results (leave())
    this.liveField?.close();
    this.after?.exit();
    this.game.input.wantReleases = false;
  }

  /** The results screen is done with the vault underneath it. */
  leave() {
    this.handedOver = false;
    this.exit();
  }

  onResize(view) {
    this.runUp.layout(view);
    this.exitBtn.x = 10 + view.safe.l;
    this.exitBtn.y = 8 + view.safe.t;
  }

  get now() {
    return this.game.time;
  }

  startRound() {
    this.round++;
    this.measurePole();
    const t = this.now;
    this.runner = this.runUp.begin(-this.cfg.runway, t, liveRandom(this.live, this.live?.stage(this.ev.id, this.round), 'targets')); // live: this round's run-up targets are the same for everyone
    this.thumbs.reset();
    this.holdT = null; // both thumbs down (the plant press)
    this.tapT = null; // kids mode: when VAULT was pressed
    this.releaseT = null;
    this.plantT = null;
    this.sim = null; // the vault's physics, from the start of the plant zone (vaultPhysics.js)
    this.simT0 = null; // when the physics started (its step 0)
    this.simPrev = null; // the body and hands a step ago (where you were just before the plant)
    this.simNext = null; // the physics a step ahead, for drawing between steps (simAt)
    this.plantDueT = null; // when the tip reaches the box (known at the zone)
    this.idealT = null; // the best moment to let go (known at the press)
    this.vault = null; // on the pole: { v, u, sw, height, barBody }
    this.pole = null; // the pole once nobody holds it: { t0, free } (vaultPhysics.js FreePole)
    this.fly = null; // off the pole: { t0, path, T, tBar, weak, off, ... }
    this.mark = null; // { mark } or { fail: true }
    this.failWhy = null; // why there's no height, for the card
    this.hip = { x: this.runner.x, y: 0.5 * (this.figH ?? FIG_H) };
    this.lines.hold(fieldBest([this.player, ...this.rivals], (a) => this.best(a))); // the best so far, everyone's
    this.barTop = 0; // the highest your hips have been on this attempt (the bar rises with them)
    this.track.bar = this.cfg.bar.rest;
    this.camY = (this.game.view.h * (this.cfg.camera.drop ?? 0)) / this.cfg.camera.zoom; // at rest: the runway low
    this.zoom = this.cfg.camera.zoom;
    this.puff = [];
    this.kickLeft = 0; // m of the plant jolt still to apply
    this.plantFrom = null; // where the run left you at the plant, blended into the swing
    this.farArm = null; // the bottom hand's arm last frame (smoothed)
    this.replay.reset();
    this.ghost.startAttempt(t);
    this.liveField?.begin();
    this.setState('ready');
    this.camera.snapTo(this.runner.x);
  }

  buzz(ms) {
    navigator.vibrate?.(ms);
  }

  setState(s) {
    this.state = s;
    this.stateT = this.now;
    audio.onState(s, this.mark); // the crowd: building on the run-up, a cheer or a groan at the landing
  }

  // ---------------------------------------------------------------- input

  side(e) {
    if (e.type === 'down' || e.type === 'up') return e.x < this.game.view.w / 2 ? 'L' : 'R';
    if (LEFT_KEYS.includes(e.code)) return 'L';
    if (RIGHT_KEYS.includes(e.code)) return 'R';
    if (BOTH_KEYS.includes(e.code)) return 'BOTH';
    return null;
  }

  update(dt, t) {
    if (this.liveField?.update(dt, t)) return; // live: waiting for a round, or for the others
    if (this.after) return fieldLateStep(this, dt, t); // after your last vault
    if (this.state === 'balk' || this.state === 'landed') this.replay.prepare();
    const end = t + dt;
    for (const e of this.game.input.consume(end)) {
      if (e.type === 'down' && this.hitExit(e)) return flow.menu(this.game);
      if (e.type === 'key' && e.code === 'Escape') return flow.menu(this.game);
      this.thumbs.track(e, (x) => this.side(x)); // every press and lift, strides too
      if (this.state === 'replay') {
        if (this.replay.skippable && (e.type === 'down' || e.type === 'key')) this.endReplay();
        continue;
      }
      if (this.state === 'mark') {
        if (end - this.stateT > 0.4 && (e.type === 'down' || (e.type === 'key' && (e.code === 'Enter' || e.code === 'Space')))) return this.next();
        continue;
      }
      const side = this.side(e);
      if (side == null) continue;
      if (e.type === 'down' || e.type === 'key') this.press(side, e);
      else this.lift(side, e);
    }
    if (this.state === 'replay') {
      if (this.replay.update(dt, t)) this.endReplay();
      return;
    }
    if (this.state === 'mark' && this.replay.beginLive(t)) return this.setState('replay');
    this.holdGates();
    this.simulate(dt, t);
    this.runUp.update(end);
  }

  press(side, e) {
    const t = e.t;
    if ((this.state === 'ready' || this.state === 'run') && this.runUp.striding) {
      this.stride(side, t);
      return;
    }
    if (this.kids) {
      if (this.releaseT == null && (this.state === 'vault' || (this.state === 'run' && this.runUp.settled(t, this.cfg.settle)))) this.tapT ??= t;
      return;
    }
    if (this.holdT != null || !(this.state === 'run' || this.state === 'vault')) return;
    // Both thumbs down (one pressed since the pads lit): the plant press.
    if (this.thumbs.both(this.runUp.armT) != null && this.canPlant(t)) this.plantPress(t);
  }

  /** You let go when both thumbs are up: one thumb slipping (or still coming up from a stride) isn't a release. */
  lift(side, e) {
    if (!this.kids && this.holdT != null && this.releaseT == null && !this.thumbs.anyDown) this.release(e.t);
  }

  /**
   * A hold, checked every step: thumbs down from before the plant zone (one
   * still down from the last stride, say) press once its first moment is over
   * (`settle`).
   */
  holdGates() {
    if (this.kids) return this.kidGates();
    if (this.holdT != null || !((this.state === 'run' && !this.runUp.striding) || this.state === 'vault')) return;
    const t2 = this.thumbs.both(this.runUp.armT);
    if (t2 == null) return;
    const t = this.now;
    if (this.canPlant(t)) this.plantPress(Math.max(t2, t));
  }

  /** Kids mode: the plant and letting go are done for you, the nearer the plant you pressed VAULT the better. */
  kidGates() {
    const K = CONFIG.kids.poleVault;
    const now = this.now;
    if (this.holdT == null) {
      if (this.state === 'vault' || (this.state === 'run' && this.plantDueT != null && now >= this.plantDueT + 0.004)) this.plantPress(now); // within its physics step: on time
    } else if (this.state === 'vault' && this.releaseT == null && this.idealT != null) {
      const err = this.tapT == null ? K.none : K.early * clamp((this.plantT - this.tapT) / K.span, 0, 1);
      if (now >= this.idealT - err) this.release(now);
    }
  }

  /** A press counts anywhere in the plant zone past its first moment (`settle`; early costs you), and up to `lateMiss` after the plant. */
  canPlant(t) {
    if (!this.sim || !this.runUp.settled(t, this.cfg.settle)) return false;
    if (this.plantT != null) return t - this.plantT <= this.cfg.lateMiss;
    return true;
  }

  plantPress(t) {
    this.holdT = t;
    this.simTo(t);
    this.sim.press();
    const best = bestRelease(this.sim);
    this.idealT = best ? this.simT0 + best.tick * this.cfg.physics.tick : null;
  }

  stride(side, t) {
    if (this.runUp.stride(side, t) === 'hit' && this.state === 'ready') this.setState('run');
  }

  release(t) {
    this.releaseT = t;
    if (!this.sim) return;
    this.simTo(t);
    if (!this.sim.release()) return;
    if (this.sim.bailed) return this.crash(t, 'let go before the plant');
    if (this.state === 'vault') this.takeOff(t);
  }

  /** When the spark starts back up the pole: at the plant, or at your press if that came later. */
  climbStart() {
    if (this.holdT == null || this.plantT == null) return null;
    return Math.max(this.holdT, this.plantT);
  }

  // ---------------------------------------------------------------- simulation

  /** The physics, stepped up to time t (it steps every physics.tick s from simT0). */
  simTo(t) {
    const s = this.sim;
    if (!s) return;
    const n = Math.floor((t - this.simT0) / this.cfg.physics.tick + 1e-9);
    while (s.ticks < n && !s.over) {
      this.simPrev = { body: { ...s.body }, hands: { ...s.hands }, tip: { ...s.tip } };
      const before = s.phase;
      s.step();
      if (before === 'approach' && s.phase === 'bend') return; // planted: the event takes it from here (plant())
    }
  }

  /**
   * A point of the physics (`body`, `hands` or `tip`) at time t: on its way from
   * the last step to the next, worked out ahead on a copy. The physics steps 32
   * times a second and the screen draws 60 or more: drawn only where the steps
   * land, you'd shake back and forth against the smooth camera.
   */
  simAt(which, t) {
    const s = this.sim;
    const cur = s[which];
    let ahead = this.simNext;
    if (ahead?.of !== s || ahead.ticks !== s.ticks || ahead.pressTick !== s.pressTick || ahead.releaseTick !== s.releaseTick) {
      const next = s.clone();
      next.step();
      ahead = this.simNext = { of: s, ticks: s.ticks, pressTick: s.pressTick, releaseTick: s.releaseTick, next };
    }
    const { next } = ahead;
    // The plant's own step only lifts the body to the hands: plant() blends that in.
    if (s.phase === 'approach' && next.phase === 'bend') return { x: cur.x, y: cur.y };
    const k = clamp((t - this.simT0) / this.cfg.physics.tick - s.ticks, 0, 1);
    return { x: cur.x + (next[which].x - cur.x) * k, y: cur.y + (next[which].y - cur.y) * k };
  }

  /** Into the plant zone: the physics takes over from here, your speed held. */
  startPhysics(t) {
    const r = this.runner;
    this.sim = newVault(this.cfg, r.v, r.x);
    this.simT0 = t;
    this.simPrev = null;
    r.mode = 'hold'; // your speed holds through the zone, as the physics has it
    const probe = this.sim.clone();
    while (probe.phase === 'approach' && probe.ticks < 600) probe.step();
    this.plantDueT = probe.plantTick == null ? null : t + probe.plantTick * this.cfg.physics.tick;
  }

  /**
   * On the pole: the hands where the physics has them (the tip in the box), the
   * pole's chord and angle from them, and the figure hanging from the top hand,
   * posed by its body's height. u: the furthest through the swing's poses you've
   * been (the camera's lead goes by it).
   */
  swingAt(hands, body) {
    const q = polePose(body.y);
    const pose = vaultPolePose(q);
    const off = handPos(0, 0, this.figH, pose, 0); // top hand relative to the hips (m, y down)
    return { c: Math.hypot(hands.x, hands.y), u: Math.max(this.vault.u, q), pose, hip: { x: hands.x - off.x, y: hands.y + off.y } };
  }

  simulate(dt, t) {
    const cfg = this.cfg;
    const r = this.runner;
    const end = t + dt;
    if (this.state === 'ready' || this.state === 'run') {
      r.update(dt, t);
      this.hip = { x: r.x, y: 0.5 * this.figH };
      // The glide (no strides, your speed holds), then the plant zone: the pads turn orange, the pole comes down.
      if (this.state === 'run') {
        this.runUp.approach(this.plantX - r.x, cfg, t, end);
        if (!this.runUp.striding && !this.sim) this.startPhysics(this.runUp.zoneT ?? end);
      }
      if (this.sim) {
        this.simTo(end);
        const b = this.simAt('body', end);
        r.x = b.x; // the physics carries you in
        this.hip = { x: b.x, y: 0.5 * this.figH + b.y };
        if (this.sim.plantTick != null) {
          // The plant step lifts the body to the hands: blend into the swing from just before it.
          const p = this.simPrev?.body;
          if (p) this.hip = { x: p.x, y: 0.5 * this.figH + p.y };
          this.plant(this.simT0 + this.sim.plantTick * cfg.physics.tick, end);
        }
      }
    } else if (this.state === 'vault') {
      const vt = this.vault;
      this.simTo(end);
      if (this.holdT == null && end - this.plantT > cfg.lateMiss) return this.balk(end, 'no press at the plant');
      // Off the pole without letting go: hung on too long, you come down with it.
      if (!this.sim.onPole) return this.crash(end, this.holdT < this.plantT - 0.2 ? 'planted too early' : 'held on too long');
      const sw = this.swingAt(this.simAt('hands', end), this.simAt('body', end));
      vt.u = sw.u;
      vt.sw = sw;
      this.hip = sw.hip;
      // The first moment on the pole blends in from where the run left you (no pop at the plant).
      const k = this.plantBlend(end);
      if (k < 1) this.hip = { x: this.plantFrom.hip.x + (sw.hip.x - this.plantFrom.hip.x) * k, y: this.plantFrom.hip.y + (sw.hip.y - this.plantFrom.hip.y) * k };
    } else if (this.state === 'fly') {
      const ta = this.flyClock(end);
      this.hip = this.flyAt(ta);
      this.peak = Math.max(this.peak, this.hip.y);
      if (ta >= this.fly.T) this.land(end);
    } else if (this.state === 'balk') {
      // Came off the pole: drop back to the runway.
      const b = this.balkFall;
      const ta = end - b.t0;
      if (b.path) {
        // Thrown off: the physics' path. Its body is your feet here, and where you left the pole fades out.
        const p = pathAt(b.path, ta / cfg.physics.tick);
        const fade = 1 - ease(clamp(ta / b.fade, 0, 1));
        b.feet = Math.max(0, p.y + b.off.y * fade);
        this.hip = { x: p.x + b.off.x * fade, y: b.feet + 0.5 * this.figH * (1 - fade) };
        if (ta > b.T) this.showMark();
      } else this.hip = { x: b.x + b.vx * Math.min(ta, b.T), y: Math.max(0.5 * this.figH, b.y + b.vy * ta - 0.5 * G * ta * ta) };
      if (!b.path && ta > 1.6) this.showMark();
    } else if (this.state === 'landed') {
      if (t - this.stateT > cfg.markHold) this.showMark();
    }
    this.stepPuff(dt);
    if (this.state === 'vault' || this.state === 'fly') this.barTop = Math.max(this.barTop, this.hip.y);
    this.track.bar = damp(this.track.bar, this.barHeight(), cfg.bar.follow, dt);
    this.followCamera(dt);
  }

  stepPuff(dt) {
    for (const p of this.puff) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy -= 3 * dt;
      p.life -= dt;
    }
    this.puff = this.puff.filter((p) => p.life > 0);
  }

  drawPuff(ctx, view, pxPerM) {
    for (const p of this.puff) {
      const s = this.track.toScreen(this.camera, view, p.x, 1);
      ctx.fillStyle = `rgba(255,236,160,${clamp(p.life / 0.5, 0, 1) * 0.8})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y + 4 - p.y * pxPerM, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Where the crossbar is headed: at rest until your hips pass it, then with
   * them, but never above where your body crosses it (once that's known), so
   * it stops right where you go over.
   */
  barHeight() {
    const top = Math.max(this.cfg.bar.rest, this.barTop);
    const h = this.vault?.barBody;
    return h == null ? top : Math.min(h, top);
  }

  /** 0 at the plant .. 1 once the swing has fully taken over from the run (PLANT_BLEND s). */
  plantBlend(t) {
    if (!this.plantFrom) return 1;
    return ease(clamp((t - (this.plantShownT ?? this.plantT)) / PLANT_BLEND, 0, 1));
  }

  /** The tip reached the box at t (the physics' step); `shownT`: now, when the swing starts to be drawn. */
  plant(t, shownT = t) {
    this.plantT = t;
    this.plantShownT = shownT;
    this.stats.topSpeed = Math.max(this.stats.topSpeed, this.sim.v);
    this.vault = { v: this.sim.v, u: 0, sw: null, height: null, barBody: null };
    this.kickLeft = this.cfg.camera.plantKick ?? 0; // the jolt as the pole bites (followCamera)
    this.plantFrom = { hip: { ...this.hip }, pose: this.lastPose ?? null };
    this.buzz(20);
    this.setState('vault');
  }

  /**
   * Off the pole: the rest of the vault is decided now (there's nothing left
   * to press), so it's run to the end at once and played back: the body's
   * path, when it reaches the bar, when it comes to rest, and your height.
   * The hips start where the swing had them and settle onto the body's path
   * over FLY_BLEND s.
   */
  takeOff(t) {
    const vt = this.vault;
    const tick = this.cfg.physics.tick;
    const s = this.sim;
    const path = [{ ...s.body }];
    let tBar = null;
    let landAt = null; // s after leaving the pole that you touch down
    const run = s.clone();
    while (!run.over && path.length < 600) {
      run.step();
      path.push({ ...run.body });
      if (tBar == null && run.body.x >= this.cfg.uprightX) tBar = (path.length - 1) * tick;
      if (run.landed && landAt == null) landAt = (path.length - 1) * tick;
    }
    vt.height = run.mark;
    vt.barBody = run.barBody;
    const T = (path.length - 1) * tick;
    const body0 = path[0];
    const sw = vt.sw ?? this.swingAt(s.hands, s.body);
    this.dropPole(t, path.length);
    this.fly = {
      t0: t, path, T, tBar, landAt, weak: run.mark == null,
      landX: path[path.length - 1].x, // where you come to rest (the camera settles there)
      landT: null, // when you landed (game time), set by land()
      off: { x: this.hip.x - body0.x, y: this.hip.y - body0.y },
      topPose: mirror(this.state === 'vault' && this.lastPose ? this.lastPose : sw.pose), // as drawn (the hands as they held the pole)
    };
    this.peak = this.hip.y;
    // The lines you beat move as you cross the bar: by the time you're down, the camera has left the top of the post.
    if (vt.height != null) this.lines.result(vt.height, t + (this.fly.tBar ?? 0));
    this.setState('fly');
  }

  /** Nobody's holding the pole any more: it falls on its own from here (`calm`: steps until you're down). */
  dropPole(t, calm) {
    this.pole = { t0: t, free: new FreePole(this.cfg.physics, this.sim, calm) };
  }

  /**
   * The pose keys off the top of the pole, the original's way: over RISE_POSES s
   * you go from the handstand to face down; once you start to fall, each pose
   * comes at its share of the way down from your peak (SIXTHS). Each is turned to
   * lie nearest the one before (no limb spins the long way round).
   */
  flyTrack() {
    const f = this.fly;
    if (f.track) return f.track;
    const V = VAULT_POSES;
    const { tick, air } = this.cfg.physics;
    let i = f.path.findIndex((p) => p.vy < -air.falling);
    if (i < 0) i = f.path.length - 1;
    const tFall = i * tick;
    const top = f.path[i].y;
    const keys = [[0, f.topPose]];
    const add = (t, pose) => t > keys[keys.length - 1][0] + 0.03 && keys.push([t, pose]);
    if (tFall > 0.28) add(0.25, V.turn);
    if (tFall > 0.4) add(Math.min(RISE_POSES, tFall), V.overBar);
    if (tFall > RISE_POSES) add(tFall, V.overBar);
    for (const [name, n] of SIXTHS) {
      while (i < f.path.length - 1 && f.path[i].y > top * (1 - n / 6)) i++;
      if (f.path[i].y <= top * (1 - n / 6)) add(i * tick, V[name]);
    }
    for (let k = 1; k < keys.length; k++) keys[k] = [keys[k][0], wrapNear(keys[k][1], keys[k - 1][1])];
    f.track = keys;
    return keys;
  }

  /** Flight time at `t` (s since you left the pole). */
  flyClock(t) {
    return t - this.fly.t0;
  }

  /** Hips during the flight, `ta` s after leaving the pole: the body's path, plus where the swing had them, fading out over FLY_BLEND s. */
  flyAt(ta) {
    const f = this.fly;
    const p = pathAt(f.path, ta / this.cfg.physics.tick);
    const fade = 1 - ease(clamp(ta / FLY_BLEND, 0, 1));
    return { x: p.x + f.off.x * fade, y: p.y + f.off.y * fade };
  }

  land(t) {
    const vt = this.vault;
    this.mark = vt.height == null ? { fail: true } : { mark: vt.height };
    if (vt.height == null) this.failWhy = 'short of the bar';
    this.fly.landT = t;
    if (vt.barBody != null) this.track.lastHeight = vt.barBody; // where the bar stopped
    for (let i = 0; i < 14; i++) {
      this.puff.push({ x: this.hip.x + rand(-0.6, 0.6), y: this.cfg.mat.height, vx: rand(-0.6, 0.6), vy: rand(0.3, 1.2), life: rand(0.3, 0.6), r: rand(3, 7) });
    }
    this.buzz(30);
    this.setState('landed');
  }

  /** No press by the time it counted: you've run through, and drop back to the runway. */
  balk(t, why) {
    this.dropPole(t);
    this.balkFall = { t0: t, x: this.hip.x, y: this.hip.y, vx: 0.8, vy: 0.5, T: 0.6 };
    this.fail(why);
  }

  /**
   * Off the pole with no vault: planted far too early, hung on too long, or let
   * go before the plant. As in the original, the physics throws you where it
   * throws you (`path`, worked out now, played back) and you tumble onto your
   * back, roll and get up.
   */
  crash(t, why) {
    const { tick, air } = this.cfg.physics;
    const run = this.sim.clone();
    const path = [{ ...run.body }];
    while (!run.over && path.length < 300) {
      run.step();
      path.push({ ...run.body });
    }
    const fall = Math.max(0, path.findIndex((p) => p.vy < -air.falling)) * tick; // s until you start to come down
    // Down off the top of the pole takes longer: the poses wait for the ground.
    const ground = Math.max(0, path.findIndex((p, i) => i * tick >= fall && p.y < 0.35)) * tick;
    const wait = Math.max(0, ground - fall - 0.34);
    const legs = this.poseFor(); // where you are now, drawn yet or not
    const from = legs.flip ? legs : mirror(legs);
    const named = { ...VAULT_POSES, pushUp: PUSH_UP, stand: UP_AGAIN };
    const keys = [[0, from]];
    for (const [at, name] of CRASH_POSES) {
      const when = Math.max(0.1, fall + at + (at > 0.12 ? wait : 0));
      if (when > keys[keys.length - 1][0] + 0.02) keys.push([when, wrapNear(named[name], keys[keys.length - 1][1])]);
    }
    // Where your feet are drawn as you come off, from the hips and pose just shown.
    const feet = this.hip.y + from.hipY * this.figH;
    this.dropPole(t, path.length);
    this.balkFall = { t0: t, path, keys, fade: 0.2, off: { x: this.hip.x - path[0].x, y: feet - path[0].y }, feet, T: keys[keys.length - 1][0] + 0.3 };
    this.releaseT ??= t;
    this.fail(why);
  }

  fail(why) {
    this.mark = { fail: true };
    this.failWhy = why;
    this.buzz(60);
    this.setState('balk');
  }

  followCamera(dt) {
    const view = this.game.view;
    const r = this.runner;
    // The plant jolt: back over a few frames (about two of the original's), then the follow eases it out.
    if (this.kickLeft > 0) {
      const d = Math.min(this.kickLeft, ((this.cfg.camera.plantKick ?? 0) * dt) / 0.05);
      this.camera.x -= d;
      this.kickLeft -= d;
    }
    // Ahead of you, as in the original: you're in the left third running, further left through
    // the zone as the box comes into view, then back toward the middle off the pole.
    const C = this.cfg.camera;
    const zoneLead = (C.lead ?? 0) + (C.zoneLead ?? 0);
    let lead = C.flyLead ?? 0;
    if (this.state === 'ready' || this.state === 'run') lead = (C.lead ?? 0) + (C.zoneLead ?? 0) * this.zoneProgress();
    else if (this.state === 'vault') lead = zoneLead + (lead - zoneLead) * ease(clamp(this.vault.u, 0, 1));
    let cx = (this.state === 'ready' || this.state === 'run' ? r.x : this.hip.x) + lead;
    if ((this.state === 'landed' || this.state === 'mark') && this.fly) cx = this.fly.landX - 1.5;
    this.camera.follow(cx, this.state === 'run' ? r.v : 0, dt);
    // Rise with the vaulter: keep the head at least topFrac down the screen. At rest the world
    // sits camera.drop of the screen lower (the runway low, as in the original).
    const ground = this.track.toScreen(this.camera, view, this.hip.x, 1).y + 4;
    const headY = ground - (this.hip.y + 0.5 * this.figH) * this.camera.ppm;
    const z = this.zoom;
    let want = Math.max((view.h * (this.cfg.camera.drop ?? 0)) / z, (view.h * this.cfg.camera.topFrac) / z - headY);
    // Running: keep the tip of the carried pole on screen too.
    if ((this.state === 'ready' || this.state === 'run') && this.poleTop != null) want = Math.max(want, (view.safe.t + 12) / z - this.poleTop);
    this.camY = damp(this.camY, want, 6, dt);
  }

  showMark() {
    this.player.jumps.push(this.mark);
    this.ghost.endAttempt(this.mark);
    this.liveField?.result(this.mark);
    this.replay.tryAll();
    if (!this.liveField && this.replay.begin(this.now)) return this.setState('replay');
    this.showMarks();
  }

  /** The replay's over (or skipped): the marks. */
  endReplay() {
    this.replay.end();
    if (this.liveField) this.setState('mark'); // it was in the wait for the next round
    else this.showMarks();
  }

  /** Everyone's marks so far; after your last, the late hits. */
  showMarks() {
    if (this.round >= this.cfg.rounds) {
      this.lines.hold(fieldBest([this.player, ...this.rivals], (a) => this.best(a)));
      this.track.lines = this.lines.at(this.now);
    }
    this.setState('mark');
    // Your last vault: on your feet (on the mat, facing back the way you came), the late hits start
    // (brawl/fieldLateHits.js). Live, straight away (the rounds run on the room's clock); offline,
    // after this vault's card, like the others, so you can see your plant and release (next()).
    if (this.round >= this.cfg.rounds && this.liveField) this.startLateHits();
  }

  rivalTry(rv) {
    return rivalVault({ ...this.lv, cadence: [rv.cadence, rv.cadence] }, this.cfg, () => this.rivalRunUp(rv));
  }

  // ---------------------------------------------------------------- the round's replay (fieldReplay.js)

  replaySpec = { from: 8, miss: 'NO HEIGHT' };

  /** Acting out a rival's vault (understudy.js): the physics from the zone's start, pressing and letting go when they did. */
  act(how) {
    const r = this.runner;
    const { fixedStep } = CONFIG.loop;
    const { tick } = this.cfg.physics;
    const zone = this.plantX - this.cfg.zoneDistance;
    const t = this.now;
    const ticks = (s) => Math.round(s / tick) * tick + 1e-6;
    if (this.state === 'run' && !this.sim && r.x + r.v * fixedStep >= zone) {
      r.x = zone;
      this.runUp.enterZone(t);
      this.startPhysics(t);
    }
    if (this.state !== 'run' && this.state !== 'vault') return;
    if (this.holdT == null && how.press != null && this.plantDueT != null && t >= this.plantDueT + ticks(how.press)) this.plantPress(this.plantDueT + ticks(how.press));
    if (this.holdT != null && this.releaseT == null && this.idealT != null && t >= this.idealT + ticks(how.release)) this.release(Math.max(this.holdT, this.idealT + ticks(how.release)));
  }

  replayStart(rp) {
    this.keptView = { camY: this.camY, bar: this.track.bar, last: this.track.lastHeight };
    this.track.bar = this.cfg.bar.rest;
    this.track.lastHeight = null;
    this.puff = [];
    this.camY = (this.game.view.h * (this.cfg.camera.drop ?? 0)) / this.cfg.camera.zoom;
    this.camera.snapTo(-6);
    // How high each one's body crosses the bar: it goes up for them in turn, and nobody knocks it.
    for (const e of rp.list) {
      e.clears = 0;
      if (e.mark == null) continue;
      for (let i = 0; i < e.play.n; i++) {
        if (e.play.v(i, 1) < this.cfg.uprightX) continue;
        e.clears = this.hipOf(e, e.play.at(e.play.v(i, 0)));
        break;
      }
    }
  }

  replayEnd() {
    this.camY = this.keptView.camY;
    this.track.bar = this.keptView.bar;
    this.track.lastHeight = this.keptView.last;
  }

  /** How high someone's hips are (m) in a recorded frame. */
  hipOf(e, frame) {
    return frame.e + frame.pose.hipY * tallOf(e.colors);
  }

  replayLand(rp, e) {
    if (e.mark == null) return;
    const x = e.play.at(Math.min(e.play.duration, e.t0 + rp.t)).x;
    for (let i = 0; i < 8; i++) this.puff.push({ x: x + rand(-0.6, 0.6), y: this.cfg.mat.height, vx: rand(-0.6, 0.6), vy: rand(0.3, 1.2), life: rand(0.3, 0.6), r: rand(3, 7) });
  }

  replayStep(rp, dt) {
    const view = this.game.view;
    const C = this.cfg.camera;
    const last = rp.list[rp.list.length - 1];
    const u = ease(clamp(rp.t / last.shownAt, 0, 1));
    this.camera.snapTo(-6 + 5.5 * u);
    let bar = this.track.bar;
    let top = 0; // the highest head
    for (const e of rp.list) {
      const f = e.play.at(Math.min(e.play.duration, e.t0 + rp.t));
      const hip = this.hipOf(e, f);
      if (e.clears) bar = Math.max(bar, Math.min(hip, e.clears));
      if (!e.landed) top = Math.max(top, hip + 0.5 * tallOf(e.colors));
    }
    this.track.bar = damp(this.track.bar, bar, this.cfg.bar.follow, dt);
    const headY = this.track.toScreen(this.camera, view, 0, 1).y + 4 - top * this.camera.ppm;
    this.camY = damp(this.camY, Math.max((view.h * (C.drop ?? 0)) / this.zoom, (view.h * C.topFrac) / this.zoom - headY), 6, dt);
    this.stepPuff(dt);
  }

  renderReplay(ctx, view) {
    const tr = this.track;
    const cam = this.camera;
    const pxPerM = cam.ppm * tr.figureScale(1);
    tr.lines = this.lines.at(this.now);
    ctx.save();
    this.frame(ctx, view);
    tr.draw(ctx, view, cam);
    tr.drawMat(ctx, view, cam);
    tr.drawUprightsBack(ctx, view, cam);
    const figs = this.replay.figures();
    for (const f of figs) this.drawGhostFigure(ctx, view, pxPerM, f);
    this.drawPuff(ctx, view, pxPerM);
    tr.drawUprightsFront(ctx, view, cam);
    this.replay.drawTags(ctx, figs, (f) => {
      const p = tr.toScreen(cam, view, f.frame.x, 1);
      return { x: p.x, y: p.y + 4 + f.dy - (f.frame.e + tallOf(f.colors) * 1.05) * pxPerM };
    });
    ctx.restore();
    this.replay.drawHUD(ctx, view);
  }

  /** A rival's speed into the plant zone (same running as yours; it holds through the zone). */
  rivalRunUp(rv) {
    return runUpSpeed({ from: -this.cfg.runway, line: this.plantX, end: this.plantX - this.cfg.zoneDistance, zoneDistance: this.cfg.zoneDistance, glide: this.cfg.glide, level: this.lv, cadence: rv.cadence });
  }


  next() {
    if (this.liveField) return this.liveField.next();
    if (this.round < this.cfg.rounds) this.startRound();
    else this.startLateHits(); // the results follow (fieldLateStep)
  }

  startLateHits() {
    startFieldLateHits(this, this.hip.x, this.poseFor(), this.fly ? -1 : 1);
  }

  /** The line under your mark: your plant, release and speed (or why there's no height). */
  markDetail() {
    if (this.kids) return this.tapT != null ? 'Great vault!' : 'Press VAULT to go higher!';
    const vt = this.vault;
    if (this.mark?.fail || !vt) return this.failWhy ?? 'no press at the plant';
    const when = (dt, early, late) => (Math.abs(dt) < 0.016 ? 'on time' : `${Math.abs(dt).toFixed(2)} s ${dt < 0 ? early : late}`);
    const plant = `plant ${when(this.holdT - this.plantT, 'early', 'late')}`;
    const letGo = this.idealT == null ? '' : ` · let go ${when(this.releaseT - this.idealT, 'early', 'late')}`;
    return `${plant}${letGo} · ${(vt.v * 3.6).toFixed(0)} km/h`;
  }

  best(a) {
    const ok = a.jumps.filter((j) => !j.fail).map((j) => j.mark);
    return ok.length ? Math.max(...ok) : null;
  }

  finish() {
    const all = [this.player, ...this.rivals];
    const results = all.map((a) => {
      const b = this.best(a);
      return { name: a.name, key: a.uid, colors: a.colors, isPlayer: a.isPlayer, mark: b, status: b == null ? 'nm' : 'ok' };
    });
    results.sort((a, b) => (b.mark ?? -1) - (a.mark ?? -1));
    const fails = this.player.jumps.filter((j) => j.fail).length;
    flow.results(this.game, this.ev, results, {
      hits: this.stats.hits,
      misses: this.stats.misses,
      topSpeed: this.stats.topSpeed,
      extra: `${fails} ${fails === 1 ? 'miss' : 'misses'}`,
      paceText: `vaults ${this.player.jumps.map((j) => (j.fail ? 'X' : j.mark.toFixed(2))).join(' / ')}`,
      run: this.ghost.best(), // your best vault, frame by frame, for the ghost
      live: !!this.live,
    });
  }

  // ---------------------------------------------------------------- late hits

  /** Round the landing mat, and up on it (brawl/venue.js). */
  lateVenue() {
    const tr = this.track;
    const m = this.cfg.mat;
    return new Venue({
      track: tr,
      camera: this.camera,
      draw: (ctx, view, camera) => {
        tr.draw(ctx, view, camera);
        tr.drawMat(ctx, view, camera);
        tr.drawUprightsBack(ctx, view, camera);
      },
      drawFront: (ctx, view, camera) => tr.drawUprightsFront(ctx, view, camera),
      x: [-12, 17],
      depth: FIELD_DEPTH,
      zPerM: 1 / FIELD_DEPTH,
      // The mat stands `height` off the ground over its middle stretch of the infield (as drawMat).
      floor: (x, d) => (x > m.from && x < m.to && d > 0.12 * FIELD_DEPTH && d < 0.88 * FIELD_DEPTH ? m.height : 0),
    });
  }

  lateUpdate(dt, t) {
    this.after.update(dt, t);
    this.camY = damp(this.camY, 0, 6, dt);
    this.zoom = damp(this.zoom, 1, 6, dt); // back to the usual framing for the late hits
  }

  /** The world's framing: zoomed in from the top of the screen (`camera.zoom`), raised by camY. */
  frame(ctx, view) {
    ctx.translate(view.w / 2, 0);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-view.w / 2, this.camY);
  }

  lateRender(ctx, view) {
    ctx.save();
    this.frame(ctx, view);
    this.after.render(ctx, view);
    ctx.restore();
  }

  markLabel() {
    return this.mark.fail ? 'NO HEIGHT' : `${this.mark.mark.toFixed(2)} m`;
  }

  hitExit(e) {
    const b = this.exitBtn;
    return e.x >= b.x && e.x <= b.x + b.w && e.y >= b.y && e.y <= b.y + b.h;
  }

  // ---------------------------------------------------------------- drawing

  /** How far into the lunge of an early press you are (0: running .. 1). */
  lungeAt(t) {
    return this.state === 'run' && this.holdT != null ? ease(clamp((t - this.holdT) / LUNGE_BLEND, 0, 1)) : 0;
  }

  /** How far into the plant zone you are: 0 at its start, 1 at the plant (in time, once the physics knows when that is). */
  zoneProgress() {
    if (this.runUp.striding) return 0;
    // The physics' plant: the spark reaches the tip as the tip reaches the box.
    if (this.sim && this.plantDueT != null) return clamp((this.now - this.simT0) / Math.max(0.05, this.plantDueT - this.simT0), 0, 1);
    const start = this.plantX - this.cfg.zoneDistance;
    return clamp((this.runner.x - start) / (this.plantX - start), 0, 1);
  }

  poseFor() {
    const now = this.now;
    const r = this.runner;
    const V = VAULT_POSES;
    switch (this.state) {
      case 'ready': {
        const s = Math.sin(now * 1.7);
        return { ...POSES.stand, hipY: POSES.stand.hipY + 0.006 * s, lean: POSES.stand.lean + 0.02 * s, arms: V.carryArms };
      }
      case 'run': {
        // Running with the pole; the hands come up overhead for the plant.
        const run = runUpPose(r);
        const k = ease(clamp((this.zoneProgress() - 0.7) / 0.3, 0, 1)); // hands come up smoothly over the last stretch
        const carry = { ...run, arms: V.carryArms };
        const pose = lerpPose(carry, { ...run, arms: V.plantArms }, k);
        const low = this.lungeAt(now);
        return low > 0 ? lerpPose(pose, V.lunge, low) : pose;
      }
      case 'vault': {
        const pose = (this.vault.sw ?? this.swingAt(this.sim.hands, this.sim.body)).pose;
        const k = this.plantBlend(now);
        const from = this.plantFrom?.pose;
        return k < 1 && from ? lerpPose(wrapNear(from, pose), pose, k) : pose;
      }
      case 'fly': {
        // Off the top (traced from the original): turn to face the bar, face down
        // over it at the peak with the legs dangling, then drop onto your back.
        const pose = sampleTrack(this.flyTrack(), this.flyClock(now));
        return { ...pose, flip: true };
      }
      case 'balk': {
        const ta = now - this.stateT;
        const b = this.balkFall;
        if (b?.keys) return { ...sampleTrack(b.keys, ta), flip: true };
        const from = wrapNear(this.lastPose ?? POSES.stand, POSES.stand);
        return lerpPose(from, POSES.stand, ease(clamp(ta / 0.6, 0, 1)));
      }
      default: {
        if (!this.fly) return POSES.stand;
        // On the mat: land on your back, lie there a moment, sit up, stand.
        // On the mat (from the original): on your back, legs up, legs come down, sit up, stand.
        const age = now - (this.fly.landT ?? this.fly.t0 + this.fly.T);
        const from = { ...wrapNear(this.lastAirPose ?? V.landBack, V.landBack), hipY: V.landBack.hipY };
        const k = (this.cfg.standUp ?? 1.9) / 1.9; // quick, as in the original
        const keys = [[0, from], [0.12, V.landBack], [0.45, V.landBack], [0.85, V.lie], [1.2, V.sitMat], [1.5, V.crouchMat], [1.9, POSES.stand]];
        const pose = sampleTrack(keys.map(([t, p]) => [t * k, p]), age);
        return { ...pose, flip: true };
      }
    }
  }

  render(ctx, view) {
    if (this.after) return fieldLateRender(this, ctx, view);
    if (this.state === 'replay') return this.renderReplay(ctx, view);
    const tr = this.track;
    tr.lines = this.lines.at(this.now);
    const cam = this.camera;
    const pxPerM = cam.ppm * tr.figureScale(1);
    const H = this.figH * pxPerM;
    ctx.save();
    this.frame(ctx, view);
    tr.draw(ctx, view, cam);
    tr.drawMat(ctx, view, cam);
    tr.drawUprightsBack(ctx, view, cam);

    const base = this.poseFor();
    const pose = { ...base, arms: [...base.arms] }; // the grip sets the arms
    this.lastPose = pose;
    const ground = tr.toScreen(cam, view, this.hip.x, 1);
    const groundY = ground.y + 4;
    const onMat = this.hip.x > this.cfg.mat.from && this.hip.x < this.cfg.mat.to;
    const floorY = groundY - (onMat ? this.cfg.mat.height * pxPerM : 0);
    let y;
    if (this.state === 'landed' || this.state === 'mark') {
      y = this.fly ? floorY : groundY; // on the mat (or the runway after a balk)
    } else if (this.state === 'ready' || this.state === 'run') {
      y = groundY - (this.sim ? this.simAt('body', this.now).y : 0) * pxPerM; // pressed: a little hop
    } else if (this.state === 'balk' && this.balkFall.path) {
      y = groundY - this.balkFall.feet * pxPerM;
    } else {
      // Place the figure by its hips.
      y = groundY - this.hip.y * pxPerM - pose.hipY * H;
      if (this.state === 'fly') this.lastAirPose = pose;
    }
    if (this.state === 'balk' && !this.balkFall.path && this.hip.y <= 0.5 * this.figH + 0.01) y = groundY;

    const sx = ground.x;
    this.drawGhost(ctx, view, pxPerM);
    // The pole passes the near side of the body: the athlete, then the pole,
    // then the hands gripping it (the top hand on the very end).
    const pole = this.poleGrip(view, sx, y, H, pose, pxPerM);
    drawFigure(ctx, sx, y, H, pose, this.player.colors, onMat ? floorY : groundY);
    if (pole) {
      strokePole(ctx, pole.e, pole.a, pole.c, pole.b, H);
      if (pole.low) drawHand(ctx, pole.low, H, this.player.colors, true);
      if (pole.held) drawHand(ctx, pole.a, H, this.player.colors);
    }
    if (this.state !== 'mark') {
      const p = this.poleDrawn;
      const rel = (q) => [(q.x - sx) / pxPerM, (q.y - y) / pxPerM];
      const props = p ? [1, ...rel(p.e), ...rel(p.a), ...rel(p.c), ...rel(p.b)] : [0];
      this.ghost.sample(this.now, this.hip.x, (groundY - y) / pxPerM, pose, props);
    }
    this.drawSpark(ctx);
    this.drawPuff(ctx, view, pxPerM);
    tr.drawUprightsFront(ctx, view, cam);
    ctx.restore();

    this.drawControls(ctx, view);
    this.drawHUD(ctx, view);
    if (this.state === 'mark') this.drawMark(ctx, view);
    this.liveField?.draw(ctx, view);
  }

  /** The ghost vaulter (or the other live players) and the pole, see-through, from recorded frames. */
  drawGhost(ctx, view, pxPerM) {
    for (const fig of this.ghost.figures(this.now)) this.drawGhostFigure(ctx, view, pxPerM, fig);
  }

  drawGhostFigure(ctx, view, pxPerM, fig) {
    const g = fig.frame;
    const tr = this.track;
    const ground = tr.toScreen(this.camera, view, g.x, 1);
    const groundY = ground.y + 4 + (fig.dy ?? 0);
    const onMat = g.x > this.cfg.mat.from && g.x < this.cfg.mat.to;
    const floorY = groundY - (onMat ? this.cfg.mat.height * pxPerM : 0);
    const y = groundY - g.e * pxPerM;
    const H = FIG_H * heightOf(fig.colors) * pxPerM;
    // The pole: blended between frames while it's shown in both.
    const [pa, pb] = [g.pa, g.pb];
    const p = pa[0] && pb[0] ? pa.map((v, i) => v + (pb[i] - v) * g.k) : g.k < 0.5 ? pa : pb;
    if (p[0] > 0.5 && !fig.gone) {
      const pt = (i) => ({ x: ground.x + p[i] * pxPerM, y: y + p[i + 1] * pxPerM });
      ctx.save();
      ctx.globalAlpha = fig.solid ? fig.alpha : 0.45;
      strokePole(ctx, pt(1), pt(3), pt(5), pt(7), H);
      ctx.restore();
    }
    this.ghost.drawFigure(ctx, fig, ground.x, y, H, onMat ? floorY : groundY);
  }

  /**
   * The pole and how you hold it: the top hand (the near arm, the one you see)
   * holds the very end the whole time, the bottom hand (far arm) grips about
   * `pole.grip` m further up. Running, the top hand carries the end at the
   * back hip and the bottom hand holds the pole up in front of the chest, tip
   * high; through the plant zone the tip drops to the box and the top hand
   * drives up overhead. On the pole the top hand stays on the end; the bottom
   * hand keeps hold while it can reach and lets go near the top (it leaves
   * first, as in a real vault). Sets the arms of `pose` (a copy), this.sparkAt
   * for drawSpark and this.poleTop for the camera; returns the pole (screen
   * points: e end, a top hand, c bend, b tip, low the bottom hand or null) or
   * null once you've let go and it's fallen.
   */
  poleGrip(view, sx, y, H, pose, pxPerM) {
    const cfg = this.cfg;
    const tr = this.track;
    const box = tr.toScreen(this.camera, view, 0, 1);
    const boxP = { x: box.x, y: box.y + 4 };
    const len = this.L * pxPerM;
    const S = shoulderPos(sx, y, H, pose);
    this.sparkAt = null;
    this.poleTop = null;
    let a, b, sag = 0; // a = top hand (the end), b = tip
    const grip = this.state === 'ready' || this.state === 'run' || this.state === 'vault';
    if (this.state === 'ready' || this.state === 'run') {
      const p = this.zoneProgress();
      // Top hand: at the back hip, driving up overhead over the last stretch of the zone.
      const low = this.lungeAt(this.now);
      const k = Math.max(low, ease(clamp((p - 0.75) / 0.25, 0, 1)));
      const C = VAULT_POSES.carryHand;
      const P = VAULT_POSES.plantHand;
      // Swung round in front of the shoulder (a straight line from hip to overhead passes through
      // the shoulder itself, and the elbow flips).
      const ang0 = Math.atan2(C.x, C.y); // 0 = straight down, + = forward
      let ang1 = Math.atan2(P.x, P.y);
      if (ang1 < ang0) ang1 += 2 * Math.PI;
      const ang = ang0 + (ang1 - ang0) * k;
      const rad = Math.hypot(C.x, C.y) + (Math.hypot(P.x, P.y) - Math.hypot(C.x, C.y)) * k;
      a = { x: S.x + H * rad * Math.sin(ang), y: S.y + H * rad * Math.cos(ang) };
      pose.arms[0] = armIK(S, a, H, -1);
      // Tip high while running, like a real vaulter. Through the plant zone the
      // pole drops, turning to aim at the box: the tip stays on the line from
      // your hands to the box, so it never touches the ground before the box
      // and slides into it at the plant.
      const toBox = Math.atan2(a.y - boxP.y, boxP.x - a.x);
      const drop = ease(clamp(p / cfg.pole.dropShare, 0, 1)); // down early in the zone, then low to the plant
      const psi = cfg.pole.carryAngle + (toBox - cfg.pole.carryAngle) * drop;
      const reach = Math.min(len, Math.hypot(boxP.x - a.x, boxP.y - a.y));
      b = { x: a.x + reach * Math.cos(psi), y: a.y - reach * Math.sin(psi) };
      if (low > 0) {
        // Pressed early: the tip is driven straight down (the physics' tip), then slides along to the box.
        const tip = this.simAt('tip', this.now);
        const t = { x: boxP.x + tip.x * pxPerM, y: boxP.y - Math.max(0, tip.y) * pxPerM };
        b = { x: b.x + (t.x - b.x) * low, y: b.y + (t.y - b.y) * low };
      }
      // The spark sets off from your hands a moment into the zone and runs down to the tip.
      const sd = cfg.pole.sparkDelay ?? 0;
      if (!this.runUp.striding) this.sparkS = p < sd ? null : (p - sd) / (1 - sd);
      this.poleTop = Math.min(a.y, b.y);
    } else if (this.state === 'vault') {
      const sw = this.vault.sw ?? this.swingAt(this.sim.hands, this.sim.body);
      a = handPos(sx, y, H, pose, 0); // the swing hangs you from the top hand
      b = boxP;
      sag = Math.sqrt(Math.max(0, (3 * this.L * (this.L - sw.c)) / 8)) * pxPerM;
    } else {
      // Let go: it falls on its own, bouncing and sliding to rest.
      this.poleDrawn = null;
      if (!this.pole) return null;
      const { top, tip } = this.pole.free.at((this.now - this.pole.t0) / cfg.physics.tick);
      const at = (p) => ({ x: boxP.x + p.x * pxPerM, y: boxP.y - p.y * pxPerM });
      a = at(top);
      b = at(tip);
      const chord = Math.hypot(top.x - tip.x, top.y - tip.y);
      sag = Math.sqrt(Math.max(0, (3 * this.L * (this.L - chord)) / 8)) * pxPerM;
    }
    // Quadratic curve, bowing forward (away from the vaulter) when bent.
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d;
    const ny = dx / d;
    const flip = nx > 0 || ny < 0 ? 1 : -1; // toward the pit / up
    const c = { x: mx + nx * sag * 2 * flip, y: my + ny * sag * 2 * flip };
    const e = a; // the top hand holds the very end
    // Points along the pole by distance from the end (even spacing on a bent pole).
    const q = (k) => ({
      x: (1 - k) * (1 - k) * a.x + 2 * (1 - k) * k * c.x + k * k * b.x,
      y: (1 - k) * (1 - k) * a.y + 2 * (1 - k) * k * c.y + k * k * b.y,
    });
    const N = 32;
    const acc = [0];
    let prev = q(0);
    for (let i = 1; i <= N; i++) {
      const pt = q(i / N);
      acc.push(acc[i - 1] + Math.hypot(pt.x - prev.x, pt.y - prev.y));
      prev = pt;
    }
    const at = (dist) => {
      let i = 1;
      while (i < N && acc[i] < dist) i++;
      const k = (i - 1 + (dist - acc[i - 1]) / Math.max(1e-6, acc[i] - acc[i - 1])) / N;
      return q(clamp(k, 0, 1));
    };
    // Bottom hand: `pole.grip` m up the pole, or as far as the arm reaches; on
    // the pole, too far to reach at all and it has let go (the swing pose's arm).
    let low = null;
    if (grip) {
      const armLen = 0.33 * H * 0.99;
      const g = cfg.pole.grip * this.tall * pxPerM;
      const reaches = (pt) => Math.hypot(pt.x - S.x, pt.y - S.y) <= armLen;
      for (let dist = g; dist >= 0.12 * g; dist -= 0.01 * g) {
        if (!reaches(at(dist))) continue;
        // Exactly as far as it reaches: in whole notches, the nearly straight arm twitches as the grip slides.
        let far = Math.min(g, dist + 0.01 * g);
        for (let i = 0; i < 12 && far > dist; i++) {
          const mid = (dist + far) / 2;
          if (reaches(at(mid))) dist = mid;
          else far = mid;
        }
        low = at(dist);
        break;
      }
      if (!low && this.state !== 'vault') low = at(0.12 * g); // running: always holding on
      if (low) pose.arms[1] = armIK(S, low, H, -1);
      // On the pole the bottom hand follows its target smoothly (letting go, or the grip sliding
      // as the pole bends), and the hand is drawn where the arm actually is.
      if (this.state === 'vault') {
        const prev = this.farArm;
        const dtR = prev ? this.now - prev.t : 0;
        if (prev && dtR > 0 && dtR < 0.1) {
          const k = 1 - Math.exp(-FAR_ARM_RATE * dtR);
          const w = (x, r) => x + 2 * Math.PI * Math.round((r - x) / (2 * Math.PI));
          const cap = FAR_ARM_MAX * dtR; // rad this frame at most
          const go = (from, to) => from + clamp((w(to, from) - from) * k, -cap, cap);
          const t1 = pose.arms[1];
          pose.arms[1] = { upper: go(prev.upper, t1.upper), fore: go(prev.fore, t1.fore) };
        }
        if (!prev || dtR > 0) this.farArm = { ...pose.arms[1], t: this.now };
        else pose.arms[1] = { upper: prev.upper, fore: prev.fore };
        if (low) low = handPos(sx, y, H, pose, 1);
      } else this.farArm = { ...pose.arms[1], t: this.now }; // running: where the plant's smoothing starts from
    }
    this.poleDrawn = { e, a, c, b }; // for the ghost recording
    // Spark: down the pole in the plant zone (reaching the tip as it plants),
    // waiting there until you press, then back up to your hands while you hold.
    let s = null; // 0 = hands, 1 = tip
    if (this.state === 'run' && !this.runUp.striding) s = this.sparkS;
    else if (this.state === 'vault' && this.releaseT == null) {
      const c0 = this.climbStart();
      s = c0 == null || this.idealT == null ? 1 : 1 - clamp((this.now - c0) / Math.max(0.05, this.idealT - c0), 0, 1);
    }
    if (s != null) this.sparkAt = at(s * acc[N]);
    return { e, a, c, b, low, held: grip };
  }

  drawSpark(ctx) {
    const p = this.sparkAt;
    if (!p) return;
    const t = this.now;
    const r = 7 + Math.sin(t * 40) * 1.5;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.4);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,240,140,0.95)');
    g.addColorStop(1, 'rgba(255,170,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 2.4, 0, Math.PI * 2);
    ctx.fill();
    // A few flying sparks.
    ctx.strokeStyle = 'rgba(255,230,120,0.9)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) {
      const ang = i * 1.3 + t * 17;
      const l = r * (1.4 + 0.6 * Math.sin(t * 23 + i));
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(ang) * r * 0.8, p.y + Math.sin(ang) * r * 0.8);
      ctx.lineTo(p.x + Math.cos(ang) * l, p.y + Math.sin(ang) * l);
      ctx.stroke();
    }
  }

  drawControls(ctx) {
    if (this.liveField?.holding) return; // live: the round hasn't started
    const now = this.now;
    const ru = this.runUp;
    ru.drawTargets(ctx, now, this.state === 'ready' || this.state === 'run');
    if (this.kids) {
      // (Still up for a moment on the pole: a late press counts.)
      const up = (this.state === 'run' && this.plantDueT != null) || (this.state === 'vault' && this.releaseT == null);
      if (up && this.tapT == null) drawKidButton(ctx, this.game.view, 'VAULT', this.plantDueT - now);
      return ru.drawRings(ctx, now);
    }
    const orange = (held) => {
      ru.drawOrange(ctx, held ? 0.86 : 1);
      if (held) {
        for (const p of [ru.pads.L, ru.pads.R]) {
          ctx.strokeStyle = 'rgba(255,240,150,0.9)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(p.home.x, p.home.y, p.r * 1.05, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    };
    const holding = this.holdT != null && this.releaseT == null;
    if (holding && (this.state === 'run' || this.state === 'vault')) orange(true);
    else if (this.state === 'vault' && this.holdT == null) orange(false); // planted: press now
    else if (this.state === 'run' && this.holdT == null && ru.blinkOn(now, this.cfg.blink)) orange(false);
    ru.drawRings(ctx, now);
  }

  drawHUD(ctx, view) {
    const s = view.safe;
    const b = this.exitBtn;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
    text(ctx, '✕', b.x + b.w / 2, b.y + b.h / 2 + 1, { size: 20 });
    const mx = b.x + b.w + 12;
    const my = b.y + 6;
    const mw = 150;
    const v = this.vault ? this.vault.v : this.runner.v;
    roundRect(ctx, mx, my, mw, 16, 8);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
    const frac = clamp(v / CONFIG.runner.topSpeed, 0, 1);
    if (frac > 0.02) {
      roundRect(ctx, mx, my, mw * frac, 16, 8);
      ctx.fillStyle = frac > 0.92 ? '#ffb400' : '#59cd90';
      ctx.fill();
    }
    text(ctx, `${(v * 3.6).toFixed(0)} km/h`, mx, my + 30, { size: 13, align: 'left', color: '#fff', shadow: true });
    const best = this.best(this.player);
    text(ctx, `ATTEMPT ${this.round}/${this.cfg.rounds}`, view.w - 16 - s.r, 22 + s.t, { size: 20, align: 'right', color: '#fff', shadow: true });
    text(ctx, `Best ${best == null ? '—' : best.toFixed(2) + ' m'}`, view.w - 16 - s.r, 48 + s.t, { size: 15, align: 'right', color: 'rgba(255,255,255,0.85)', shadow: true });
    if (this.state === 'balk') text(ctx, 'NO HEIGHT', view.w / 2, 40 + s.t, { size: 28, color: '#ff4b3e', shadow: true });
    // Live height while in the air.
    if (this.state === 'fly' || this.state === 'landed') {
      const h = this.vault.height == null ? null : this.state === 'fly' ? Math.min(Math.max(0, this.peak) * this.cfg.physics.markScale, this.vault.height) : this.vault.height;
      if (h != null) text(ctx, `${h.toFixed(2)} m`, view.w / 2, 40 + s.t, { size: 30, color: '#fff', shadow: true });
    }
  }

  /** After each vault: your height (or NO HEIGHT) and everyone's best so far. */
  drawMark(ctx, view) {
    const cx = view.w / 2;
    const w = Math.min(560, view.w - 40);
    const x0 = cx - w / 2;
    roundRect(ctx, x0, 70, w, 330, 18);
    ctx.fillStyle = 'rgba(12,22,44,0.88)';
    ctx.fill();
    const m = this.mark;
    text(ctx, `ATTEMPT ${this.round} OF ${this.cfg.rounds}`, cx, 98, { size: 16, color: 'rgba(255,255,255,0.7)' });
    if (m.fail) text(ctx, 'NO HEIGHT', cx, 150, { size: 52, color: '#ff4b3e', shadow: true });
    else text(ctx, `${m.mark.toFixed(2)} m`, cx, 150, { size: 60, color: '#fff', shadow: true });
    text(ctx, this.markDetail(), cx, 192, { size: 14, weight: 500, color: 'rgba(255,255,255,0.75)', maxWidth: w - 30 });
    const all = [this.player, ...this.rivals].map((a) => ({ a, b: this.best(a) }));
    all.sort((p, q) => (q.b ?? -1) - (p.b ?? -1));
    all.forEach(({ a, b }, i) => {
      const col = i < 3 ? x0 + 40 : x0 + w / 2 + 10;
      const row = i < 3 ? 222 + i * 24 : 222 + (i - 3) * 24;
      ctx.fillStyle = a.colors.shirt;
      ctx.fillRect(col, row - 8, 5, 16);
      text(ctx, `${i + 1}. ${a.name}`, col + 12, row, { size: 15, align: 'left', weight: a.isPlayer ? 800 : 600 });
      text(ctx, b == null ? '—' : `${b.toFixed(2)}`, col + w / 2 - 70, row, { size: 15, align: 'right', weight: a.isPlayer ? 800 : 500 });
    });
    const last = this.round >= this.cfg.rounds;
    const pulse = 0.6 + 0.4 * Math.sin(this.now * 5);
    text(ctx, this.liveField?.hint() ?? (last ? 'Tap to continue' : 'Tap for the next vault'), cx, 372, { size: 18, color: `rgba(255,255,255,${pulse})` });
  }
}

/** Where a stepped path ([{x, y}, ...]) is `k` steps in (held at its ends). */
function pathAt(path, k) {
  const i = clamp(Math.floor(k), 0, path.length - 1);
  const a = path[i];
  const b = path[i + 1] ?? a;
  const u = clamp(k - i, 0, 1);
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

/** A pole from its end `e` through the hands `a`, bending toward `c`, to the tip `b` (screen points). */
function strokePole(ctx, e, a, c, b, H) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#2e6b12';
  ctx.lineWidth = Math.max(3, 0.05 * H);
  ctx.beginPath();
  ctx.moveTo(e.x, e.y);
  ctx.lineTo(a.x, a.y);
  ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
  ctx.stroke();
  ctx.strokeStyle = '#9be14a';
  ctx.lineWidth = Math.max(2, 0.03 * H);
  ctx.stroke();
}
