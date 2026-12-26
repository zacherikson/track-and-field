import { clamp, lerp } from '../core/math.js';

/**
 * THE LINES TO BEAT in the long jump, pole vault and javelin, as the original
 * draws them: red at the world record, blue at the best mark of the event so
 * far, whoever's it is (no line until someone has one). They hold still while
 * you go. Beat the best and the blue line slides on to your mark, then blinks;
 * beat the record and the red one follows it. (The original has no blue line
 * in the vault: that one's ours.)
 *
 * Marks in m, times in s. Pure: the renderers draw what at() says.
 */
const BLINK = { time: 2, period: 0.2 }; // s after the slide, half of each period hidden
const REACH = 10; // m: it slides this far at most
const SLIDE = [0.3, 1]; // s: 0.1 s for every 10 cm (the original's), within these

export const LINE_COLORS = { record: '#e15151', best: '#5195e1' }; // the original's, from its javelin

export class MarkLines {
  /** `record`: the world record, or null if there isn't one. */
  constructor(record = null) {
    this.record = record;
    this.best = null;
    this.held = [record, null]; // [record, best] at the last hold()
    this.moves = {}; // { best, record }: { from, to, t0, T }
  }

  /** An attempt starts (or the event's over): the lines stand still. `best`: the best so far (null: nobody has a mark). */
  hold(best) {
    this.best = best;
    this.moves = {};
    this.held = [this.record, best];
  }

  /** The lines as they were at the last hold(), for the round's replay to move again. */
  again() {
    const l = new MarkLines(this.held[0]);
    l.hold(this.held[1]);
    return l;
  }

  /** A `mark` is in, at t: any line it beats goes to it (`real`: a player's, so it can be a world record; a computer rival's can't). */
  result(mark, t, real = true) {
    if (mark == null) return;
    if (this.best == null || mark > this.best) {
      t = this.move('best', this.best ?? 0, mark, t);
      this.best = mark;
    }
    if (real && this.record != null && mark > this.record) {
      this.move('record', this.record, mark, t);
      this.record = mark;
    }
  }

  /** Returns when it gets there. */
  move(line, was, to, t0) {
    const from = Math.max(was, to - REACH);
    const T = clamp(to - from, ...SLIDE);
    this.moves[line] = { from, to, t0, T };
    return t0 + T;
  }

  /** Where the lines are at t: { best, record }, null = not showing. */
  at(t) {
    return { best: this.where('best', t), record: this.where('record', t) };
  }

  where(line, t) {
    const m = this.moves[line];
    if (!m) return this[line];
    if (t < m.t0) return m.from > 0 ? m.from : null; // the first mark's line comes out from the start
    const on = t - m.t0 - m.T;
    if (on < 0) {
      const u = (t - m.t0) / m.T;
      return lerp(m.from, m.to, u * u * (3 - 2 * u));
    }
    return line === 'best' && on < BLINK.time && on % BLINK.period >= BLINK.period / 2 ? null : m.to;
  }
}

/** The best mark so far of everyone in the event (`best(athlete)`: theirs, or null), or null. */
export function fieldBest(athletes, best) {
  const marks = athletes.map(best).filter((m) => m != null);
  return marks.length ? Math.max(...marks) : null;
}
