/**
 * 110m Hurdles rules, the original's (our own code, from how it behaves).
 *
 * Pure logic (no DOM), shared by the game and tools/simulate.mjs.
 *
 * BUTTON SETS. At GO, and as you pass over each hurdle but the last, a new set
 * of three numbered buttons appears in three slots (left, centre, right) in a
 * shuffled order. Always tap the LOWEST number still showing:
 * - right: a stride; the button vanishes with a ring;
 * - wrong: that button turns into a red ✕ and is lost: you never get that
 *   stride, and it's a mistake against you at the next hurdle.
 * Once no buttons are left you CRUISE: your speed holds to the next takeoff.
 *
 * HURDLES are jumped automatically. At takeoff the set's MISTAKES are counted:
 * its wrong taps, or one if there were none but buttons are still showing. Any
 * at all and you TRIP: you knock the hurdle down, and each mistake puts
 * `missGap` s back into your oldest gaps (hurdler.js), so you're slower until
 * those drop out. Nothing else slows you, and a clean hurdle costs nothing but
 * the moment in the air when there's nothing to tap.
 */

export const hurdlePositions = (h) => Array.from({ length: h.count }, (_, i) => h.first + i * h.spacing);

function shuffled(rng) {
  const a = [1, 2, 3];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const mistakesIn = (wrong, done) => wrong || (done ? 0 : 1);

/** The player's current set of three buttons. */
export class ButtonSet {
  constructor(runner, cfg, rng = Math.random) {
    this.runner = runner;
    this.cfg = cfg;
    this.rng = rng;
    this.slots = null; // e.g. [3, 1, 2]: the number shown in the left, centre and right slot
    this.state = ['live', 'live', 'live']; // per slot: 'live' | 'hit' | 'lost'
    this.lostT = [-Infinity, -Infinity, -Infinity]; // when each slot was lost (its ✕ shows briefly)
    this.shownT = -Infinity;
    this.hitT = -Infinity; // the last right tap, or the set appearing
    this.hits = 0;
    this.misses = 0;
    this.sets = 0;
    this.setTimes = []; // s from each clean set appearing to its last tap
  }

  /** The number you should tap now: the lowest one still showing. */
  get next() {
    if (!this.slots) return null;
    const live = this.slots.filter((n, i) => this.state[i] === 'live');
    return live.length ? Math.min(...live) : null;
  }

  get done() {
    return this.next == null;
  }

  /** The set's mistakes: wrong taps, or one if there were none but it isn't finished. */
  get mistakes() {
    if (this.cfg.forgiving) return 0; // kids mode: no trips
    return mistakesIn(this.state.filter((s) => s === 'lost').length, this.done);
  }

  /** A new shuffled set at time t (GO or a hurdle). */
  start(t) {
    this.slots = shuffled(this.rng);
    this.state = ['live', 'live', 'live'];
    this.lostT = [-Infinity, -Infinity, -Infinity];
    this.slipped = null; // kids mode: the number a wrong tap has been charged for
    this.shownT = this.hitT = t;
    this.sets++;
  }

  /** Takeoff: the set is gone, done or not. */
  stop() {
    this.slots = null;
  }

  /** Slot 0/1/2 pressed at t. Returns 'hit', 'miss', 'cleared slot', 'no target' or 'not running'. */
  press(slot, t) {
    if (this.cfg.forgiving && (this.done || this.runner.mashing || this.state[slot] !== 'live')) {
      this.runner.slip(t); // kids mode: nothing to tap there, but it can be mashing
      return this.runner.mashing ? 'mash' : 'no target';
    }
    if (this.done) return 'no target';
    if (this.state[slot] !== 'live') return 'cleared slot';
    if (this.slots[slot] !== this.next) {
      this.misses++;
      if (this.cfg.forgiving) {
        // Kids mode: a ✕ for a moment and slower, but the number stays and there's no trip.
        this.lostT[slot] = t;
        this.runner.slip(t, this.slipped === this.next ? 0 : this.cfg.slipGap);
        this.slipped = this.next; // one penalty until you find it
        return 'miss';
      }
      this.state[slot] = 'lost';
      this.lostT[slot] = t;
      this.runner.wrong(t);
      this.finishIfDone(t);
      return 'miss';
    }
    if (this.runner.stride(t) !== 'ok') return 'not running';
    this.hits++;
    this.state[slot] = 'hit';
    this.hitT = t;
    this.slipped = null;
    this.finishIfDone(t);
    return 'hit';
  }

  finishIfDone(t) {
    if (!this.done) return;
    this.runner.cruise();
    if (this.mistakes === 0) this.setTimes.push(t - this.shownT);
  }
}

/** One runner's way down the hurdle course. */
export class HurdleRun {
  constructor(positions, clear) {
    this.positions = positions;
    this.clear = clear;
    this.next = 0; // index of the next hurdle to take off for
    this.barAt = null; // m: the hurdle being jumped, until you pass over it and the next set appears
    this.hop = null; // { i, x0, x1, trip, t0 } while going over a hurdle
    this.tripT = -Infinity; // when the last trip started (for the animation)
    this.trips = 0;
    this.knocked = new Map(); // hurdle index -> time you knocked it down
  }

  /** How far through the current hop (0..1), or null when not hurdling. */
  hopProgress(x) {
    if (!this.hop) return null;
    return Math.min(1, Math.max(0, (x - this.hop.x0) / (this.hop.x1 - this.hop.x0)));
  }

  /** Seconds since the current trip started, or null if not tripping. */
  tripAge(t) {
    const age = t - this.tripT;
    const tr = this.clear.trip;
    return age >= 0 && age < tr.hit + tr.stumble + tr.recover ? age : null;
  }

  /**
   * Call after each physics step with the current set's mistakes (`mistakes`).
   * Returns null, or what just happened: { at: 'takeoff', mistakes, trip, last }
   * as you leave the ground, then { at: 'bar' } as you pass over a hurdle with
   * another to come (the next set appears).
   */
  update(r, t, mistakes) {
    if (this.hop && r.x >= this.hop.x1) this.hop = null;
    const c = this.clear;
    if (this.barAt != null) {
      if (r.x < this.barAt) return null;
      this.barAt = null;
      return { at: 'bar' };
    }
    if (this.next >= this.positions.length) return null;
    const hx = this.positions[this.next];
    if (r.x < hx - c.takeoff) return null;
    const trip = mistakes > 0;
    const last = ++this.next >= this.positions.length;
    if (!last) this.barAt = hx;
    // Catching the hurdle ends the hop at the bar; the stumble takes over from there.
    this.hop = { i: this.next - 1, x0: hx - c.takeoff, x1: hx + (trip ? 0.2 : c.landing), trip, t0: t };
    if (trip) {
      this.trips++;
      this.tripT = t;
      this.knocked.set(this.next - 1, t);
    }
    return { at: 'takeoff', mistakes, trip, last };
  }
}

/**
 * One physics step's hurdling for a runner and whoever taps for it (`ctrl`: a
 * ButtonSet or a HurdleAI). Shared by the game and the simulator. Returns
 * HurdleRun.update's answer.
 */
export function stepHurdles(run, runner, ctrl, t) {
  const hop = run.update(runner, t, ctrl.mistakes);
  if (hop?.at === 'takeoff') {
    runner.clearHurdle(hop.mistakes * run.clear.missGap, t, hop.last);
    ctrl.stop();
  } else if (hop) ctrl.start(t);
  return hop;
}

const rand = (a, b, rng) => a + (b - a) * rng();

/**
 * A rival's thumbs: when a set appears it reads it (`setReact` s), then taps
 * the three buttons `tapGap` s apart (with jitter). Now and then it taps a
 * wrong number and loses that button, as the player does. The mashing rule
 * doesn't apply to it, as in the original. Leans for the line
 * like the 100m AI.
 */
export class HurdleAI {
  constructor(runner, level, skill = null, rng = Math.random) {
    this.runner = runner;
    runner.mashable = false;
    this.level = level;
    this.rng = rng;
    // Keep a rival's skill across restarts of the same event.
    this.skill = skill ?? {
      setReact: rand(...level.setReact, rng),
      tapGap: rand(...level.tapGap, rng),
    };
    this.reaction = rand(...level.reaction, rng);
    this.dipError = rand(...level.dipError, rng);
    this.queue = [];
    this.lost = 0;
  }

  // Kept for LaneRace, which reuses a rival's pace between races.
  get cadence() {
    return this.skill;
  }

  get done() {
    return this.queue.length === 0;
  }

  get mistakes() {
    return mistakesIn(this.lost, this.done);
  }

  go(t) {
    this.runner.go(t);
    this.start(t + this.reaction - this.skill.setReact * 0.5); // reacting to the gun overlaps reading the first set
  }

  start(t) {
    const jit = () => 1 + (this.rng() * 2 - 1) * this.level.jitter;
    const t1 = t + this.skill.setReact * jit();
    this.queue = [t1, t1 + this.skill.tapGap * jit(), t1 + this.skill.tapGap * (1 + jit())];
    this.lost = 0;
  }

  stop() {
    this.queue = [];
    this.lost = 0;
  }

  update(t, dt, progress, toLine = Infinity) {
    const r = this.runner;
    if (r.mode === 'carry' && toLine <= r.idealDipDistance() + this.dipError) r.lean();
    while (this.queue.length && this.queue[0] < t + dt) {
      const tt = this.queue.shift();
      if (this.rng() < this.level.missChance) {
        this.lost++; // wrong number: that button is gone
        r.wrong(tt);
      } else {
        r.stride(tt);
      }
      if (!this.queue.length) r.cruise();
    }
  }
}
