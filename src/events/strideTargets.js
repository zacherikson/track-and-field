/**
 * Random stride targets: the heart of the 100m's skill.
 *
 * Each target appears on a random side, with one rule: never more than
 * `maxSameSide` (2) in a row on the same side. Two lefts in a row means the next
 * one MUST be right, so a sharp player pre-empts it. Reading the pattern beats
 * mashing.
 *
 * Pure logic (no DOM), shared by the game and tools/simulate.mjs.
 */

const other = (side) => (side === 'L' ? 'R' : 'L');

export class TargetSequence {
  constructor({ maxSameSide = 2, switchChance = 0.5 } = {}, rng = Math.random) {
    this.maxSameSide = maxSameSide;
    this.switchChance = switchChance;
    this.rng = rng;
    this.reset();
  }

  reset() {
    this.last = null;
    this.run = 0; // how many targets in a row on `last`
  }

  /** True if the next target's side is already determined by the rule. */
  get forced() {
    return this.last !== null && this.run >= this.maxSameSide;
  }

  next() {
    let side;
    if (this.last === null) side = this.rng() < 0.5 ? 'L' : 'R';
    else if (this.forced) side = other(this.last);
    else side = this.rng() < this.switchChance ? other(this.last) : this.last;
    this.run = side === this.last ? this.run + 1 : 1;
    this.last = side;
    return side;
  }
}

/**
 * Judges presses against the current target and drives the Runner.
 *
 *   press on the lit side          -> 'hit'   (a stride; next target appears)
 *   press on the other side        -> 'miss'  (stumble: lose speed, most of it for about four strides)
 *   press during a miss lockout    -> 'locked'
 *   kids mode, mashing             -> 'mash'  (the target stays, grey, until you pause)
 *   no target / runner not running -> 'no target' / 'not running' (ignored)
 */
export class StrideTargets {
  constructor(runner, cfg, rng = Math.random) {
    this.runner = runner;
    this.cfg = cfg;
    this.seq = new TargetSequence(cfg, rng);
    this.target = null;
    this.dueT = null;
    this.slipped = false; // kids mode: this target has had its wrong tap
    this.lockedUntil = -Infinity;
    this.hits = 0;
    this.misses = 0;
  }

  /** The gun: first target appears. */
  start(t) {
    this.seq.reset();
    this.target = this.seq.next();
    this.targetT = t;
    this.dueT = null; // kids mode: when the next target drops in
    this.slipped = false;
    this.lockedUntil = -Infinity;
  }

  /** Kids mode (`cfg.gap`: s between a hit and the next target): true as the next target drops in. */
  drop(t) {
    if (this.dueT == null || t < this.dueT) return false;
    this.target = this.seq.next();
    this.targetT = t;
    this.dueT = null;
    this.slipped = false;
    return true;
  }

  press(side, t) {
    if (!this.cfg.gap) return this.judge(side, t);
    // Kids mode: every press can count as mashing, a target there or not (0 s: it costs nothing else).
    const r = this.runner;
    if (this.target == null || r.mashing) {
      r.stumble(0, t);
      if (this.target == null) return 'no target';
      if (r.mashing) return r.taps ? 'mash' : this.hit(t); // (mashing from the start still gets you off the line)
    }
    return this.judge(side, t);
  }

  judge(side, t) {
    if (this.target == null) return 'no target';
    if (t < this.lockedUntil) return 'locked';
    if (side !== this.target) {
      this.misses++;
      this.lockedUntil = t + this.cfg.missLockout;
      this.runner.stumble(this.slipped ? 0 : this.cfg.missGap, t);
      if (this.cfg.gap) this.slipped = true; // one miss, one penalty
      return 'miss';
    }
    return this.hit(t);
  }

  hit(t) {
    if (this.runner.stride(t) !== 'ok') return 'not running';
    this.hits++;
    if (this.cfg.gap) {
      this.target = null;
      this.dueT = t + this.cfg.gap;
      return 'hit';
    }
    this.target = this.seq.next();
    this.targetT = t;
    return 'hit';
  }
}
