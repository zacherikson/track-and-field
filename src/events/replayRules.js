import { TracePlayer } from '../online/trace.js';

/**
 * WHO GOES WHEN IN A ROUND'S REPLAY (fieldReplay.js), the original's way:
 * everyone's attempt at once on the one runway, worst to best, GAP m apart, so
 * the round's best comes in last. Each picks up its recording a little before
 * the line. Pure (no screen).
 */
const GAP = 4; // m between one athlete and the next
const SPREAD = 20; // m at most from the first to the last
const APART = 0.25; // s at least between two marks coming up
const DOWN = 0.06; // m: this close to where they end up is down

/** The recording's time when it first gets to x (its start, if it starts past it). */
function timeAt(play, x) {
  for (let i = 0; i < play.n; i++) if (play.v(i, 1) >= x) return play.v(i, 0);
  return null;
}

/** When an attempt is decided, in its recording's time: down after its highest point, or (never off the ground) just past the line. */
export function landedAt(play, line = 0) {
  let top = 0;
  for (let i = 1; i < play.n; i++) if (play.v(i, 2) > play.v(top, 2)) top = i;
  const rest = play.v(play.n - 1, 2);
  if (play.v(top, 2) - rest > 0.15) {
    for (let i = top; i < play.n; i++) if (play.v(i, 2) - rest < DOWN) return play.v(i, 0);
  }
  return Math.min(play.duration, (timeAt(play, line) ?? play.duration) + 0.3);
}

/**
 * `entries`: [{ name, mark (m, or null: a foul or no height), data (a trace), ... }].
 * `from`: m before the line (x = 0) that the first to go picks up; `line`: where a foul on foot is seen.
 * Returns them in the order they go, each with { play, t0 (their recording's time
 * as the replay starts), shownAt (s into the replay their mark comes up), place }.
 * One who never got that far is left out.
 */
export function lineUp(entries, { from, line = 0 }) {
  const ready = entries
    .filter((e) => e.data?.f?.length)
    .map((e) => ({ ...e, play: new TracePlayer(e.data) }))
    .filter((e) => timeAt(e.play, -from) != null)
    .sort((a, b) => (a.mark ?? -1) - (b.mark ?? -1));
  const gap = Math.min(GAP, SPREAD / Math.max(1, ready.length - 1));
  let last = -Infinity;
  return ready.map((e, i) => {
    const t0 = timeAt(e.play, -(from + gap * i));
    last = Math.max(last + APART, landedAt(e.play, line) - t0);
    return { ...e, t0, shownAt: last, place: ready.length - i };
  });
}
