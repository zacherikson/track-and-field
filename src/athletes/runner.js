import { CONFIG } from '../config.js';

/**
 * Runner physics shared by the running events (100m, relay, the field events'
 * run-ups; the hurdles build on it, hurdler.js). Player and AI both
 * drive a Runner only through `stride(t)` (one correct input = one stride) and
 * `stumble()`, so the physics is identical for everyone (but the mashing rule).
 *
 * It works the way the original's does (our own code, from how it behaves).
 * Your speed comes straight from the gaps between your last few strides, with
 * no inertia: the runner remembers the last `gaps` of them, each counting
 * `maxGap` s at most, and every second under the slowest possible total is
 * worth `gain` m/s over `baseSpeed`.
 * - At the gun they're all full, so the first stride jumps you to about 8 m/s
 *   and the next ten build your speed as the full ones drop out.
 * - The gap you're in keeps growing, so hesitate and you slow smoothly.
 * - A wrong tap puts `missGap` s back into your oldest gaps: you lose speed at
 *   once and get it back as those drop out: most of it in four strides, the rest by the tenth.
 * - Mashing: taps closer together than `mashGap` count up, slower ones count
 *   down. At `mashLimit` every gap is full until you pause.
 *
 * Pure logic: no DOM, so tools/simulate.mjs can run it in Node.
 */
export class Runner {
  /** @param startX where the body starts, in m from the start line (negative = behind it) */
  constructor(params = CONFIG.runner, dip = CONFIG.dip, startX = 0) {
    this.p = params;
    this.dip = dip;
    this.startX = startX;
    this.mashable = true; // false: the mashing rule doesn't apply (computer runners, as in the original)
    this.onEvent = null; // optional (kind, t, value) listener: records the run for a ghost (see online/ghost.js)
    this.reset();
  }

  reset() {
    this.x = this.startX; // meters from the start line
    this.prevX = this.x;
    this.v = 0; // m/s
    this.phase = 0; // stride animation phase (radians)
    this.started = false;
    this.taps = 0;
    this.resetPace();
    this.finished = false; // true after crossing the line: brake, ignore taps
    // Finish-lean state. 'run' -> 'carry' (in the lean zone: strides stop counting,
    // your speed holds) -> 'lean' (the dive for the line).
    this.mode = 'run';
    this.reach = 0; // meters the chest is ahead of where it is running upright
    this.leanFrom = null; // where the chest was when the lean began
    this.spent = false; // the lean's boost used up and lost again: running slower
    this.dipUsed = false;
    this.prevFront = this.front;
  }

  resetPace() {
    this.gaps = new Array(this.p.gaps ?? 0).fill(this.p.maxGap); // s, newest first
    this.clock = 0; // the time the gaps are counted up to
    this.lastPressT = -Infinity; // any press, right or wrong
    this.mashCount = 0;
    this.mashing = false;
  }

  /**
   * Leading edge of the torso. Finish times are taken when this crosses the line,
   * as in real track: the torso counts, not the head, arms, legs or feet.
   */
  get front() {
    return this.x + this.dip.torsoLead + this.reach;
  }

  /** Glide (the field events' run-up, just before their zone): strides do nothing, your speed holds. */
  hold() {
    if (this.mode === 'run' && !this.finished) this.mode = 'hold';
  }

  /** Enter the dip zone: stop reacting to strides, carry your speed. */
  carry() {
    if (this.mode === 'hold') this.mode = 'run'; // off a glide: as from a run
    // Only a runner with real momentum can coast: a slow one keeps running normally.
    if (this.mode === 'run' && !this.dipUsed && !this.finished && this.v >= this.dip.minCarrySpeed) this.mode = 'carry';
  }

  /** Distance from the line at which a lean is best: its whole boost, and none of what follows. */
  idealDipDistance() {
    return this.dip.boostDistance + this.dip.torsoLead; // the boost is measured at the chest
  }

  /** Lean for the line. Returns false if a lean isn't possible now. */
  lean() {
    if (this.dipUsed || this.finished || !this.started) return false;
    this.mode = 'lean';
    this.dipUsed = true;
    this.leanFrom = this.front;
    this.onEvent?.('lean', null);
    return true;
  }

  /** How far into the lean the body is, 0 (upright) .. 1 (full lean). */
  get leanAmount() {
    return this.mode === 'lean' ? Math.min(1, this.reach / this.dip.reach) : 0;
  }

  /** The gun: start the clock for the gaps. */
  go(t) {
    this.started = true;
    this.clock = t;
  }

  // ------------------------------------------------------------------- pace

  /** Time passes: the newest gap grows; once it's full, the oldest one that isn't starts to. */
  grow(s) {
    const g = this.gaps;
    const max = this.p.maxGap;
    for (let i = 0; s > 1e-12 && i < g.length; ) {
      const add = Math.min(s, max - g[0]);
      g[0] += add;
      s -= add;
      if (s > 1e-12) {
        g.unshift(g.pop());
        i++;
      }
    }
  }

  countTo(t) {
    if (t <= this.clock) return;
    this.grow(t - this.clock);
    this.clock = t;
  }

  /** The speed (m/s) your gaps are worth. */
  paceSpeed() {
    const sum = this.gaps.reduce((a, b) => a + b, 0);
    return this.p.baseSpeed + this.p.gain * Math.max(0, this.gaps.length * this.p.maxGap - sum);
  }

  /** Fills the gaps so they're worth speed v (a relay runner taking over at it). */
  setPace(v, t) {
    const n = this.p.gaps;
    const each = Math.max(0, this.p.maxGap - Math.max(0, v - this.p.baseSpeed) / (this.p.gain * n));
    this.gaps = new Array(n).fill(each);
    this.clock = t;
    this.lastPressT = t;
  }

  /** Any press at t, right or wrong, counts toward (or away from) mashing. */
  pressed(t) {
    const p = this.p;
    if (!this.mashable) return;
    if (t - this.lastPressT < p.mashGap) this.mashCount = Math.min(p.mashMax, this.mashCount + 1);
    else this.mashCount = Math.max(p.mashFloor ?? -Infinity, this.mashCount - 1); // (kids mode has a floor: no saving up slow taps to mash with)
    this.mashing = this.mashCount >= p.mashLimit;
    this.lastPressT = t;
  }

  /**
   * Register one stride (a correct input). Returns 'ok' or 'idle' (not running
   * right now). `t` can be a little before the step it lands in (a phone
   * delivers taps late): the gap ends when you tapped.
   */
  stride(t) {
    if (!this.started || this.finished || this.mode !== 'run') return 'idle';
    this.countTo(t);
    this.pressed(t);
    const late = Math.min(this.clock - t, this.gaps[0]);
    this.gaps[0] -= late;
    this.gaps.pop();
    this.gaps.unshift(late);
    this.taps++;
    this.onEvent?.('stride', t);
    return 'ok';
  }

  /** A wrong input at time t: `gap` s goes back into your oldest gaps. */
  stumble(missGap, t = this.clock) {
    if (this.started && this.mode === 'run' && !this.finished) {
      this.countTo(t);
      this.pressed(t);
      this.lengthen(missGap);
    }
    this.onEvent?.('stumble', t, missGap);
  }

  /** Puts `gap` s back into your oldest gaps. */
  lengthen(gap) {
    for (let i = this.gaps.length - 1; i >= 0 && gap > 0; i--) {
      const add = Math.min(gap, this.p.maxGap - this.gaps[i]);
      this.gaps[i] += add;
      gap -= add;
    }
  }

  /** The steady tapping rate (taps/s) your speed is worth. */
  cadence() {
    const sum = this.gaps.reduce((a, b) => a + b, 0);
    return this.taps ? (this.gaps.length - 0.5) / Math.max(0.1, sum) : 0;
  }

  /** The speed for this step, from the gaps. */
  runStep(dt, t) {
    this.countTo(t);
    const p = this.p;
    if (this.mashing) {
      // Paused long enough (longer the harder you mashed) and it's forgiven.
      if (t - this.lastPressT > (this.mashCount - p.mashLimit + 1) * p.mashPause) {
        this.mashCount = 0;
        this.mashing = false;
      } else this.gaps.fill(this.p.maxGap);
    }
    if (this.taps > 0) this.v = this.paceSpeed(); // you stand at the line until your first stride
  }

  // ------------------------------------------------------------------ moving

  update(dt, t) {
    this.prevX = this.x;
    this.prevFront = this.front;
    if (this.mode === 'lean') this.updateLean(dt);
    else {
      if (this.finished) this.v = Math.max(0, this.v - this.p.finishDecel * dt);
      else if (this.mode === 'run' && this.started) this.runStep(dt, t);
      // 'carry' and 'hold': the same speed all the way.
      this.x += this.v * dt;
    }
    this.phase += ((this.v * dt) / (this.p.strideBase + this.p.stridePerMps * this.v)) * Math.PI * 2;
  }

  /**
   * The finish lean, the original's dive: your chest gains `boost` m/s on your
   * speed for `boostDistance` m, then loses as much. So the best lean starts
   * exactly boostDistance from the line; earlier and you're slowing when you
   * get there, later and you waste some of it. Drawn as what it is: the torso
   * pitches ahead of the legs as the chest gains, comes back up as it loses,
   * and once upright the whole body is slower.
   */
  updateLean(dt) {
    const d = this.dip;
    if (this.finished) {
      this.v = Math.max(0, this.v - this.p.finishDecel * dt);
      this.reach = Math.max(0, this.reach - d.boost * dt);
      if (this.reach === 0) this.mode = 'run'; // lean over: normal braking
      this.x += this.v * dt;
      return;
    }
    if (this.spent) {
      this.x += this.v * dt;
      return;
    }
    // The step the boost runs out in is split there, so the lean doesn't depend on the step grid.
    const left = d.boostDistance - (this.front - this.leanFrom);
    const up = left > 0 ? Math.min(dt, left / (this.v + d.boost)) : 0;
    this.x += this.v * dt;
    this.reach += d.boost * up;
    const loss = d.boost * (dt - up);
    const back = Math.min(this.reach, loss);
    this.reach -= back;
    if (loss > back) {
      // Upright again: from here the whole body is `boost` slower.
      this.x -= loss - back;
      this.v -= d.boost;
      this.spent = true;
    }
  }

  /**
   * If this step carried the runner's chest across `lineX`, return the exact crossing
   * time (linear interpolation within the step), else null. Without this, times
   * would be rounded to the step size and ties would be common.
   */
  crossing(lineX, stepStartT, dt) {
    const a = this.prevFront;
    const b = this.front;
    if (a < lineX && b >= lineX) return stepStartT + (dt * (lineX - a)) / (b - a);
    return null;
  }
}
