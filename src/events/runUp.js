import { CONFIG } from '../config.js';
import { Runner } from '../athletes/runner.js';
import { StrideTargets } from './strideTargets.js';
import { ORANGE, blinkLit, drawPad, drawX } from '../render/pads.js';
import { drawDrop, drawHitRing } from '../render/targetPads.js';

/**
 * YOUR RUN-UP in a field event (long jump, javelin, pole vault): the 100m's
 * green targets on the two pads, and the same Runner. The pure half, and the
 * rivals' run-ups, are runUpRules.js.
 *
 * Each round: begin() puts a new Runner at the back of the runway with the
 * first target up; stride() takes your taps (a hit is a stride, the wrong
 * side a stumble, as in the 100m); approach() starts the glide `glide` m
 * before the event's zone (the targets go, taps do nothing, your speed holds)
 * and stops the targets when you reach the zone, where you carry your speed in and the event takes
 * over (the takeoff, the throw, the plant: its orange pads are its own).
 *
 * `stats` ({ hits, misses }) counts your taps over the whole competition.
 */
export class RunUp {
  /** `kids`: kids mode (CONFIG.kids): bigger targets, further apart in time, and a wrong side costs less. */
  constructor(stats, kids = false, kidsRun = {}) {
    this.stats = stats;
    this.kids = kids;
    this.kidsRun = kidsRun; // the event's own changes to CONFIG.kids.runUp
    const r = kids ? CONFIG.kids.radius : CONFIG.sprint100.pads.radius;
    this.pads = { L: { home: { x: 0, y: 0 }, r }, R: { home: { x: 0, y: 0 }, r } };
    this.rings = [];
  }

  /** The pads where the 100m has them. */
  layout(view) {
    const cfg = CONFIG.sprint100.pads;
    const y = view.h * cfg.homeY;
    this.pads.L.home = { x: view.safe.l + cfg.edgeInset + this.pads.L.r, y };
    this.pads.R.home = { x: view.w - view.safe.r - cfg.edgeInset - this.pads.R.r, y };
  }

  /** A new run-up from `startX` at time t; `rng`: the targets' random numbers (live: the same for everyone). Returns the Runner. */
  begin(startX, t, rng) {
    const K = CONFIG.kids;
    this.runner = new Runner(this.kids ? { ...CONFIG.runner, ...K.mash, ...K.runUp, ...this.kidsRun } : undefined, undefined, startX);
    this.judge = new StrideTargets(this.runner, this.kids ? { ...CONFIG.sprint100.targets, ...K.targets } : CONFIG.sprint100.targets, rng);
    this.runner.go(t); // the first tap's interval is your reaction to the first target
    this.judge.start(t);
    this.spawnT = -Infinity; // the first target just appears; later ones drop in
    this.rings = [];
    this.missSide = null;
    this.missT = -Infinity;
    this.glideT = null; // when the targets went for the glide before the zone (null: no glide yet)
    this.zoneT = null; // when the targets stopped for the event's zone
    this.armT = null; // presses from this time on are presses on the orange pads (see enterZone)
    return this.runner;
  }

  /** Still on the targets (not in the zone yet). */
  get striding() {
    return this.zoneT == null;
  }

  /** Gliding: past the targets, not in the zone yet. */
  get gliding() {
    return this.glideT != null && this.zoneT == null;
  }

  /** A tap on side 'L' or 'R' at t: StrideTargets' answer ('hit', 'miss', ...). Nothing while gliding. */
  stride(side, t) {
    if ((side !== 'L' && side !== 'R') || this.glideT != null) return null;
    const result = this.judge.press(side, t);
    if (result === 'hit') {
      this.stats.hits++;
      this.rings.push({ side, t0: t });
      this.spawnT = t;
      if (this.judge.target === this.missSide) this.missT = -Infinity;
    } else if (result === 'miss') {
      this.stats.misses++;
      this.missSide = side;
      this.missT = t;
      navigator.vibrate?.(40);
    }
    return result;
  }

  /**
   * You're `toLine` m before the event's line at t: `cfg.glide` m before its
   * zone (`cfg.zoneDistance`) the glide starts, then the zone (enterZone).
   */
  approach(toLine, cfg, t, armT = t) {
    if (!this.striding) return;
    if (toLine <= cfg.zoneDistance) this.enterZone(t, armT);
    else if (this.glideT == null && toLine <= cfg.zoneDistance + (cfg.glide ?? 0)) {
      this.glideT = t;
      this.judge.target = null;
      this.runner.hold();
    }
  }

  /**
   * The event's zone, at t: the targets stop and you carry your speed in.
   * `armT`: the end of the step that found it (the default t). Presses up to
   * then were taken as strides, so the orange pads' "pressed since they lit"
   * (Thumbs.both) starts there.
   */
  enterZone(t, armT = t) {
    this.zoneT = t;
    this.armT = armT;
    this.judge.target = null;
    this.runner.carry();
  }

  /**
   * Past the zone's first `settle` s at t. Until then your thumbs may still be
   * finishing your last strides, and fast ones overlap: both down isn't yet a
   * takeoff, a plant or a throw (no good one comes that early). Still both down
   * after it, and it counts.
   */
  settled(t, settle = 0) {
    return this.zoneT != null && t >= this.zoneT + settle - 1e-9;
  }

  /** The hit rings fade (`end`: the end of this frame). */
  update(end) {
    if (this.striding && !this.gliding && this.judge.drop(end)) {
      this.spawnT = end;
      if (this.judge.target === this.missSide) this.missT = -Infinity;
    }
    this.rings = this.rings.filter((ring) => end - ring.t0 < CONFIG.sprint100.pads.hitRing.duration);
  }

  /** True on the zone's orange blink (`blink`: the event's { period, on }). */
  blinkOn(now, blink) {
    return this.zoneT != null && blinkLit(now - this.zoneT, blink);
  }

  /** The target to hit (and an X on a miss), while `running` and still on the targets. */
  drawTargets(ctx, now, running) {
    const cfg = CONFIG.sprint100.pads;
    if (running && this.striding && !this.gliding && this.judge.held) for (const p of [this.pads.L, this.pads.R]) drawX(ctx, p.home.x, p.home.y); // kids mode: mashing, so stop a moment
    if (!running || !this.striding || !this.judge.target) return;
    drawDrop(ctx, this.pads[this.judge.target], now - this.spawnT, cfg);
    if (now - this.missT < cfg.missX) drawX(ctx, this.pads[this.missSide].home.x, this.pads[this.missSide].home.y);
  }

  /** Both pads orange (`scale`: of their size). */
  drawOrange(ctx, scale = 1) {
    for (const p of [this.pads.L, this.pads.R]) drawPad(ctx, ORANGE, p.home.x, p.home.y, p.r * scale);
  }

  /** The rings left by your hits. */
  drawRings(ctx, now) {
    for (const ring of this.rings) drawHitRing(ctx, this.pads[ring.side], now - ring.t0, CONFIG.sprint100.pads);
  }
}
