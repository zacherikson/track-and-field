import { CONFIG } from '../config.js';
import { aiLevel } from '../survival/survival.js';
import { Camera } from '../core/camera.js';
import { clamp, rand, shuffle } from '../core/math.js';
import { text, roundRect } from '../core/ui.js';
import { player as chosenPlayer, rivals as rivalRoster, heightOf, REFEREE } from '../athletes/roster.js';
import { drawFigure, lerpPose, handPos, longJumpPose, poseShadow, POSES } from '../athletes/stickFigure.js';
import { RunUp } from './runUp.js';
import { Thumbs } from '../core/thumbs.js';
import { runUpSpeed, runUpPose } from './runUpRules.js';
import { liveRandom } from '../core/random.js';
import { flightPath, landingSlide, rivalJump } from './longJumpRules.js';
import { MarkLines, fieldBest } from './markLines.js';
import { worldRecord } from '../online/worldRecords.js';
import { RunwayRenderer, runwayZones } from '../render/runway.js';
import { SandSpray, drawLip } from '../render/sand.js';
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
const FLOP_KNEES = 0.06; // s after a crumpled landing: your knees hit the sand
const FLOP_HIT = 0.42; // and your face
const RISING = [0.75, 1.3]; // s after landing: getting up, the sand running off you
const SINK = 0.035; // figure heights: how deep in the sand you sit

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
 * ['replay' (fieldReplay.js)] → 'mark' (banner) → next round, or results after the last. A run-through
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
    this.kids = kidsMode(); // one JUMP button, and no fouls (CONFIG.kids)
  }

  enter() {
    const cfg = this.cfg;
    this.track = new RunwayRenderer(cfg.runway, cfg.pit, runwayZones(cfg), venueFor(this.live), cfg.metre);
    this.lines = new MarkLines(worldRecord(this.ev));
    this.camera = new Camera();
    const me = chosenPlayer(this.ev.id);
    this.player = { name: this.live ? this.live.name : me.name, colors: me.colors, isPlayer: true, jumps: [] }; // live: your username, as the others see you
    // Five rivals, each with a fixed run-up pace for the whole competition.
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
    this.tapT = null; // kids mode: when JUMP was pressed
    this.jump = null; // { x0, v, t0, path, apexT, stretchT, stretchK, early, foul, x, y, landT }: x, y = the point the physics flies (your feet)
    this.mark = null; // this round's result: { mark } or { foul: true }
    this.sand = new SandSpray();
    this.lines.hold(fieldBest([this.player, ...this.rivals], (a) => this.best(a))); // the best so far, everyone's
    this.track.marks = [];
    this.track.specks = this.sand.specks;
    this.track.footmarks = [];
    this.airPose = null; // the pose you were in as the stretch, or the landing, began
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
    if (this.state === 'overrun' || this.state === 'landed') this.replay.prepare();
    const end = t + dt;
    for (const e of this.game.input.consume(end)) {
      if (e.type === 'down' && this.hitExit(e)) return flow.menu(this.game);
      if (e.type === 'key' && e.code === 'Escape') return flow.menu(this.game);
      this.thumbs.track(e, (x) => this.mapInput(x)); // every press and lift, strides too
      if (this.state === 'replay') {
        if (this.replay.skippable && (e.type === 'down' || e.type === 'key')) this.endReplay();
        continue;
      }
      if (this.state === 'mark') {
        if (end - this.stateT > 0.4 && (e.type === 'down' || (e.type === 'key' && (e.code === 'Enter' || e.code === 'Space')))) return this.next();
        continue;
      }
      const action = this.mapInput(e);
      if (action == null) continue;
      if ((this.state === 'ready' || this.state === 'run') && this.runUp.striding) this.stride(action, e.t);
      else if (this.kids) {
        // JUMP: in the zone (past your last strides), or a little late, as long as you're still going up.
        if ((this.state === 'run' && this.runUp.settled(e.t, this.cfg.settle)) || (this.state === 'air' && e.t < this.jump.apexT)) this.tapT ??= e.t;
      } else if (this.state === 'run' && !this.runUp.striding) {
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
    if (this.state === 'replay') {
      if (this.replay.update(dt, t)) this.endReplay();
      return;
    }
    if (this.state === 'mark' && this.replay.beginLive(t)) return this.setState('replay');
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
    if (this.kids) return this.kidGates();
    if (this.state === 'run' && this.runUp.settled(this.now, this.cfg.settle)) {
      const t2 = this.thumbs.both(this.runUp.armT);
      if (t2 != null) this.takeoff(Math.max(t2, this.now));
    } else if (this.state === 'air' && this.jump.stretchT == null && end >= this.jump.apexT) {
      const j = this.jump;
      const t2 = j.early ? null : this.thumbs.both(j.apexT - this.cfg.stretch.grace);
      if (t2 != null) this.stretch(Math.max(t2, j.apexT));
    }
  }

  /** Kids mode: the jump when JUMP is pressed (not before `earliest`), or at the line whatever happens; pressed, you stretch too. */
  kidGates() {
    const K = CONFIG.kids.longJump;
    const r = this.runner;
    if (this.state === 'run' && !this.runUp.striding) {
      const atLine = r.x + 2 * r.v * CONFIG.loop.fixedStep >= 0;
      if (atLine || (this.tapT != null && r.x >= -K.earliest)) this.takeoff(this.now);
    } else if (this.state === 'air' && this.tapT != null && this.jump.stretchT == null && this.now >= this.jump.apexT + K.stretch) this.stretch(this.now);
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
      // Momentum carries you on through the sand, digging a furrow and ploughing it up ahead of you.
      const j = this.jump;
      const was = j.x;
      const on = t + dt - j.landT;
      j.x = j.path.landX + landingSlide(j.path, cfg.landing, on);
      if (!j.splashed && (!j.path.collapse || on >= FLOP_KNEES)) this.splash(j);
      if (j.splashed) this.plough(j, (j.x - was) / dt, dt);
      if (j.path.collapse && !j.flopped && on >= FLOP_HIT) this.faceDown(j);
      if (on > RISING[0] && on < RISING[1] && this.inPit(j.x) && Math.random() < 40 * dt) {
        this.sand.burst(j.x + (j.path.collapse ? 0.5 : 0), 1, { up: 0.2, along: 0.1, spread: 0.25, y: 0.7 }); // off your back as you get up
      }
      if (t - this.stateT > cfg.markHold) this.showMark();
    }
    this.sand.update(dt);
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
    if (!this.mark.foul) this.lines.result(this.mark.mark, t + 0.4); // once the splash is over
    this.buzz(30);
    this.setState('landed');
  }

  /** Is x (m) in the sand? (Down short of the pit, there's none to throw.) */
  inPit(x) {
    return x > this.track.pit.from && x < this.track.pit.to;
  }

  /** Down: your heels (or knees) go in, and the sand flies up ahead of you. */
  splash(j) {
    j.splashed = true;
    j.dug = { x: j.path.landX, x1: j.x, face: null };
    this.track.marks.push(j.dug);
    if (!this.inPit(j.x)) return;
    const n = this.cfg.landing.splash;
    if (j.path.collapse) this.sand.burst(j.x, n * 0.6, { up: 4.4, along: 3.5 });
    else {
      this.sand.burst(j.x + 0.1, n * 0.6, { up: 6, along: 6 }); // a sheet of it, out ahead
      this.sand.burst(j.x, n * 0.4, { up: 5.5, along: 2.2 }); // and up around you
    }
    this.sand.haze(j.x + 0.2, 12, { along: 6, size: 0.55 });
    audio.cue('sand', j.path.collapse ? 0.7 : 1);
  }

  /** Sliding on at `v` m/s: the furrow lengthens, and sand sprays off its front. */
  plough(j, v, dt) {
    j.dug.x1 = Math.max(j.dug.x1, j.x + (j.path.collapse ? 0.15 : 0.3));
    if (v < 0.5 || !this.inPit(j.x)) return;
    const k = this.cfg.landing.splash / 200;
    if (Math.random() < v * 11 * k * dt) this.sand.burst(j.x + 0.35, 3, { up: 0.8 + 0.4 * v, along: 0.8 * v });
    if (Math.random() < v * 2.4 * dt) this.sand.haze(j.x + 0.2, 1, { along: 0.7 * v, size: 0.38 });
  }

  /** Crumpled: face-first into the sand. */
  faceDown(j) {
    j.flopped = true;
    const H = CONFIG.figure.height;
    j.dug.face = [j.x + 0.1 * H, j.x + 0.85 * H];
    this.buzz(30);
    if (!this.inPit(j.x + 0.5 * H)) return;
    this.sand.burst(j.x + 0.5 * H, this.cfg.landing.splash * 0.5, { up: 4, along: 1.5, spread: 0.6 });
    this.sand.haze(j.x + 0.6 * H, 6, { along: 1, spread: 0.6 });
    audio.cue('sand', 0.8, 0.8);
  }

  /** 0..1: how far into the sand you are now: in as you land, out as you stand up. */
  sunk() {
    const j = this.jump;
    if (!j?.splashed || !this.inPit(j.x)) return 0;
    const on = this.now - j.landT;
    return clamp(on / 0.1, 0, 1) * clamp((1.25 - on) / 0.35, 0.3, 1);
  }

  /** Record this round for everyone and show the banner. */
  showMark() {
    this.player.jumps.push(this.mark);
    this.ghost.endAttempt(this.mark);
    this.liveField?.result(this.mark);
    const cfg = this.cfg;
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
    // Your last jump: up on your feet in the sand, the late hits start (brawl/fieldLateHits.js).
    if (this.round >= this.cfg.rounds) startFieldLateHits(this, this.bodyX(), this.poseFor());
  }

  rivalTry(rv) {
    return rivalJump({ ...this.lv, cadence: [rv.cadence, rv.cadence] }, this.cfg, (runway) => this.rivalRunUp(rv, runway));
  }

  // ---------------------------------------------------------------- the round's replay (fieldReplay.js)

  replaySpec = { from: 2, miss: 'FOUL' };

  /** Acting out a rival's jump (understudy.js): takes off and stretches when they did. */
  act(how) {
    const r = this.runner;
    if (this.state === 'run' && r.x + r.v * CONFIG.loop.fixedStep >= how.x) {
      r.x = how.x;
      this.takeoff(this.now);
    } else if (this.state === 'air' && how.stretchDelay != null && this.jump.stretchT == null && this.now + CONFIG.loop.fixedStep > this.jump.apexT + how.stretchDelay) {
      this.stretch(this.jump.apexT + how.stretchDelay + 1e-7);
    }
  }

  replayStart(rp) {
    this.sand = new SandSpray();
    this.track.marks = [];
    this.track.specks = this.sand.specks;
    this.track.footmarks = [];
    this.camera.snapTo(-4);
  }

  /** They're down: the pit's dug where their mark is. */
  replayLand(rp, e) {
    if (e.mark == null) return;
    const x = e.mark * this.cfg.metre;
    const H = tallOf(e.colors);
    const later = e.play.at(Math.min(e.play.duration, e.t0 + e.shownAt + FLOP_HIT + 0.1));
    e.flop = later.pose.lean > 1; // face down
    e.dug = { x, x1: x + 0.25, face: null };
    this.track.marks.push(e.dug);
    if (!this.inPit(x)) return;
    const n = this.cfg.landing.splash;
    this.sand.burst(x + 0.1, n * 0.5, { up: 5, along: e.flop ? 3 : 5 });
    this.sand.haze(x + 0.2, 6, { along: 5, size: 0.5 });
    audio.cue('sand', 0.6);
    e.H = H;
  }

  replayStep(rp, dt) {
    for (const e of rp.list) {
      if (!e.dug) continue;
      const t = rp.t - e.shownAt;
      const x = e.play.at(Math.min(e.play.duration, e.t0 + rp.t)).x;
      e.dug.x1 = Math.max(e.dug.x1, x + (e.flop ? 0.15 : 0.3));
      if (e.flop && t >= FLOP_HIT) e.dug.face = [x + 0.1 * e.H, x + 0.85 * e.H];
    }
    this.sand.update(dt);
    // From the line to where the best comes down.
    const last = rp.list[rp.list.length - 1];
    const u = clamp(rp.t / last.shownAt, 0, 1);
    this.camera.snapTo(-4 + (Math.max(4, (last.mark ?? 6) * this.cfg.metre - 1) + 4) * u * u * (3 - 2 * u));
  }

  renderReplay(ctx, view) {
    const tr = this.track;
    tr.lines = this.lines.at(this.now);
    tr.draw(ctx, view, this.camera);
    const pxPerM = this.camera.ppm * tr.figureScale(1);
    const at = tr.lanePoint(this.camera, view);
    const sand = tr.venue.sand.sand;
    this.sand.draw(ctx, at, pxPerM, sand, false);
    const figs = this.replay.figures();
    for (const f of figs) this.drawGhostFigure(ctx, view, pxPerM, f);
    this.sand.draw(ctx, at, pxPerM, sand, true);
    this.replay.drawTags(ctx, figs, (f) => {
      const p = tr.toScreen(this.camera, view, f.frame.x, 1);
      return { x: p.x, y: p.y + 4 + f.dy - (f.frame.e + tallOf(f.colors) * 1.05) * pxPerM };
    });
    this.replay.drawHUD(ctx, view);
  }

  /** A ghost, another live player, or someone in the replay, from their recorded frame. */
  drawGhostFigure(ctx, view, pxPerM, fig) {
    const g = fig.frame;
    const p = this.track.toScreen(this.camera, view, g.x, 1);
    const groundY = p.y + 4 + (fig.dy ?? 0);
    this.ghost.drawFigure(ctx, fig, p.x, groundY - g.e * pxPerM, tallOf(fig.colors) * pxPerM, groundY);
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
    if (this.state === 'replay') return this.renderReplay(ctx, view);
    this.track.lines = this.lines.at(this.now);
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
    this.drawReferee(ctx, view, pxPerM);
    const at = tr.lanePoint(this.camera, view);
    const sand = tr.venue.sand.sand;
    this.sand.draw(ctx, at, pxPerM, sand, false); // the far half of the spray, behind you
    for (const fig of this.ghost.figures(this.now)) this.drawGhostFigure(ctx, view, pxPerM, fig);
    const sunk = this.sunk();
    const down = this.jump?.landT != null && this.jump.landT <= this.now;
    const shadow = down ? poseShadow(pose, (this.now - this.jump.landT) / 0.1) : null; // down: under all of you, wherever you've rolled to
    drawFigure(ctx, ground.x, y + sunk * SINK * H, H, shadow ? { ...pose, shadow } : pose, this.player.colors, groundY);
    if (sunk > 0) {
      // The sand's near lip over what's in it: your seat, or all of you face down.
      const flat = this.jump.flopped ? clamp((0.7 - (this.now - this.jump.landT)) / 0.12, 0, 1) : 0;
      if (flat > 0) drawLip(ctx, at, x + (shadow.x * H) / pxPerM, (1.7 * shadow.w * H) / pxPerM, pxPerM, sand, flat);
      else if (!this.jump.path.collapse) drawLip(ctx, at, x + (pose.hipX * H) / pxPerM, (0.34 * H) / pxPerM, pxPerM, sand, (sunk - 0.3) / 0.7);
    }
    this.sand.draw(ctx, at, pxPerM, sand, true); // and the near half in front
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
    if (this.kids) {
      if (this.state === 'run' && !ru.striding && this.tapT == null) drawKidButton(ctx, this.game.view, 'JUMP', -this.runner.x / this.runner.v);
      return ru.drawRings(ctx, now);
    }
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
    // Your mark as you land: the banner waits for the replay.
    if (this.mark && (this.state === 'landed' || this.state === 'overrun')) text(ctx, this.markLabel(), view.w / 2, 40 + s.t, { size: 30, color: this.mark.foul ? '#ff4b3e' : '#fff', shadow: true });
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
    if (this.kids) detail = this.tapT != null ? 'Great jump!' : 'Press JUMP to go further!';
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
