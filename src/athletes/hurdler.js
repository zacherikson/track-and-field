import { Runner } from './runner.js';

/**
 * A hurdler: a Runner whose speed comes from how fast you clear each set of
 * numbered buttons (hurdleRules.js), not from a run of strides. Its pace is a
 * smoothed tap rate that it speeds up and slows down toward, and it can cruise
 * between sets and stumble at a hurdle. The finish is the Runner's.
 *
 * This is the running model every event had before 1.24.0. The hurdles keep it
 * until their own rules follow the original's.
 */
export class Hurdler extends Runner {
  resetPace() {
    this.lastTapT = 0;
    this.avgInterval = null; // smoothed seconds between valid taps
    this.cruise = false; // true: keep the current pace without tapping (between button sets)
    this.stumbleFrom = this.stumbleUntil = -Infinity;
    this.stumbleDecel = 0;
  }

  go(t) {
    this.started = true;
    this.lastTapT = t;
  }

  /** One right button. The first launches you at minSpeed, your pace assumed to be startPace. */
  stride(t) {
    if (!this.started || this.finished || this.mode !== 'run') return 'idle';
    const p = this.p;
    if (this.taps === 0) {
      this.v = Math.max(this.v, p.minSpeed);
      this.avgInterval = 1 / p.startPace;
    } else {
      this.avgInterval += p.cadenceSmoothing * (Math.min(t - this.lastTapT, p.maxIntervalForAvg) - this.avgInterval);
    }
    this.lastTapT = t;
    this.taps++;
    this.onEvent?.('stride', t);
    return 'ok';
  }

  /** A wrong number at time t: lose `speedLoss` m/s on the spot. */
  stumble(speedLoss, t = null) {
    if (this.mode === 'run' && !this.finished) this.v = Math.max(0, this.v - speedLoss);
    this.onEvent?.('stumble', t, speedLoss);
  }

  /**
   * Stumble at a hurdle: from time `from`, for `dur` s, you lose speed at
   * `decel` m/s^2 and can't accelerate; then you build back up as normal.
   */
  stumbleFor(from, dur, decel) {
    this.stumbleFrom = from;
    this.stumbleUntil = from + dur;
    this.stumbleDecel = decel;
  }

  /** Measure the next stride's interval from time t (when new buttons appear), not from the last stride. */
  restartInterval(t) {
    this.lastTapT = t;
  }

  /** Current pace (taps/s). Decays on its own if you stop tapping. */
  cadence(t) {
    if (this.avgInterval == null) return 0;
    if (this.cruise) return 1 / this.avgInterval;
    return 1 / Math.max(this.avgInterval, (t - this.lastTapT) / this.p.idleGrace);
  }

  targetSpeed(cadence) {
    return this.p.topSpeed * Math.pow(Math.min(1, cadence / this.p.cadenceForTopSpeed), this.p.speedCurve);
  }

  runStep(dt, t) {
    const p = this.p;
    if (t >= this.stumbleFrom && t < this.stumbleUntil) {
      this.v = Math.max(0, this.v - this.stumbleDecel * dt); // braking hard, no acceleration
      return;
    }
    const target = Math.max(this.targetSpeed(this.cadence(t)), this.taps > 0 ? p.minSpeed : 0);
    if (this.v < target) {
      const a = p.accelMax * Math.max(0.1, 1 - (p.accelFalloff * this.v) / p.topSpeed);
      this.v = Math.min(target, this.v + a * dt);
    } else {
      this.v = Math.max(target, this.v - p.coastDecel * dt);
    }
  }
}
