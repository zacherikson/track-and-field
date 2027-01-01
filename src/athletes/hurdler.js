import { Runner } from './runner.js';

/**
 * A hurdler: a Runner whose strides are the numbered buttons (hurdleRules.js).
 * Your speed is your last ten gaps, as in every running event, with four
 * differences, all the original's:
 * - a second under full is worth less (`gain` in hurdles110.runner);
 * - with a set done you CRUISE: no gap grows and your speed holds until the
 *   next takeoff. So a set's last tap pays off from the next takeoff on;
 * - a wrong number costs nothing at once: the set's mistakes are charged
 *   together at the hurdle (clearHurdle);
 * - after the last hurdle your gaps are worth what the 100m's are (`runInGain`).
 */
export class Hurdler extends Runner {
  resetPace() {
    super.resetPace();
    this.cruising = false;
    this.runIn = false; // past the last hurdle
    this.moving = false; // off the line: any press does it, right or wrong
  }

  paceSpeed() {
    const p = this.p;
    const sum = this.gaps.reduce((a, b) => a + b, 0);
    const quick = p.quickGain ? p.quickGain * Math.max(0, p.quickUnder - sum) : 0; // kids mode: extra for quick thumbs
    return quick + p.baseSpeed + (this.runIn ? p.runInGain : p.gain) * Math.max(0, this.gaps.length * p.maxGap - sum);
  }

  stride(t) {
    const res = super.stride(t);
    if (res === 'ok') this.moving = true;
    return res;
  }

  /** A wrong number at t: only a press (it can count as mashing) until the hurdle. */
  wrong(t) {
    if (!this.started || this.finished || this.mode !== 'run') return;
    this.countTo(t);
    this.pressed(t);
    this.moving = true;
  }

  /** Kids mode, any press but a right one: it can count as mashing, and `gap` s goes back into your gaps at once (a wrong number). */
  slip(t, gap = 0) {
    if (!this.started || this.finished || this.mode !== 'run') return;
    if (!this.cruising) this.countTo(t);
    this.pressed(t);
    this.moving = true;
    if (gap) this.lengthen(gap);
  }

  /** The set's done: hold this speed to the next takeoff. */
  cruise() {
    this.cruising = true;
    if (this.v === 0 && this.moving) this.v = this.paceSpeed(); // the whole set inside one step
  }

  /** Takeoff at t: `gap` s goes back into your oldest gaps, and they start to grow again (or, off the last hurdle, you hold your speed to the line). */
  clearHurdle(gap, t, last = false) {
    if (this.cruising) this.clock = t;
    else this.countTo(t);
    this.cruising = false;
    if (gap > 0) this.lengthen(gap);
    if (last) {
      this.runIn = true;
      this.v = this.paceSpeed();
      this.cruising = true;
    }
  }

  runStep(dt, t) {
    if (this.cruising) {
      this.clock = t;
      return;
    }
    super.runStep(dt, t);
    if (this.moving) this.v = this.paceSpeed();
  }
}
