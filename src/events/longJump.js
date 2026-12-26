import { CONFIG } from '../config.js';
import { aiLevel } from '../survival/survival.js';
import { Camera } from '../core/camera.js';
import { clamp, rand, shuffle } from '../core/math.js';
import { text, roundRect } from '../core/ui.js';
import { player as chosenPlayer, rivals as rivalRoster, heightOf, REFEREE } from '../athletes/roster.js';
import { drawFigure, lerpPose, handPos, longJumpPose, POSES } from '../athletes/stickFigure.js';
import { RunUp } from './runUp.js';
import { Thumbs } from '../core/thumbs.js';
import { runUpSpeed, runUpPose } from './runUpRules.js';
import { liveRandom } from '../core/random.js';
import { flightPath, landingSlide, rivalJump } from './longJumpRules.js';
import { RunwayRenderer, runwayZones } from '../render/runway.js';
import { getDifficulty, hasRivals } from '../core/storage.js';
import { venueFor } from '../render/venues.js';
import { flow } from '../flow.js';
import { Venue, FIELD_DEPTH } from '../brawl/venue.js';
import { startFieldLateHits, fieldLateStep, fieldLateRender } from '../brawl/fieldLateHits.js';
import { FieldGhost } from '../online/fieldGhost.js';
import { LiveField } from '../online/liveField.js';
import * as audio from '../core/audio.js';

const LEFT_KEYS = ['ArrowLeft', 'KeyA', 'KeyZ', 'KeyF'];
const RIGHT_KEYS = ['ArrowRight', 'KeyD', 'KeyX', 'KeyJ'];
const BOTH_KEYS = ['Space', 'ArrowUp'];
const FLOP_HIT = 0.42; // s after a crumpled landing: your face hits the sand

/**
 * Long jump: the original's rules, physics (longJumpRules.js) and animation
 * (stickFigure.js longJumpPose):
 * - Three rounds; your best jump counts against five rivals' best.
 * - Run-up: the 100m's green targets (tap the lit side). The first tap starts
 *   you off.
 * - `zoneDistance` before the board the pads turn orange and BLINK: strides
 *   stop and you carry your speed. Press BOTH to take off. Measured from the
 *   foul line (front of the board), so jump late but not over it: over it is
 *   a foul, and you run on through. A hold
 *   counts as soon as both thumbs are down (one pressed since the pads lit),
 *   however far apart they landed (core/thumbs.js).
 * - At the top of the jump the orange pads come back: press both for the
 *   STRETCH. The sooner, the further, but press both again on the way up and
 *   it's wasted. A thumb still down from the takeoff counts once the other is
 *   pressed near the top (`stretch.grace`); both held all the way from takeoff
 *   do nothing.
 * - You land in the sand, sit, get up; your mark (or FOUL) is shown. Tap to go on.
 *
 * States: 'ready' (standing, first target up) → 'run' → 'air' → 'landed' →
 * 'mark' (banner) → next round, or results after the last. A run-through
 * without jumping, or a takeoff over the line: 'overrun' → 'mark' (FOUL).
 */
export class LongJump {
  constructor(ev) {
    this.ev = ev;
    this.cfg = CONFIG.longJump;
    this.level = getDifficulty();
    this.lv = { ...aiLevel(CONFIG.ai, this.level), ...aiLevel(this.cfg.ai, this.level) }; // survival: blended to the rival's skill
    this.wantsReleases = true; // the orange pads take holds: Input queues the lifts too (core/thumbs.js)
    this.thumbs = new Thumbs();
  }

  enter() {
    const cfg = this.cfg;
    this.track = new RunwayRenderer(cfg.runway, cfg.pit, runwayZones(cfg), venueFor(this.live), cfg.metre);
    this.camera = new Camera();
    const me = chosenPlayer(this.ev.id);
    this.player = { name: this.live ? this.live.name : me.name, colors: me.colors, isPlayer: true, jumps: [] }; // live: your username, as the others see you
    // Five rivals, each with a fixed run-up pace for the whole competition.
    this.rivals = shuffle(rivalRoster(this.ev.id, this.level))
      .slice(0, 5)
      .map((r) => ({ name: r.name, colors: r.colors, isPlayer: false, jumps: [], cadence: rand(...this.lv.cadence) }));
    this.exitBtn = { x: 0, y: 0, w: 44, h: 40 };
    this.stats = { hits: 0, misses: 0, topSpeed: 0 };
    this.runUp = new RunUp(this.stats); // the 100m's targets and running (runUp.js)
    this.round = 0;
    this.liveField = this.live ? new LiveField(this) : null;
    if (this.liveField) this.rivals = this.liveField.people; // live: just the other players, so every phone has the same results
    else if (!hasRivals()) this.rivals = []; // Training: just you (and your ghost)
    this.ghost = new FieldGhost(this.ev, this.liveField);
    this.onResize(this.game.view);
    this.startRound();
  }

  exit() {
    if (this.handedOver) return; // still running under the results (leave())
    this.liveField?.close();
    this.after?.exit();
  }

  /** The results screen is done with the jump underneath it. */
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
    const t = this.now;
    this.runner = this.runUp.begin(-this.cfg.runway, t, liveRandom(this.live, this.live?.stage(this.ev.id, this.round), 'targets')); // live: this round's run-up targets are the same for everyone
    this.press = { L: -Infinity, R: -Infinity };
    this.thumbs.reset();
    this.jump = null; // { x0, v, t0, path, apexT, stretchT, stretchK, early, foul, x, y, landT }: x, y = the point the physics flies (your feet)
    this.mark = null; // this round's result: { mark } or { foul: true }
    this.puff = [];
    this.track.marks = [];
    this.track.footmarks = [];
    this.airPose = null; // the pose you were in as the stretch, or the landing, began
    this.ghost.startAttempt(t);
    this.liveField?.begin();
    this.setState('ready');
    this.camera.snapTo(this.runner.x);
  }

  setState(s) {
    this.state = s;
    this.stateT = this.now;
    audio.onState(s, this.mark); // the crowd: building on the run-up, a cheer or a groan at the landing
  }

  // ---------------------------------------------------------------- input

  mapInput(e) {
    if (e.type === 'down') return e.x < this.game.view.w / 2 ? 'L' : 'R';
    if (e.type !== 'key') return null; // lifts ('up', 'keyup') only go to the thumbs
    if (LEFT_KEYS.includes(e.code)) return 'L';
    if (RIGHT_KEYS.includes(e.code)) return 'R';
    if (BOTH_KEYS.includes(e.code)) return 'BOTH';
    return null;
  }

  /** Both thumbs within the chord window (or the both-key) → true. */
  chord(action, t) {
    if (action === 'BOTH') return true;
    this.press[action] = t;
    const other = action === 'L' ? 'R' : 'L';
    return t - this.press[other] <= this.cfg.chordWindow;
  }

  update(dt, t) {
    if (this.liveField?.update(dt, t)) return; // live: waiting for a round, or for the others
    if (this.after) return fieldLateStep(this, dt, t); // after your last jump
    const end = t + dt;
    for (const e of this.game.input.consume(end)) {
      if (e.type === 'down' && this.hitExit(e)) return flow.menu(this.game);
      if (e.type === 'key' && e.code === 'Escape') return flow.menu(this.game);
      this.thumbs.track(e, (x) => this.mapInput(x)); // every press and lift, strides too
      if (this.state === 'mark') {
        if (end - this.stateT > 0.4 && (e.type === 'down' || (e.type === 'key' && (e.code === 'Enter' || e.code === 'Space')))) return this.next();
        continue;
      }
      const action = this.mapInput(e);
      if (action == null) continue;
      if ((this.state === 'ready' || this.state === 'run') && this.runUp.striding) this.stride(action, e.t);
      else if (this.state === 'run' && !this.runUp.striding) {
        // A snap chord, or both thumbs now down (one pressed since the pads lit).
        const both = this.chord(action, e.t) || this.thumbs.both(this.runUp.armT) != null;
        if (both && this.runUp.settled(e.t, this.cfg.settle)) this.takeoff(e.t);
      } else if (this.state === 'air' && this.jump.stretchT == null && !this.jump.early) {
        const j = this.jump;
        const grace = j.apexT - this.cfg.stretch.grace;
        const snap = e.t > j.t0 && this.chord(action, e.t); // a fresh pair of presses, or the both-key
        if (e.t >= j.apexT) {
          if (snap || this.thumbs.both(grace) != null) this.stretch(e.t);
        } else if (e.t < grace && (snap || this.thumbs.both(j.t0 + 1e-6) != null)) this.stretchEarly(e.t);
      }
    }
    this.holdGates(end);
    this.simulate(dt, t);
    this.runUp.update(end);
  }

  /**
   * Holds, checked every step (`end`: the end of this step), not just when a
   * finger goes down: thumbs that are down when a gate opens count as a press
   * then. A snap tap has already been taken by the event loop.
   */
  holdGates(end) {
    if (this.state === 'run' && this.runUp.settled(this.now, this.cfg.settle)) {
      const t2 = this.thumbs.both(this.runUp.armT);
      if (t2 != null) this.takeoff(Math.max(t2, this.now));
    } else if (this.state === 'air' && this.jump.stretchT == null && end >= this.jump.apexT) {
      const j = this.jump;
      const t2 = j.early ? null : this.thumbs.both(j.apexT - this.cfg.stretch.grace);
      if (t2 != null) this.stretch(Math.max(t2, j.apexT));
    }
  }

  stride(side, t) {
    if (this.runUp.stride(side, t) === 'hit' && this.state === 'ready') this.setState('run');
  }

  takeoff(t) {
    const r = this.runner;
    this.track.footmarks.push({ x: r.x, foul: r.x > 0 }); // where you took off, left on the runway
    this.stats.topSpeed = Math.max(this.stats.topSpeed, r.v);
    this.press = { L: -Infinity, R: -Infinity }; // the stretch takes a fresh pair of presses
    if (r.x > 0) {
      // Over the line: a foul there and then. No jump: a bound, and you run on.
      this.jump = { x0: r.x, v: r.v, t0: t, foul: true, from: this.takeoffPose ?? runUpPose(r) };
      this.runThrough();
      return;
    }
    // Until you stretch, you're on course to crumple (flightPath with no stretch).
    const path = flightPath({ takeoffX: r.x, v: r.v }, this.cfg);
    this.jump = { x0: r.x, v: r.v, t0: t, path, apexT: t + path.apex, stretchT: null, stretchK: 0, early: false, foul: false, x: r.x, y: 0 };
    this.setState('air');
  }

  /** A foul on the ground: you ease up through the sand. */
  runThrough() {
    this.mark = { foul: true };
    this.stats.topSpeed = Math.max(this.stats.topSpeed, this.runner.v);
    this.runner.finished = true; // brake
    this.setState('overrun');
  }

  /** Both thumbs at the top of the jump: throw yourself forward, from here. */
  stretch(t) {
    const j = this.jump;
    if (t >= j.t0 + j.path.time) return; // already in the sand
    j.airFrom = this.airPoseAt(t);
    j.path = flightPath({ takeoffX: j.x0, v: j.v, stretchDelay: t - j.apexT }, this.cfg);
    j.stretchT = t;
    j.stretchK = j.path.k;
  }

  /** Both pressed again on the way up: that was the stretch, wasted. */
  stretchEarly(t) {
    const j = this.jump;
    j.early = true;
    j.path = flightPath({ takeoffX: j.x0, v: j.v, early: t - j.t0 }, this.cfg);
  }

  // ---------------------------------------------------------------- simulation

  simulate(dt, t) {
    const cfg = this.cfg;
    const r = this.runner;
    if (this.state === 'ready' || this.state === 'run' || this.state === 'overrun') {
      r.update(dt, t);
      // The glide (no strides, your speed holds), then the takeoff zone: the pads turn orange and blink.
      if (this.state === 'run') this.runUp.approach(-r.x, cfg, t, t + dt);
      if (this.state === 'run' && r.x >= cfg.overrun) this.runThrough(); // over the line without jumping
      if (this.state === 'overrun' && t - this.stateT > 1.2) this.showMark();
    } else if (this.state === 'air') {
      const j = this.jump;
      const ta = t + dt - j.t0;
      const p = j.path.at(Math.min(ta, j.path.time));
      j.x = p.x;
      j.y = p.y;
      if (ta >= j.path.time) this.land(j.t0 + j.path.time);
    } else if (this.state === 'landed') {
      // Momentum carries you on through the sand, trailing sand behind.
      const j = this.jump;
      const was = j.x;
      j.x = j.path.landX + landingSlide(j.path, cfg.landing, t + dt - j.landT);
      if (j.x - was > 0.02 && Math.random() < 0.5) this.kickSand(j.x + 0.2, 1);
      if (j.path.collapse && !j.flopped && t - j.landT >= FLOP_HIT) {
        // Crumpled: face-first into the sand.
        j.flopped = true;
        this.kickSand(j.x + 0.7 * CONFIG.figure.height, 12);
        navigator.vibrate?.(30);
      }
      if (t - this.stateT > cfg.markHold) this.showMark();
    }
    for (const p of this.puff) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy -= 6 * dt;
      p.life -= dt;
    }
    this.puff = this.puff.filter((p) => p.life > 0 && p.y > -0.05);
    this.camera.follow(this.bodyX(), this.state === 'air' ? this.jump.path.vx0 : r.v, dt);
  }

  /** Where you are along the runway: in a jump, the point the physics flies. */
  bodyX() {
    return this.jump?.x ?? this.runner.x;
  }

  land(t) {
    const j = this.jump;
    j.airFrom = this.airPoseAt(t);
    j.landT = t;
    j.x = j.path.landX;
    j.y = 0;
    this.mark = j.path.mark == null ? { foul: true } : { mark: j.path.mark }; // short of the line: no mark
    this.track.marks.push({ x: j.path.landX });
    this.kickSand(j.path.landX, this.cfg.landing.splash); // where the heels go in
    navigator.vibrate?.(30);
    this.setState('landed');
  }

  kickSand(x, n) {
    for (let i = 0; i < n; i++) {
      this.puff.push({ x: x + rand(-0.3, 0.3), y: 0, vx: rand(-0.8, 1.8), vy: rand(0.8, 3.2), life: rand(0.45, 0.9), r: rand(4, 11) });
    }
  }

  /** Record this round for everyone and show the banner. */
  showMark() {
    this.player.jumps.push(this.mark);
    this.ghost.endAttempt(this.mark);
    this.liveField?.result(this.mark);
    const cfg = this.cfg;
    for (const rv of this.rivals) {
      if (rv.live) continue; // another player: their marks come from their phone
      const level = { ...this.lv, cadence: [rv.cadence, rv.cadence] };
      rv.jumps.push(rivalJump(level, cfg, (runway) => this.rivalRunUp(rv, runway)));
    }
    this.setState('mark');
    // Your last jump: up on your feet in the sand, the late hits start (brawl/fieldLateHits.js).
    if (this.round >= this.cfg.rounds) startFieldLateHits(this, this.bodyX(), this.poseFor());
  }

  /** A rival's speed at takeoff after their run-up (same physics as yours). */
  rivalRunUp(rv, runway) {
    return runUpSpeed({ from: -runway, line: 0, end: -1, zoneDistance: this.cfg.zoneDistance, glide: this.cfg.glide, level: this.lv, cadence: rv.cadence });
  }

  next() {
    if (this.liveField) return this.liveField.next();
    if (this.round < this.cfg.rounds) this.startRound();
    else this.finish();
  }

  best(a) {
    const ok = a.jumps.filter((j) => !j.foul).map((j) => j.mark);
    return ok.length ? Math.max(...ok) : null;
  }

  finish() {
    const all = [this.player, ...this.rivals];
    const results = all.map((a) => {
      const b = this.best(a);
      return { name: a.name, key: a.uid, colors: a.colors, isPlayer: a.isPlayer, mark: b, status: b == null ? 'nm' : 'ok' };
    });
    results.sort((a, b) => (b.mark ?? -1) - (a.mark ?? -1));
    const fouls = this.player.jumps.filter((j) => j.foul).length;
    flow.results(this.game, this.ev, results, {
      hits: this.stats.hits,
      misses: this.stats.misses,
      topSpeed: this.stats.topSpeed,
      extra: `${fouls} ${fouls === 1 ? 'foul' : 'fouls'}`,
      paceText: `jumps ${this.player.jumps.map((j) => (j.foul ? 'X' : j.mark.toFixed(2))).join(' / ')}`,
      run: this.ghost.best(), // your best jump, frame by frame, for the ghost
      live: !!this.live,
    });
  }

  // ---------------------------------------------------------------- late hits

  /** Round the sand pit (brawl/venue.js). */
  lateVenue() {
    return new Venue({
      track: this.track,
      camera: this.camera,
      draw: (ctx, view, camera) => {
        this.track.draw(ctx, view, camera);
        if (!this.refereeFights) this.drawReferee(ctx, view, camera.ppm * this.track.figureScale(1)); // offline he's in the late hits instead
      },
      x: [-4, 23],
      depth: FIELD_DEPTH,
      zPerM: 1 / FIELD_DEPTH,
    });
  }

  lateUpdate(dt, t) {
    this.after.update(dt, t);
  }

  lateRender(ctx, view) {
    this.after.render(ctx, view);
  }

  markLabel() {
    return this.mark.foul ? 'FOUL' : `${this.mark.mark.toFixed(2)} m`;
  }

  hitExit(e) {
    const b = this.exitBtn;
    return e.x >= b.x && e.x <= b.x + b.w && e.y >= b.y && e.y <= b.y + b.h;
  }

  // ---------------------------------------------------------------- drawing

  /** Your pose in the air at t: up, or from the moment you stretched. */
  airPoseAt(t) {
    const j = this.jump;
    if (j.stretchT != null && t >= j.stretchT) return longJumpPose.stretch(j.airFrom, t - j.stretchT);
    return longJumpPose.rise(this.takeoffPose ?? runUpPose(this.runner), t - j.t0);
  }

  poseFor() {
    const now = this.now;
    const r = this.runner;
    const run = runUpPose(r);
    if (this.state === 'ready') {
      const s = Math.sin(now * 1.7);
      return { ...POSES.stand, hipY: POSES.stand.hipY + 0.006 * s, lean: POSES.stand.lean + 0.02 * s };
    }
    if (this.state === 'run') return run;
    const j = this.jump;
    if (this.state === 'air') return this.airPoseAt(now);
    if (j?.landT != null) return longJumpPose[j.path.collapse ? 'flop' : 'sit'](j.airFrom, Math.max(0, now - j.landT));
    // A foul: running on, easing up to a stand.
    const on = j ? longJumpPose.foul(j.from, run, r.x - j.x0) : run;
    return r.v > 2 ? on : lerpPose(on, POSES.stand, 1 - r.v / 2);
  }

  render(ctx, view) {
    if (this.after) return fieldLateRender(this, ctx, view);
    this.track.draw(ctx, view, this.camera);
    const tr = this.track;
    const pxPerM = this.camera.ppm * tr.figureScale(1);
    const tall = heightOf(this.player.colors);
    const H = CONFIG.figure.height * pxPerM * tall;
    const air = this.state === 'air';
    const x = this.bodyX();
    const ground = tr.toScreen(this.camera, view, x, 1);
    const groundY = ground.y + 4;
    const pose = this.poseFor();
    if (this.state === 'run') this.takeoffPose = pose;
    const y = air ? groundY - this.jump.y * pxPerM : groundY; // the poses place the body over the point the physics flies
    // Sand puff behind the figure.
    for (const p of this.puff) {
      const s = tr.toScreen(this.camera, view, p.x, 1);
      ctx.fillStyle = `rgba(246,236,210,${clamp(p.life / 0.6, 0, 1) * 0.9})`; // a white burst of sand, as in the original
      ctx.beginPath();
      ctx.arc(s.x, s.y + 4 - p.y * pxPerM, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawReferee(ctx, view, pxPerM);
    for (const fig of this.ghost.figures(this.now)) {
      const g = fig.frame;
      const gp = tr.toScreen(this.camera, view, g.x, 1);
      const gH = CONFIG.figure.height * pxPerM * heightOf(fig.colors);
      this.ghost.drawFigure(ctx, fig, gp.x, gp.y + 4 - g.e * pxPerM, gH, gp.y + 4);
    }
    drawFigure(ctx, ground.x, y, H, pose, this.player.colors, groundY);
    if (this.state !== 'mark') this.ghost.sample(this.now, x, (groundY - y) / pxPerM, pose);
    this.drawControls(ctx, view);
    this.drawHUD(ctx, view);
    if (this.state === 'mark') this.drawMark(ctx, view);
    this.liveField?.draw(ctx, view);
  }

  /** Where the referee stands, as the late hits measure it (brawl/venue.js): 0.35 m past the line, on the far side. */
  refereeSpot() {
    return { x: 0.35, d: 0.9 * FIELD_DEPTH, facing: 1 };
  }

  /**
   * The official at the foul line, on the far side of the runway (as in the
   * original): white uniform, red cap. After a jump they raise a flag, white
   * for a valid jump and red for a foul, as real officials do.
   */
  drawReferee(ctx, view, pxPerM) {
    const tr = this.track;
    const z = tr.zNear + 0.9;
    const p = tr.project(this.camera, view, 0.35, z);
    if (p.x < -60 || p.x > view.w + 60) return;
    const H = CONFIG.figure.height * pxPerM * Math.pow(tr.scaleAt(z), 0.2) * 0.95;
    const y = p.y + 4;
    const verdict = this.state === 'landed' || this.state === 'mark' || (this.state === 'overrun' && this.now - this.stateT > 0.5) ? this.mark : null;
    const up = verdict && (this.state !== 'landed' || this.now - this.jump.landT > 0.35);
    const pose = up
      ? { ...POSES.stand, arms: [{ upper: 2.9, fore: 3.05 }, { upper: -0.1, fore: 0.05 }] }
      : { ...POSES.stand, arms: [{ upper: -0.15, fore: 0.35 }, { upper: -0.2, fore: 0.3 }] };
    drawFigure(ctx, p.x, y, H, pose, REFEREE.colors);
    if (up) {
      const hand = handPos(p.x, y, H, pose, 0);
      ctx.strokeStyle = '#6b5a3a';
      ctx.lineWidth = Math.max(2, 0.02 * H);
      ctx.beginPath();
      ctx.moveTo(hand.x, hand.y + 0.05 * H);
      ctx.lineTo(hand.x, hand.y - 0.28 * H);
      ctx.stroke();
      ctx.fillStyle = verdict.foul ? '#e8281e' : '#ffffff';
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.rect(hand.x, hand.y - 0.28 * H, 0.2 * H, 0.14 * H);
      ctx.fill();
      ctx.stroke();
    }
  }

  drawControls(ctx) {
    if (this.liveField?.holding) return; // live: the round hasn't started
    const now = this.now;
    const ru = this.runUp;
    ru.drawTargets(ctx, now, this.state === 'ready' || this.state === 'run');
    if (this.state === 'run' && ru.blinkOn(now, this.cfg.blink)) ru.drawOrange(ctx);
    const j = this.jump;
    if (this.state === 'air' && now >= j.apexT && j.stretchT == null && !j.early) ru.drawOrange(ctx);
    ru.drawRings(ctx, now);
  }

  drawHUD(ctx, view) {
    const s = view.safe;
    const b = this.exitBtn;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
    text(ctx, '✕', b.x + b.w / 2, b.y + b.h / 2 + 1, { size: 20 });
    // Speed meter.
    const mx = b.x + b.w + 12;
    const my = b.y + 6;
    const mw = 150;
    const v = this.state === 'air' ? this.jump.v : this.runner.v;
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
    // Round and best (top right).
    const best = this.best(this.player);
    text(ctx, `ROUND ${this.round}/${this.cfg.rounds}`, view.w - 16 - s.r, 22 + s.t, { size: 20, align: 'right', color: '#fff', shadow: true });
    text(ctx, `Best ${best == null ? '—' : best.toFixed(2) + ' m'}`, view.w - 16 - s.r, 48 + s.t, { size: 15, align: 'right', color: 'rgba(255,255,255,0.85)', shadow: true });
  }

  /** After each jump: your mark (or FOUL) and everyone's best so far. */
  drawMark(ctx, view) {
    const cx = view.w / 2;
    const w = Math.min(560, view.w - 40);
    const x0 = cx - w / 2;
    roundRect(ctx, x0, 70, w, 330, 18);
    ctx.fillStyle = 'rgba(12,22,44,0.88)';
    ctx.fill();
    const m = this.mark;
    text(ctx, `ROUND ${this.round} OF ${this.cfg.rounds}`, cx, 98, { size: 16, color: 'rgba(255,255,255,0.7)' });
    if (m.foul) text(ctx, 'FOUL', cx, 150, { size: 60, color: '#ff4b3e', shadow: true });
    else text(ctx, `${m.mark.toFixed(2)} m`, cx, 150, { size: 60, color: '#fff', shadow: true });
    const j = this.jump;
    const cm = (x) => ((Math.abs(x) * 100) / this.cfg.metre).toFixed(0); // in metres of jump, like the mark
    let detail = 'ran through without jumping';
    if (j?.foul) detail = `over the line by ${cm(j.x0)} cm`;
    else if (j) {
      const stretch = j.early ? 'stretched too early' : j.stretchT == null ? 'no stretch' : `stretch ${Math.round(j.stretchK * 100)}%`;
      detail = m.foul ? 'came down short of the line' : `took off ${cm(j.x0)} cm before the line · ${stretch}`;
    }
    text(ctx, detail, cx, 192, { size: 14, weight: 500, color: 'rgba(255,255,255,0.75)', maxWidth: w - 30 });
    // Standings: everyone's best so far.
    const all = [this.player, ...this.rivals].map((a) => ({ a, b: this.best(a) }));
    all.sort((p, q) => (q.b ?? -1) - (p.b ?? -1));
    all.forEach(({ a, b }, i) => {
      const yy = 222 + i * 24;
      const col = i < 3 ? x0 + 40 : x0 + w / 2 + 10;
      const row = i < 3 ? yy : 222 + (i - 3) * 24;
      ctx.fillStyle = a.colors.shirt;
      ctx.fillRect(col, row - 8, 5, 16);
      text(ctx, `${i + 1}. ${a.name}`, col + 12, row, { size: 15, align: 'left', weight: a.isPlayer ? 800 : 600 });
      text(ctx, b == null ? '—' : `${b.toFixed(2)}`, col + w / 2 - 70, row, { size: 15, align: 'right', weight: a.isPlayer ? 800 : 500 });
    });
    const last = this.round >= this.cfg.rounds;
    const pulse = 0.6 + 0.4 * Math.sin(this.now * 5);
    text(ctx, this.liveField?.hint() ?? (last ? 'Tap for results' : 'Tap for the next jump'), cx, 372, { size: 18, color: `rgba(255,255,255,${pulse})` });
  }
}
