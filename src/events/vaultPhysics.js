/**
 * POLE VAULT PHYSICS: the original's approach, a little simulation where a
 * bending pole throws you. Pure (no DOM): the game, the rivals, the demos and
 * tools/simulate.mjs all vault through it, so everyone vaults the same way.
 *
 * Three points, in m from the box (x toward the mat, y up), stepped at a fixed
 * `tick` (1/32 s, as in the original: its feel depends on per-step damping):
 * the BODY, the HANDS (the top hand, on the end of the pole) and the pole TIP.
 *
 * - Approach (the plant zone): you carry your speed in, unchanged. The tip
 *   comes down toward the box and your hands rise to plant. Your speed above
 *   `energy.floor` is banked as ENERGY when the zone starts.
 * - Press: you jump (`press.hop`) and drive the tip into the box. Press with
 *   the tip still more than `press.perfect` m short of the box and every metre
 *   it's short drains `press.earlyCost` m/s of energy. Let go again before the
 *   tip reaches the box and you bail out.
 * - Plant (the tip reaches the box): you ride the pole. It can't stretch, and
 *   bent it pushes back (`pole.spring` per m of bend), throwing you up. Held,
 *   your hands are steered over the top of it for the first `swing.steerTicks`.
 *   Not pressed yet, you're stopped against it; a press then still vaults
 *   (`late`), worse the later it comes.
 * - Release: you leave the pole with an upward kick from your energy,
 *   `release.kick` × (energy − `release.kickFloor`), never less than none (so a
 *   slow run-up or an early plant can leave you with nothing to add), and
 *   enough forward speed to reach the bar. Too early and the pole hasn't
 *   thrown you yet; too late and you're on your way down.
 * - Flight: under gravity onto the mat. Your vault is the lowest your body
 *   is while it passes over the bar (within `bar.half` m of `barX`), times
 *   `markScale`. Come down short of the bar and you bounce back off the mat:
 *   no height if you never reached it.
 */

/**
 * The length of (dx, dy) as the original measures its pole: a quick estimate
 * from the longer and shorter sides, no square root. It reads up to 3% short
 * at an angle, so the pole is really a little longer leaning than upright. That
 * shifts the swing by a tick or two and heights by about 4%, so it's kept.
 * It's in whole LENGTH_UNITs, rounded down, as the original's sums are. The pole
 * snaps from bending to rigid at full length, so letting go just past the best
 * moment turns that last millimetre into several cm of height.
 */
const LENGTH_UNIT = 1 / 1024; // m
const SPEED_UNIT = 1 / 2048; // m/s
/** A speed in the original's whole units, rounded down (`down`) or toward zero (`cut`). */
const down = (v) => Math.floor(v / SPEED_UNIT + 1e-6) * SPEED_UNIT;
const cut = (v) => (v < 0 ? -down(-v) : down(v));
export function poleLength(dx, dy) {
  const a = Math.abs(dx);
  const b = Math.abs(dy);
  const long = Math.max(a, b);
  const short = Math.min(a, b);
  const d = (long * (long < short * 16 ? 967 : 1007) + short * 441) / 1024;
  return Math.floor(d / LENGTH_UNIT + 1e-9) * LENGTH_UNIT;
}

export const PHASES = ['approach', 'bend', 'unbend', 'air', 'fall', 'done'];

/**
 * How far through the swing's poses (0..1, stickFigure.js vaultPolePose) a body
 * at height `y` (m) on the pole is: the original picks its frame by height, so
 * you rock back as you rise. Under 1.72 m it runs the other way: sinking, you
 * curl up on your back.
 */
export function polePose(y) {
  const turn = 1.71875;
  const h = y < turn ? turn + (turn - y) * 1.5 : y;
  return Math.min(1, Math.max(0, (h - turn) / (4.921875 - turn)));
}

/**
 * One vault, from the start of the plant zone.
 * @param P     CONFIG.poleVault.physics
 * @param v     your speed into the zone (m/s; it holds through the zone)
 * @param x0    where your body is when the zone starts (m, negative: before the box)
 * @param world { barX, matFrom, matHeight }: where the bar is and the mat (m)
 */
export class VaultSim {
  constructor(P, { v, x0, world }) {
    this.P = P;
    this.world = world;
    this.dt = P.tick;
    this.ticks = 0; // steps taken
    this.phase = 'approach';
    this.v = v; // forward speed through the zone
    this.held = false;
    this.pressTick = null;
    this.releaseTick = null;
    this.plantTick = null;
    this.poleTicks = 0; // steps on the pole
    this.energy = v - P.energy.floor;
    this.zMin = Infinity; // lowest the body has been over the bar
    this.reachedBar = false;
    this.bailed = false;
    this.zoneStart = -x0; // m from the box (the hands' lift runs over it)
    const lift = P.carry.lift[0];
    this.body = { x: x0, y: 0, vx: v, vy: 0 };
    this.hands = { x: x0, y: lift, vx: v, vy: 0 };
    // The pole carried tip-high at carry.angle, its full length out from the hands. The
    // tip comes down a straight line to the box, from carry.reach out along that angle.
    const a = P.carry.angle;
    const L = P.pole.length;
    this.tip = { x: x0 + L * Math.cos(a), y: lift + L * Math.sin(a), vx: v, vy: 0 };
    this.tipFrom = x0 + P.carry.reach * Math.cos(a);
    this.tipHigh = lift + P.carry.reach * Math.sin(a);
    this.chord = L;
  }

  clone() {
    const c = Object.create(VaultSim.prototype);
    Object.assign(c, this);
    c.body = { ...this.body };
    c.hands = { ...this.hands };
    c.tip = { ...this.tip };
    return c;
  }

  get onPole() {
    return this.phase === 'bend' || this.phase === 'unbend';
  }

  get over() {
    return this.phase === 'done';
  }

  /** Your vault (m), or null: no height (never over the bar, or never planted). */
  get mark() {
    if (!this.reachedBar || this.bailed || this.plantTick == null) return null;
    return Math.max(0, this.zMin * this.P.markScale);
  }

  /** The body's height where it crossed the bar (m, as drawn), or null. */
  get barBody() {
    return this.reachedBar ? this.zMin : null;
  }

  // ---------------------------------------------------------------- input

  /** Both thumbs down. */
  press() {
    const P = this.P;
    if (this.held || this.releaseTick != null) return false;
    if (this.phase === 'approach') {
      // Short of the box by more than `perfect`: energy drains with every metre.
      const short = -this.tip.x - P.press.perfect;
      if (short > 0) this.energy -= P.press.earlyCost * short;
      this.energy = Math.max(0, this.energy);
      this.v = Math.max(this.v, P.press.hop);
      this.hands.vx = this.v;
      this.body.vy += P.press.hop;
      this.hands.vy = this.body.vy;
    } else if (this.onPole) {
      // Late: already stopped against the pole. You still swing, from at least `late.swing`.
      this.hands.vx = Math.max(P.late.swing, this.hands.vx + P.late.push);
      this.hands.vy += P.late.lift;
    } else return false;
    this.held = true;
    this.pressTick = this.ticks;
    return true;
  }

  /** Both thumbs up. */
  release() {
    const P = this.P;
    if (!this.held || this.releaseTick != null) return false;
    this.releaseTick = this.ticks;
    if (this.phase === 'approach') {
      // Let go before the plant: you bail out, at half speed.
      this.bailed = true;
      this.v /= 2;
      this.body.vx = this.v;
      this.body.vy = P.press.hop;
      this.hands.vx /= 2;
      this.tip.vx /= 2;
      this.phase = 'air';
      return true;
    }
    if (!this.onPole) return false;
    const b = this.body;
    b.vx = Math.max(b.vx, down((this.world.barX - b.x) * P.release.reach));
    b.vy = Math.max(0, b.vy + cut(P.release.kick * (this.energy - P.release.kickFloor)));
    this.hands.vx = -P.release.toss; // the pole goes back the way you came
    this.phase = 'air';
    return true;
  }

  // ---------------------------------------------------------------- stepping

  step() {
    if (this.phase === 'done') return;
    const w = this.world;
    const b = this.body;
    if (this.phase !== 'approach' && b.x >= w.barX - this.P.bar.half && b.x <= w.barX + this.P.bar.half) {
      this.reachedBar = true;
      this.zMin = Math.min(this.zMin, b.y);
    }
    this.ticks++;
    if (this.phase === 'approach') this.stepApproach();
    else if (this.onPole) this.stepPole();
    else this.stepAir();
  }

  /** Until `ticks`, or the end. */
  runTo(ticks) {
    while (this.ticks < ticks && !this.over) this.step();
    return this;
  }

  runOut(limit = 600) {
    return this.runTo(this.ticks + limit);
  }

  stepApproach() {
    const P = this.P;
    const dt = this.dt;
    const b = this.body;
    const h = this.hands;
    const tp = this.tip;
    if (tp.x >= 0) {
      // Planted: the tip stays in the box and you're on the pole.
      // (its last downward speed is kept, as the original's is: the pole pushes as if from a
      // few cm lower the whole swing. Zeroing it costs or gains up to 0.2 m.)
      tp.x = tp.y = tp.vx = 0;
      h.vx = this.v;
      b.y = h.y;
      this.plantTick = this.ticks - 1; // the step it planted in starts here: press before it and you're on time
      this.phase = 'bend';
      return;
    }
    b.x += this.v * dt;
    b.y += b.vy * dt;
    h.x += h.vx * dt;
    b.vy -= P.gravity * dt;
    if (this.held) b.y = Math.max(0, b.y);
    else if (b.y + b.vy * dt < 0) b.vy = -b.y / dt; // still on the ground
    // Hands: carried low, rising toward the plant; straight up overhead once you press.
    const [lo, hi] = P.carry.lift;
    // (in small steps, as the original's: `lift[2]` m each, never quite up to the smooth line).
    const n = this.held ? 50 : 50 - Math.floor(50 * Math.min(1, Math.max(0, -h.x / this.zoneStart)));
    const step = P.carry.lift[2];
    h.y = b.y + lo + Math.floor(((hi - lo) * n) / 50 / step + 1e-9) * step;
    // Tip: down a straight line to the box, or dropped hard once you press.
    tp.vx = this.v;
    tp.vy = this.held ? tp.vy - P.carry.drive * dt : ((this.tipHigh * tp.x) / this.tipFrom - tp.y) / dt;
    this.fixLength();
    if (tp.y + tp.vy * dt < 0) tp.vy = -tp.y / dt;
    tp.x += tp.vx * dt;
    tp.y += tp.vy * dt;
    h.vx = this.v;
    h.vy = b.vy;
  }

  /** The carried pole stays its length: the tip's next step is moved onto it. */
  fixLength() {
    const dt = this.dt;
    const h = this.hands;
    const tp = this.tip;
    const dx = tp.x + tp.vx * dt - (h.x + h.vx * dt);
    const dy = tp.y + tp.vy * dt - (h.y + h.vy * dt);
    const d = poleLength(dx, dy);
    if (d > 0) {
      const over = d - this.P.pole.length;
      tp.vx -= cut((over * dx) / d / dt);
      tp.vy -= cut((over * dy) / d / dt);
    }
  }

  stepPole() {
    const P = this.P;
    const dt = this.dt;
    const b = this.body;
    const h = this.hands;
    const floor = P.carry.lift[0];
    this.poleTicks++;
    h.x += h.vx * dt;
    h.y += h.vy * dt;
    h.vy -= P.gravity * dt;
    if (h.y + h.vy * dt < floor) {
      if (this.phase === 'unbend') return this.dropOff();
      h.vy = (floor - h.y) / dt;
    }
    if (this.held && h.y < floor && h.vy < 0) {
      // Hung on with the hands at the bottom: you come off it the wrong way.
      this.phase = 'fall';
      b.vy = h.vy;
      return;
    }
    const S = P.swing;
    if (this.held) {
      if (this.poleTicks <= S.steerTicks && h.y > S.steerAbove) h.vx += down(-S.damp * h.vx) + down(S.steer * dt * (this.tip.x - h.x));
      else h.vx -= S.drag * dt;
    } else if (h.vx > 0) h.vx -= down(S.damp * h.vx); // stopped against the pole
    const before = this.chord;
    this.pole();
    if (this.poleTicks > S.bendTicks || (this.phase === 'bend' && this.chord > before)) this.phase = 'unbend';
    b.x = h.x;
    b.vx = h.vx;
    if (this.phase === 'unbend') {
      // The body trails the hands now: pulled up hard, sagging slowly.
      b.y += b.vy * dt;
      const e = h.y - b.y;
      b.vy = down(b.vy * P.swing.follow[0]) + down(e * (e >= 0 ? P.swing.follow[1] : P.swing.follow[2]));
    } else {
      b.y = h.y;
      b.vy = h.vy;
    }
  }

  /** The pole on the hands: it can't stretch; bent, it pushes back along itself. */
  pole() {
    const P = this.P;
    const dt = this.dt;
    const h = this.hands;
    const dx = h.x + h.vx * dt - this.tip.x;
    const dy = h.y + h.vy * dt - this.tip.y - this.tip.vy * dt;
    const d = poleLength(dx, dy);
    this.chord = d;
    if (d <= 0) return;
    const over = d - P.pole.length;
    if (over > 0) {
      h.vx -= cut((over * dx) / d / dt);
      h.vy -= cut((over * dy) / d / dt);
    } else if (over < 0) {
      // The push comes in whole speed units, rounded down (the original's: a hair up and forward every step).
      const push = (side) => down(cut((over * side) / d / dt) * P.pole.spring * dt * dt);
      h.vx -= push(dx);
      h.vy -= push(dy);
    }
  }

  /** Off the pole with the hands at the bottom, never having let go: no kick. */
  dropOff() {
    this.phase = 'air';
    this.droppedOff = true;
  }

  stepAir() {
    const P = this.P;
    const w = this.world;
    const dt = this.dt;
    const b = this.body;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.x > w.barX) b.vx = down(b.vx * (b.x > 2 * w.barX ? P.air.matDrag[1] : P.air.matDrag[0]));
    b.vy -= P.gravity * dt;
    if (b.x >= w.matFrom) {
      if (b.y + b.vy * dt < w.matHeight) {
        if (b.x < w.barX) {
          // Short of the bar: off the front of the mat and back toward the runway.
          b.vx = -P.air.bounce[0];
          b.vy = P.air.bounce[1];
          b.y = w.matHeight;
        } else {
          b.y = w.matHeight;
          this.landed = true;
          this.phase = 'done';
          return;
        }
      }
    } else if (b.y + b.vy * dt < 0) {
      b.vy = -b.vy / 2 - b.y / dt;
      b.vx /= 16;
    }
    if (this.phase === 'air' && b.vy < -P.air.falling) this.phase = 'fall';
    if (b.y < P.air.restBelow && Math.abs(b.vx) < 0.005 && Math.abs(b.vy) < 0.5) this.phase = 'done';
  }
}

/**
 * The best moment to let go (tick), for a vault pressed as `sim` has been: tries
 * every tick on the pole and keeps the highest. `sim` isn't changed.
 */
export function bestRelease(sim, maxTicks = 96) {
  let best = null;
  const probe = sim.clone();
  while (!probe.onPole && !probe.over && probe.ticks < sim.ticks + maxTicks) probe.step();
  for (let k = 0; k < maxTicks && probe.onPole; k++) {
    const s = probe.clone();
    s.release();
    const m = s.runOut().mark;
    if (m != null && (best == null || m > best.mark)) best = { tick: probe.ticks, mark: m };
    probe.step();
  }
  return best;
}

/**
 * A whole vault on its own: into the zone at `v`, pressing `press` ticks after
 * the plant (negative: before it) and letting go `release` ticks after the best
 * moment (null: the best moment). Returns { mark, sim }.
 */
export function simulateVault(P, start, { press = 0, release = 0 } = {}) {
  const dry = new VaultSim(P, start).runTo(400);
  let plantTick = null;
  {
    const probe = new VaultSim(P, start);
    while (probe.phase === 'approach' && probe.ticks < 400) probe.step();
    plantTick = probe.plantTick;
  }
  if (plantTick == null) return { mark: null, sim: dry };
  const sim = new VaultSim(P, start);
  const pressAt = Math.max(0, plantTick + press);
  sim.runTo(pressAt);
  if (!sim.press()) return { mark: null, sim: sim.runOut() };
  const best = bestRelease(sim);
  if (!best) return { mark: null, sim: sim.runOut() };
  sim.runTo(Math.max(sim.ticks, best.tick + release));
  if (sim.onPole) sim.release();
  sim.runOut();
  return { mark: sim.mark, sim };
}

/**
 * The pole once nobody holds it: its two ends, falling and sprung apart to the
 * pole's length, bouncing and sliding to rest on the runway. Only for show (the
 * vault's already decided), so the event runs it, not VaultSim.
 */
export class FreePole {
  /** From where `sim` left it. `calm`: steps from now until you've come to rest: from then it settles too. */
  constructor(P, sim, calm = Infinity) {
    this.P = P;
    this.top = { ...sim.hands };
    this.tip = { ...sim.tip };
    this.ticks = 0;
    this.calm = calm;
  }

  step() {
    const F = this.ticks >= this.calm ? { ...this.P.pole.free, ...this.P.pole.calm } : this.P.pole.free;
    const dt = this.P.tick;
    const { top, tip } = this;
    this.ticks++;
    for (const p of [top, tip]) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (this.ticks > this.calm) {
        // Lying: it hardly slides or hops any more. Still in the air: it drifts to a stop.
        if (p.y < 0.0153) p.vy *= F.drag;
        p.vx *= p.y < 0.0153 ? F.drag : F.drift;
      }
      p.vy -= F.gravity * dt;
    }
    const dx = top.x + top.vx * dt - tip.x - tip.vx * dt;
    const dy = top.y + top.vy * dt - tip.y - tip.vy * dt;
    const d = poleLength(dx, dy);
    if (d > 0) {
      const k = ((d - this.P.pole.length) / d) * F.spring;
      top.vx -= k * dx;
      top.vy -= k * dy;
      tip.vx += k * dx;
      tip.vy += k * dy;
    }
    for (const [p, other] of [[top, tip], [tip, top]]) {
      if (p.y + p.vy * dt >= 0) continue;
      other.vy -= p.vy * F.kick; // one end hitting the ground flicks the other up
      p.vy *= -F.bounce;
      p.vx *= F.slide;
      p.y = 0;
    }
  }

  /** Both ends at `ticks` (it lies still after a few seconds): on their way from the last whole step to the next. */
  at(ticks) {
    const n = Math.min(Math.floor(ticks), 160);
    // One step ahead of what's shown, keeping the step before.
    while (this.ticks < n + 1) {
      this.last = { top: { ...this.top }, tip: { ...this.tip } };
      this.step();
    }
    const p = this.last;
    const k = Math.min(1, Math.max(0, ticks - n));
    const mix = (a, b) => ({ x: a.x + (b.x - a.x) * k, y: Math.max(0, a.y + (b.y - a.y) * k) });
    return { top: mix(p.top, this.top), tip: mix(p.tip, this.tip) };
  }
}
