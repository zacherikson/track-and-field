import { CONFIG } from '../config.js';
import { aiLevel } from '../survival/survival.js';
import { Camera } from '../core/camera.js';
import { clamp, rand, shuffle } from '../core/math.js';
import { text, roundRect } from '../core/ui.js';
import { player as chosenPlayer, rivals as rivalRoster, heightOf, REFEREE } from '../athletes/roster.js';
import { drawFigure, lerpPose, handPos, javelinPose, JAVELIN_POSES, POSES } from '../athletes/stickFigure.js';
import { RunUp } from './runUp.js';
import { Thumbs } from '../core/thumbs.js';
import { runUpSpeed, runUpPose } from './runUpRules.js';
import { liveRandom } from '../core/random.js';
import { sparkAt, tipTime, flightPath, rivalThrow } from './javelinRules.js';
import { JavelinRenderer, drawJavelin } from '../render/javelinField.js';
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
const DEG = Math.PI / 180;
const FIG_H = CONFIG.figure.height;
// Ghost frames keep the javelin (registry traceProps = 3): its middle (x, y in
// m from where the figure stands) and its angle.

/**
 * Javelin, the original's (rules and physics in javelinRules.js):
 * - Three throws; your best counts against five rivals' best.
 * - Run-up: the 100m's green targets, javelin over the shoulder.
 * - `zoneDistance` before the foul line the pads turn orange and blink:
 *   strides stop and you carry your speed.
 * - Press and HOLD both: the javelin is drawn back while you bound on, and a
 *   spark runs up it, tail to tip, and back. LET GO as it reaches the tip: you
 *   run on for half a second (`throw.runOn`), plant, and throw yourself after it.
 * - Too early and you waste the gap to the line; if the run on takes you over
 *   it, or you never let go: FOUL.
 * - The camera follows the javelin up over the stands and back down until it
 *   sticks in the grass; a line marks the spot with the distance. The ▶▶
 *   button skips straight to the landing. Tap to go on.
 *
 * States: 'ready' → 'run' (zoneT, holdT inside it) → 'throw' → 'flight' →
 * 'landed' → ['replay' (fieldReplay.js)] → 'mark'; or 'run' → 'overrun' (FOUL) → the same.
 */
const FINAL_MARK = 2.5; // s your last throw's mark stays up before it's back to you and the late hits

export class Javelin {
  constructor(ev) {
    this.ev = ev;
    this.cfg = CONFIG.javelin;
    this.level = getDifficulty();
    this.lv = { ...aiLevel(CONFIG.ai, this.level), ...aiLevel(this.cfg.ai, this.level) }; // survival: blended to the rival's skill
    this.wantsReleases = true; // press-and-hold controls
    this.thumbs = new Thumbs(); // which thumbs are down, strides included
    this.kids = kidsMode(); // one THROW button, and no fouls (CONFIG.kids)
  }

  enter() {
    this.track = new JavelinRenderer(this.cfg, venueFor(this.live));
    this.lines = new MarkLines(worldRecord(this.ev));
    this.camera = new Camera();
    const me = chosenPlayer(this.ev.id);
    this.player = { name: this.live ? this.live.name : me.name, colors: me.colors, isPlayer: true, jumps: [] }; // live: your username, as the others see you
    this.rivals = shuffle(rivalRoster(this.ev.id, this.level))
      .slice(0, 5)
      .map((r) => ({ name: r.name, colors: r.colors, isPlayer: false, jumps: [], cadence: rand(...this.lv.cadence) }));
    this.exitBtn = { x: 0, y: 0, w: 44, h: 40 };
    this.ffBtn = { x: 0, y: 0, r: 34 };
    this.stats = { hits: 0, misses: 0, topSpeed: 0 };
    this.runUp = new RunUp(this.stats, this.kids, CONFIG.kids.javelin.runUp); // the 100m's targets and running (runUp.js)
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
    this.game.input.wantReleases = false;
  }

  /** The results screen is done with the throw underneath it. */
  leave() {
    this.handedOver = false;
    this.exit();
  }

  onResize(view) {
    this.runUp.layout(view);
    this.exitBtn.x = 10 + view.safe.l;
    this.exitBtn.y = 8 + view.safe.t;
    this.ffBtn.x = view.w - view.safe.r - 60;
    this.ffBtn.y = view.h - 60;
  }

  get now() {
    return this.game.time;
  }

  startRound() {
    this.round++;
    const t = this.now;
    this.runner = this.runUp.begin(-this.cfg.runway, t, liveRandom(this.live, this.live?.stage(this.ev.id, this.round), 'targets')); // live: this round's run-up targets are the same for everyone
    this.thumbs.reset();
    this.holdT = null; // both thumbs down: drawing the javelin back
    this.liftT = null; // a lift too soon after the hold started: a throw then, unless you grip again (see lift)
    this.shot = null; // after letting go: { t0, x0, v, held, deg, path, foul, runT, outT, T }
    this.flightT = null; // when the flight shot started
    this.landT = null;
    this.mark = null; // { mark } or { foul: true }
    this.lines.hold(fieldBest([this.player, ...this.rivals], (a) => this.best(a))); // the best so far, everyone's
    this.sparks = [];
    this.lastPose = null;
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
    if (this.after) return fieldLateStep(this, dt, t); // after your last throw
    if (this.state === 'overrun' || this.state === 'landed') this.replay.prepare();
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
      if (this.state === 'flight' && (e.code === 'Enter' || (e.type === 'down' && Math.hypot(e.x - this.ffBtn.x, e.y - this.ffBtn.y) < this.ffBtn.r + 10))) {
        this.land(end); // skip to where it landed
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
    this.holdGates(end);
    this.simulate(dt, t);
    this.runUp.update(end);
  }

  press(side, e) {
    const t = e.t;
    if ((this.state === 'ready' || this.state === 'run') && this.runUp.striding) {
      this.stride(side, t);
      return;
    }
    if (this.kids) return this.kidPress(t);
    if (this.state !== 'run' || this.holdT != null) return;
    // Both down, however far apart (one pressed since the pads lit; the other
    // may still be down from the last stride): you're holding.
    if (this.thumbs.both(this.runUp.armT) != null) this.holdT = t;
  }

  /**
   * A thumb comes up while holding: the throw. Unless it's within `regrip` s of
   * the hold starting: then it's often the thumb from your last stride coming
   * up to grip again (the hold started on the other thumb's press), so the
   * throw waits, and doesn't happen if both are down again inside the window.
   */
  lift(side, e) {
    if (this.kids || this.state !== 'run' || this.holdT == null || this.thumbs.bothDown) return;
    if (e.t - this.holdT < this.cfg.regrip) this.liftT ??= e.t;
    else this.letGo(e.t);
  }

  /** A hold, checked every step at `end`: both thumbs down in the zone and not yet holding (the event loop takes presses as they come). */
  holdGates(end) {
    if (this.kids) return this.kidGates();
    if (this.state === 'run' && this.liftT != null) {
      if (this.thumbs.bothDown) this.liftT = null; // gripped again: still holding
      else if (end >= this.holdT + this.cfg.regrip) return this.letGo(this.liftT); // it was a throw, when the thumb came up
    }
    if (this.state !== 'run' || this.runUp.striding || this.holdT != null) return;
    const t2 = this.thumbs.both(this.runUp.armT);
    if (t2 != null) this.holdT = Math.max(t2, this.now);
  }

  /** Kids mode: THROW is up (from `from` m before the line). */
  get kidReady() {
    return this.state === 'run' && !this.runUp.striding && this.runner.x >= -CONFIG.kids.javelin.from;
  }

  /** Kids mode, THROW: it's thrown now, drawn back just right. A little late (it's going by itself), and that still counts. */
  kidPress(t) {
    const s = this.shot;
    if (this.kidReady) {
      this.holdT = t - tipTime(this.cfg);
      this.letGo(t);
    } else if (this.state === 'throw' && s.auto && t < s.outT) {
      s.auto = false;
      s.held = tipTime(this.cfg);
      s.path = flightPath({ releaseX: s.x0, v: s.v, held: s.held }, this.cfg);
      Object.assign(s, { deg: s.path.deg, T: s.path.time, foul: s.path.mark == null });
    }
  }

  /** Kids mode: the arm goes back by itself, and at the line it's thrown whatever happens. */
  kidGates() {
    if (this.state !== 'run' || this.runUp.striding) return;
    const r = this.runner;
    this.holdT ??= this.now;
    if (r.x + r.v * (this.cfg.throw.runOn + 2 * CONFIG.loop.fixedStep) < -0.1) return;
    this.holdT = this.now - tipTime(this.cfg) * CONFIG.kids.javelin.none;
    this.letGo(this.now);
    this.shot.auto = true;
  }

  stride(side, t) {
    if (this.runUp.stride(side, t) === 'hit' && this.state === 'ready') this.setState('run');
  }

  /** Let go: you run on for `throw.runOn` s, and the javelin leaves your hand from there. */
  letGo(t) {
    // In the zone's first moment it's only your last strides' thumbs passing: not a throw, and not a hold.
    if (!this.runUp.settled(t, this.cfg.settle)) {
      this.holdT = null;
      this.liftT = null;
      return;
    }
    const r = this.runner;
    const cfg = this.cfg;
    const held = t - this.holdT;
    const x0 = r.x + r.v * (t - this.now + cfg.throw.runOn); // where you'll stop, however late in this step (or before it) you let go
    const path = flightPath({ releaseX: x0, v: r.v, held }, cfg);
    this.shot = { t0: t, x0, v: r.v, held, deg: path.deg, path, foul: path.mark == null, runT: t + cfg.throw.runOn, outT: t + cfg.throw.time, T: path.time };
    this.stats.topSpeed = Math.max(this.stats.topSpeed, r.v);
    for (let i = 0; i < 18; i++) this.spark(t, 1);
    this.buzz(25);
    this.setState('throw');
  }

  // ---------------------------------------------------------------- simulation

  simulate(dt, t) {
    const cfg = this.cfg;
    const r = this.runner;
    const end = t + dt;
    if (this.state === 'ready' || this.state === 'run' || this.state === 'overrun' || this.state === 'throw') {
      r.update(dt, t);
    }
    if (this.state === 'throw' && !r.finished && end >= this.shot.runT) {
      // Planted: the throw is a block, not a run on past the line.
      r.x = this.shot.x0;
      r.v = 0;
      r.finished = true;
    }
    if (this.state === 'run') {
      // The glide (no strides, your speed holds), then the throw zone: the pads turn orange and blink.
      this.runUp.approach(-r.x, cfg, t, end);
      if (this.holdT != null) this.spark(t, 0.4);
      if (r.x > cfg.overrun) {
        // Ran through the line still holding (or never pressed): foul.
        this.mark = { foul: true };
        this.stats.topSpeed = Math.max(this.stats.topSpeed, r.v);
        r.finished = true;
        this.setState('overrun');
      }
    } else if (this.state === 'overrun') {
      if (end - this.stateT > 1.4) this.showMark();
    } else if (this.state === 'throw') {
      if (end - this.shot.outT > 0.7) {
        this.flightT = end;
        this.setState('flight');
      }
    } else if (this.state === 'flight') {
      if (this.flightAge(end) >= this.shot.T) this.land(end);
    } else if (this.state === 'landed') {
      if (end - this.stateT > cfg.landHold) this.showMark();
    } else if (this.state === 'mark' && this.flightT != null && this.round >= cfg.rounds && end - this.stateT > FINAL_MARK) {
      return this.backToThrower();
    }
    for (const p of this.sparks) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.sparks = this.sparks.filter((p) => p.life > 0);
    this.camera.follow(r.x, r.v, dt);
  }

  /** Sparkles trailing off the spark on the javelin (screen-space offsets, px). */
  spark(t, k) {
    const n = 1 + Math.round(2 * k);
    for (let i = 0; i < n; i++) {
      this.sparks.push({ x: rand(-6, 10), y: rand(-5, 5), vx: rand(-170, -40) * (0.4 + k), vy: rand(-25, 25) * (0.4 + k), life: rand(0.3, 0.7), r: rand(1.2, 3.4) * (0.7 + 0.8 * k) });
    }
  }

  /** Seconds of javelin flight at time t (the flight shot plays at `view.speed`). */
  flightAge(t) {
    const s = this.shot;
    const early = this.flightT - s.outT;
    return early + (t - this.flightT) * this.cfg.view.speed;
  }

  /** The javelin's tip (m; x from the line, y height) and angle `ta` s after it left the hand. */
  javelinAt(ta) {
    return this.shot.path.at(ta);
  }

  land(t) {
    const s = this.shot;
    this.mark = s.foul ? { foul: true } : { mark: s.path.mark };
    if (!s.foul) this.lines.result(s.path.mark, t + 0.7); // once your own line's drawn
    this.landT = t;
    this.landAng = this.javelinAt(s.T).ang; // stuck at the angle it came down at
    this.buzz(30);
    this.setState('landed');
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
    // A last throw run through the line: the late hits start right here (brawl/fieldLateHits.js).
    if (this.round >= this.cfg.rounds && this.flightT == null) startFieldLateHits(this, this.runner.x, this.poseFor());
  }

  /** After your last throw's mark: back to you at the line, and the late hits (the results come up over them). */
  backToThrower() {
    this.flightT = null;
    startFieldLateHits(this, this.runner.x, this.poseFor());
    if (!this.liveField) this.finish();
  }

  rivalTry(rv) {
    return rivalThrow({ ...this.lv, cadence: [rv.cadence, rv.cadence] }, this.cfg, () => this.rivalRunUp(rv));
  }

  // ---------------------------------------------------------------- the round's replay (fieldReplay.js)

  replaySpec = { from: 8, miss: 'FOUL' };

  /** Acting out a rival's throw (understudy.js): draws back and lets go when they did. */
  act(how) {
    const r = this.runner;
    if (this.state !== 'run' || this.runUp.striding) return;
    const go = how.x - how.v * this.cfg.throw.runOn; // where they let go: they run on from there
    if (r.x + r.v * CONFIG.loop.fixedStep >= go) {
      r.x = go;
      this.holdT = this.now - how.held;
      this.letGo(this.now);
    } else if (this.holdT == null && r.x >= go - how.v * how.held) this.holdT = this.now;
  }

  /** Two shots, as in a throw: everyone at the line, then the field, where the javelins come down one by one. */
  replayPlan(rp) {
    const thrown = rp.list.filter((e) => e.mark != null);
    rp.fieldAt = thrown.length ? Math.max(...rp.list.map((e) => e.play.duration - e.t0)) + 0.1 : Infinity;
    thrown.forEach((e, i) => {
      e.shownAt = rp.fieldAt + 0.7 + 0.42 * i;
      e.row = i;
    });
    if (!thrown.length) return;
    // The whole spread of marks in the shot.
    const [a, b] = [thrown[0].mark, thrown[thrown.length - 1].mark];
    const ppm = clamp((this.game.view.w * 0.45) / Math.max(1, b - a) / 0.6, 14, this.cfg.view.ppm);
    rp.shot = { ppm, x: (a + b) / 2 + (this.game.view.w * 0.02) / (ppm * 0.6) };
  }

  replayStart() {
    this.camera.snapTo(-9);
  }

  replayLand() {}

  replayStep(rp) {
    const u = clamp(rp.t / Math.min(rp.fieldAt, rp.length), 0, 1);
    this.camera.snapTo(-9 + 6 * u * u * (3 - 2 * u));
  }

  renderReplay(ctx, view) {
    const tr = this.track;
    const rp = this.replay;
    if (rp.t >= rp.fieldAt) this.drawReplayField(ctx, view);
    else {
      tr.draw(ctx, view, this.camera);
      const pxPerM = this.camera.ppm * tr.figureScale(1);
      const figs = rp.figures();
      for (const f of figs) this.drawGhostFigure(ctx, view, pxPerM, f);
      rp.drawTags(ctx, figs, (f) => {
        const p = tr.toScreen(this.camera, view, f.frame.x, 1);
        return { x: p.x, y: p.y + 4 + f.dy - tallOf(f.colors) * pxPerM * 1.05 };
      });
    }
    rp.drawHUD(ctx, view);
  }

  /** The field: each javelin comes down in turn, shortest first, with its thrower's name and mark. */
  drawReplayField(ctx, view) {
    const tr = this.track;
    const rp = this.replay;
    const cam = rp.shot;
    tr.lines = this.lines.at(this.now);
    tr.drawFlight(ctx, view, cam, cam.x, 0);
    tr.drawLines(ctx, view, cam, cam.x, 0);
    const top = tr.flightGround(view, 0);
    for (const e of rp.list) {
      if (e.mark == null) continue;
      const age = rp.t - e.shownAt;
      if (age < -0.6) continue;
      const len = 100;
      const landY = top + 40 + e.row * Math.min(30, (view.h - top - 70) / rp.list.length);
      const up = Math.max(0, -age);
      const tipX = view.w * 0.45 + (e.mark - cam.x) * cam.ppm * 0.6 - up * 420;
      const tipY = landY - up * 430 + (age >= 0 ? len * 0.08 : 0);
      const ang = -0.75 + (age >= 0 ? Math.sin(age * 30) * Math.exp(-age * 5) * 0.06 : 0);
      drawJavelin(ctx, tipX - (Math.cos(ang) * len) / 2, tipY + (Math.sin(ang) * len) / 2, len, ang, 4);
      if (age < 0) continue;
      const label = `${e.name}  ${e.mark.toFixed(2)}`;
      const first = e.place === 1;
      const size = first ? 19 : 14;
      ctx.font = `800 ${size}px system-ui, sans-serif`;
      const w = ctx.measureText(label).width + 16;
      roundRect(ctx, tipX + 10, landY - size * 0.8, w, size * 1.6, 6);
      ctx.fillStyle = first ? '#ffb400' : 'rgba(12,22,44,0.85)';
      ctx.fill();
      text(ctx, label, tipX + 10 + w / 2, landY + 1, { size, color: first ? '#1b2433' : '#fff', maxWidth: w - 8 });
    }
  }

  /** A rival's speed arriving at the line (same physics as yours). */
  rivalRunUp(rv) {
    return runUpSpeed({ from: -this.cfg.runway, line: 0, end: -1, zoneDistance: this.cfg.zoneDistance, glide: this.cfg.glide, level: this.lv, cadence: rv.cadence });
  }


  next() {
    if (this.liveField) return this.liveField.next();
    if (this.round < this.cfg.rounds) this.startRound();
    else this.backToThrower();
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
      paceText: `throws ${this.player.jumps.map((j) => (j.foul ? 'X' : j.mark.toFixed(2))).join(' / ')}`,
      run: this.ghost.best(), // your best throw, frame by frame, for the ghost
      live: !!this.live,
    });
  }

  // ---------------------------------------------------------------- late hits

  /** Round the foul line (brawl/venue.js). */
  lateVenue() {
    return new Venue({
      track: this.track,
      camera: this.camera,
      draw: (ctx, view, camera) => {
        this.track.draw(ctx, view, camera);
        if (!this.refereeFights) this.drawReferee(ctx, view, camera.ppm * this.track.figureScale(1)); // offline he's in the late hits instead
      },
      x: [-14, 16],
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

  /** Where the spark is on the javelin (0 = tail, 1 = tip): it stays where it was when you let go. null: no hold yet. */
  sparkS() {
    if (this.holdT == null || this.kids) return null;
    return sparkAt(this.shot ? this.shot.held : this.now - this.holdT, this.cfg);
  }

  poseFor() {
    const now = this.now;
    const r = this.runner;
    const J = JAVELIN_POSES;
    const run = () => runUpPose(r);
    switch (this.state) {
      case 'ready': {
        const s = Math.sin(now * 1.7);
        return { ...POSES.stand, hipY: POSES.stand.hipY + 0.006 * s, lean: POSES.stand.lean + 0.02 * s, arms: J.carryArms };
      }
      case 'run': {
        const p = run();
        if (this.holdT == null) return { ...p, arms: [J.carryArms[0], p.arms[1]] };
        // Drawing the javelin back, bounding on.
        return javelinPose.hold({ ...p, arms: [J.carryArms[0], p.arms[1]] }, r.v * (now - this.holdT));
      }
      case 'overrun':
        return r.v > 2 ? { ...run(), arms: J.withdrawArms } : lerpPose({ ...run(), arms: J.withdrawArms }, POSES.stand, 1 - r.v / 2);
      default: {
        // Let go: two strides on, plant, arm over the top, down on your face after it, and up again.
        const s = this.shot;
        if (!s) return POSES.stand;
        return javelinPose.throw(this.lastRunPose ?? { ...run(), arms: J.withdrawArms }, now - s.t0);
      }
    }
  }

  render(ctx, view) {
    if (this.after) return fieldLateRender(this, ctx, view);
    if (this.state === 'replay') return this.renderReplay(ctx, view);
    // The flight shot carries on to the landing: the javelin sticks in the grass and the mark line appears.
    if (this.state === 'flight' || this.state === 'landed' || (this.state === 'mark' && this.flightT != null)) return this.renderFlight(ctx, view);
    const tr = this.track;
    tr.draw(ctx, view, this.camera);
    const pxPerM = this.camera.ppm * tr.figureScale(1);
    const H = FIG_H * pxPerM * heightOf(this.player.colors);
    const ground = tr.toScreen(this.camera, view, this.runner.x, 1);
    const groundY = ground.y + 4;
    const pose = this.poseFor();
    if (this.state === 'run') this.lastRunPose = pose;
    this.drawReferee(ctx, view, pxPerM);
    this.drawGhost(ctx, view, pxPerM);
    // The javelin behind the near arm: in the hand until it leaves, then flying.
    const s = this.shot;
    const hand = handPos(ground.x, groundY, H, pose, 0);
    const len = this.cfg.javelinLength * pxPerM;
    let jav; // the javelin's middle and angle, for the ghost recording
    if (!s || this.now < s.outT) {
      const ang = this.javelinHandAngle(pose);
      // Gripped a little behind its middle: more of it ahead of the hand.
      const c = { x: hand.x + Math.cos(ang) * len * 0.1, y: hand.y - Math.sin(ang) * len * 0.1 };
      drawFigure(ctx, ground.x, groundY, H, pose, this.player.colors);
      drawJavelin(ctx, c.x, c.y, len, ang, Math.max(3, 0.03 * H));
      const u = this.sparkS();
      if (u != null) {
        const at = { x: c.x + Math.cos(ang) * len * (u - 0.5), y: c.y - Math.sin(ang) * len * (u - 0.5) };
        this.drawSparks(ctx, at);
        this.drawSpark(ctx, at, H);
      }
      jav = { ...c, ang };
    } else {
      const j = this.javelinAt(this.now - s.outT);
      const p = tr.toScreen(this.camera, view, j.x, 1);
      const c = { x: p.x - (Math.cos(j.ang) * len) / 2, y: p.y + 4 - j.y * pxPerM + (Math.sin(j.ang) * len) / 2 };
      drawFigure(ctx, ground.x, groundY, H, pose, this.player.colors);
      drawJavelin(ctx, c.x, c.y, len, j.ang, Math.max(3, 0.03 * H));
      jav = { ...c, ang: j.ang };
    }
    if (this.state !== 'mark') this.ghost.sample(this.now, this.runner.x, 0, pose, [(jav.x - ground.x) / pxPerM, (jav.y - groundY) / pxPerM, jav.ang]);
    this.drawControls(ctx, view);
    this.drawHUD(ctx, view);
    if (this.state === 'mark') this.drawMark(ctx, view);
    this.liveField?.draw(ctx, view);
  }

  /** The ghost thrower (or the other live players) and the javelin, see-through, from recorded frames. */
  drawGhost(ctx, view, pxPerM) {
    for (const fig of this.ghost.figures(this.now)) this.drawGhostFigure(ctx, view, pxPerM, fig);
  }

  drawGhostFigure(ctx, view, pxPerM, fig) {
    const g = fig.frame;
    const ground = this.track.toScreen(this.camera, view, g.x, 1);
    const groundY = ground.y + 4 + (fig.dy ?? 0);
    const H = FIG_H * heightOf(fig.colors) * pxPerM;
    const [dx, dy, ang] = g.pa.map((v, i) => v + (g.pb[i] - v) * g.k);
    if (!fig.gone) {
      ctx.save();
      ctx.globalAlpha = fig.solid ? fig.alpha : 0.45;
      drawJavelin(ctx, ground.x + dx * pxPerM, groundY + dy * pxPerM, this.cfg.javelinLength * pxPerM, ang, Math.max(3, 0.03 * H));
      ctx.restore();
    }
    this.ghost.drawFigure(ctx, fig, ground.x, groundY - g.e * pxPerM, H, groundY);
  }

  /** The javelin's angle on screen while in the hand (rad): level when carried, 20° drawn back, 40° through the throw. The spark is the aim, not this. */
  javelinHandAngle() {
    if (this.holdT == null) return 0;
    const s = this.shot;
    const back = 20 * clamp(((s ? s.t0 : this.now) - this.holdT) / 0.12, 0, 1);
    return (s ? back + (40 - back) * clamp((this.now - s.t0) / 0.4, 0, 1) : back) * DEG;
  }

  /** The spark on the javelin: a glowing star. It stops where it was as you let go. */
  drawSpark(ctx, at, H) {
    const r = H * (this.shot ? 0.09 : 0.075) * (1 + 0.15 * Math.sin(this.now * 45));
    const g = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, r * 1.6);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, '#fff27a');
    g.addColorStop(1, 'rgba(255,190,40,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(at.x, at.y, r * 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, r * 0.16);
    ctx.beginPath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4 + this.now * 6;
      const k = i % 2 ? 0.8 : 1.4;
      ctx.moveTo(at.x - Math.cos(a) * r * k, at.y - Math.sin(a) * r * k);
      ctx.lineTo(at.x + Math.cos(a) * r * k, at.y + Math.sin(a) * r * k);
    }
    ctx.stroke();
  }

  drawSparks(ctx, at) {
    for (const p of this.sparks) {
      const a = clamp(p.life / 0.3, 0, 1);
      const x = at.x + p.x;
      const y = at.y + p.y;
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.beginPath();
      ctx.arc(x, y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(190,235,255,${a})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - p.r * 2, y);
      ctx.lineTo(x + p.r * 2, y);
      ctx.moveTo(x, y - p.r * 2);
      ctx.lineTo(x, y + p.r * 2);
      ctx.stroke();
    }
  }

  /**
   * The flight shot, followed through to the landing (as in the original): the
   * camera stays on the javelin until its tip goes into the grass, then a line
   * draws across the field where it landed, with the distance.
   */
  renderFlight(ctx, view) {
    const s = this.shot;
    const landed = this.state !== 'flight';
    const j = this.javelinAt(landed ? s.T : this.flightAge(this.now));
    const x = j.x / this.cfg.metre; // in m of throw, as the boards are
    const cam = { x, ppm: this.cfg.view.ppm };
    const tr = this.track;
    const up = j.y / 2; // it climbs over 30 m: drawn at half height, to keep the stands in the shot
    tr.lines = this.lines.at(this.now);
    tr.drawFlight(ctx, view, cam, x, up);
    const len = this.cfg.javelinLength * this.cfg.view.ppm;
    // The javelin's tip is at (tipX, tipY) on screen; it comes down into the field at landY.
    const landY = tr.flightGround(view, 0) + 55;
    const tipX = view.w * 0.45;
    let ang = j.ang;
    let tipY = landY - up * 16;
    const age = landed ? this.now - this.landT : 0;
    if (landed) {
      ang = this.landAng + Math.sin(age * 30) * Math.exp(-age * 5) * 0.06; // quivering in the grass
      tipY = landY + len * 0.08; // tip sunk in
    }
    const cx = tipX - (Math.cos(ang) * len) / 2;
    const cy = tipY + (Math.sin(ang) * len) / 2;
    const lift = Math.max(0, view.h * 0.16 - cy); // keep the whole javelin on screen at the top of the climb
    if (landed) this.drawMarkLine(ctx, view, tipX, landY, age);
    tr.drawLines(ctx, view, cam, x, up);
    if (landed) this.drawMarkLabel(ctx, view, tipX, landY, age);
    drawJavelin(ctx, cx, cy + lift, len, ang, 5);
    if (landed) {
      // A little spray of turf where it went in.
      for (let i = 0; i < 6; i++) {
        const k = clamp(age / 0.4, 0, 1);
        ctx.fillStyle = `rgba(92,64,34,${0.8 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(tipX + (i - 2.5) * 7 * (0.5 + k), landY - 10 * Math.sin(Math.PI * k) * (1 + (i % 3)), 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    if (!landed) this.drawSkipButton(ctx);
    this.drawHUD(ctx, view);
    if (!landed) text(ctx, `${Math.max(0, x).toFixed(1)} m`, view.w / 2, 40 + view.safe.t, { size: 30, color: '#fff', shadow: true });
    if (this.state === 'mark') this.drawMark(ctx, view);
  }

  /**
   * The line across the field where the javelin landed, drawing out from the
   * spot. Straight up the screen: this shot sees
   * the field side on, its stripes and distance boards upright.
   */
  drawMarkLine(ctx, view, x, y, age) {
    const tr = this.track;
    const top = tr.flightGround(view, 0);
    const k = clamp((age - 0.15) / 0.35, 0, 1);
    if (k <= 0) return;
    const foul = this.shot.foul;
    const y0 = y - (y - top) * k;
    const y1 = y + (view.h - y) * k;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = foul ? '#e8281e' : '#ffffff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x, y1);
    ctx.stroke();
    ctx.restore();
  }

  /** The distance beside it (or FOUL), once it's drawn. */
  drawMarkLabel(ctx, view, x, y, age) {
    if (age < 0.5) return;
    const foul = this.shot.foul;
    const label = foul ? 'FOUL' : `${this.mark.mark.toFixed(2)} m`;
    const lx = x;
    const ly = y + (view.h - y) * 0.55;
    ctx.font = '800 26px system-ui, sans-serif';
    const w = ctx.measureText(label).width + 24;
    roundRect(ctx, lx + 14, ly - 20, w, 40, 10);
    ctx.fillStyle = foul ? 'rgba(200,30,30,0.9)' : 'rgba(12,22,44,0.85)';
    ctx.fill();
    text(ctx, label, lx + 14 + w / 2, ly, { size: 26, color: '#fff' });
  }

  /** ▶▶: skip the rest of the flight and go straight to where it landed. */
  drawSkipButton(ctx) {
    const b = this.ffBtn;
    ctx.fillStyle = 'rgba(20,24,40,0.85)';
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    for (const dx of [-12, 2]) {
      ctx.beginPath();
      ctx.moveTo(b.x + dx, b.y - 11);
      ctx.lineTo(b.x + dx + 14, b.y);
      ctx.lineTo(b.x + dx, b.y + 11);
      ctx.closePath();
      ctx.fill();
    }
  }

  /** Where the referee stands, as the late hits measure it (brawl/venue.js): 1.4 m past the line, on the far side. */
  refereeSpot() {
    return { x: 1.4, d: 0.9 * FIELD_DEPTH, facing: 1 };
  }

  /**
   * The official just past the foul line, on the far side (as in the
   * original): white uniform, red cap; raises a white flag for a fair throw,
   * a red one for a foul.
   */
  drawReferee(ctx, view, pxPerM) {
    const tr = this.track;
    const z = tr.zNear + 0.9;
    const p = tr.project(this.camera, view, 1.4, z);
    if (p.x < -60 || p.x > view.w + 60) return;
    const H = FIG_H * pxPerM * Math.pow(tr.scaleAt(z), 0.2) * 0.95;
    const y = p.y + 4;
    const s = this.shot;
    const foul = this.state === 'overrun' ? this.now - this.stateT > 0.4 : s && this.now - s.t0 > 0.6 ? s.foul : null;
    const up = foul != null && foul !== false ? true : s && this.now - s.t0 > 0.6;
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
      ctx.fillStyle = foul ? '#e8281e' : '#ffffff';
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
      const r = this.runner;
      if (this.kidReady) drawKidButton(ctx, this.game.view, 'THROW', -r.x / r.v - this.cfg.throw.runOn);
    } else if (this.state === 'run' && !ru.striding) {
      if (this.holdT != null) {
        // Held: the pads turn into rings, as in the original.
        for (const p of [ru.pads.L, ru.pads.R]) {
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(p.home.x, p.home.y, p.r * 0.95, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (ru.blinkOn(now, this.cfg.blink)) ru.drawOrange(ctx);
    }
    ru.drawRings(ctx, now);
  }

  drawHUD(ctx, view) {
    const s = view.safe;
    const b = this.exitBtn;
    roundRect(ctx, b.x, b.y, b.w, b.h, 10);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
    text(ctx, '✕', b.x + b.w / 2, b.y + b.h / 2 + 1, { size: 20 });
    if (this.state === 'ready' || this.state === 'run' || this.state === 'overrun' || this.state === 'throw') {
      const mx = b.x + b.w + 12;
      const my = b.y + 6;
      const mw = 150;
      const v = this.shot ? this.shot.v : this.runner.v;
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
    }
    if (this.state === 'overrun') text(ctx, 'FOUL', view.w / 2, 40 + s.t, { size: 30, color: '#ff4b3e', shadow: true });
    const best = this.best(this.player);
    text(ctx, `THROW ${this.round}/${this.cfg.rounds}`, view.w - 16 - s.r, 22 + s.t, { size: 20, align: 'right', color: '#fff', shadow: true });
    text(ctx, `Best ${best == null ? '—' : best.toFixed(2) + ' m'}`, view.w - 16 - s.r, 48 + s.t, { size: 15, align: 'right', color: 'rgba(255,255,255,0.85)', shadow: true });
  }

  /** After each throw: your mark (or FOUL) and everyone's best so far. */
  drawMark(ctx, view) {
    const cx = view.w / 2;
    const w = Math.min(560, view.w - 40);
    const x0 = cx - w / 2;
    roundRect(ctx, x0, 70, w, 330, 18);
    ctx.fillStyle = 'rgba(12,22,44,0.88)';
    ctx.fill();
    const m = this.mark;
    text(ctx, `THROW ${this.round} OF ${this.cfg.rounds}`, cx, 98, { size: 16, color: 'rgba(255,255,255,0.7)' });
    if (m.foul) text(ctx, 'FOUL', cx, 150, { size: 60, color: '#ff4b3e', shadow: true });
    else text(ctx, `${m.mark.toFixed(2)} m`, cx, 150, { size: 60, color: '#fff', shadow: true });
    const s = this.shot;
    let detail;
    if (!s) detail = 'ran through the line without letting go';
    else if (s.x0 > 0) detail = `thrown from ${s.x0.toFixed(1)} m past the line: let go sooner, you run on a little`;
    else if (s.foul) detail = 'came down short of the line';
    else {
      const off = s.held - tipTime(this.cfg); // s after the spark reached the tip
      const when = Math.abs(off) < 0.05 ? 'at the tip' : `${Math.abs(off).toFixed(2)} s ${off < 0 ? 'before' : 'after'} the tip`;
      detail = `thrown ${(-s.x0).toFixed(1)} m before the line · spark ${when} · ${(s.v * 3.6).toFixed(0)} km/h`;
    }
    if (this.kids) detail = s && !s.auto ? 'Great throw!' : 'Press THROW to go further!';
    text(ctx, detail, cx, 192, { size: 14, weight: 500, color: 'rgba(255,255,255,0.75)', maxWidth: w - 30 });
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
    text(ctx, this.liveField?.hint() ?? (last ? 'Tap for results' : 'Tap for the next throw'), cx, 372, { size: 18, color: `rgba(255,255,255,${pulse})` });
  }
}
