/**
 * Javelin rules and flight physics: the original's, in our own code. Pure
 * logic (no DOM), shared by the game, the rivals and tools/simulate.mjs.
 *
 * - Run-up: the 100m's green targets and runner physics, javelin carried over
 *   the shoulder.
 * - Throw zone: `zoneDistance` m before the foul line the pads turn orange and
 *   blink. Strides stop and you carry your speed.
 * - Press and HOLD both: you draw the javelin back and a spark runs up it, tail
 *   to tip, then back down (`aim`). It sets where the javelin's nose will point:
 *   level when it starts, 45° at the tip, straight up when it's back at the
 *   tail, and then round again.
 * - LET GO to throw. You run on for `throw.runOn` s first, and it leaves your
 *   hand where you stop: past the line is a foul. So is running through.
 * - It always leaves at `throw.angle`, at `throw.speed` times your running
 *   speed. The nose decides how it flies: the air pushes on its two ends, across
 *   the shaft, so pointing the way it's going it glides and noses over; too flat
 *   it's pushed down, too steep it stalls.
 * - Measured from the foul line to where it comes down, in throw metres: the
 *   original's field is drawn big, `metre` m of running to a metre of throw.
 *
 * Stepped in the original's whole units at its fixed tick (it rounds every
 * sum), so the same speed and the same hold throw the same centimetre.
 */
const UNIT = 65536; // position units in a metre
const SPEED = 2048; // speed units in a m/s (at 32 ticks a second)
const TURN = 0x2000000; // angle units in a full turn
const whole = (v) => Math.trunc(v + (v < 0 ? -1e-6 : 1e-6));
const { floor, trunc } = Math;

// The original's sines: 512 to a turn, 16384 = 1, rounded down (its sums lose one more on these seven).
const LOW = new Set([56, 69, 104, 114, 116, 125, 127]);
const COS = Array.from({ length: 129 }, (_, i) => (i === 128 ? 0 : trunc(16384 * Math.cos((i * Math.PI) / 256)) - (LOW.has(i) ? 1 : 0)));
const cosAt = (i) => {
  const a = i & 511;
  const b = a > 256 ? 512 - a : a;
  return b > 128 ? -COS[256 - b] : COS[b];
};
/** Cosine of angle `a` (its units >> 8), between the two nearest in the table. */
const cos = (a) => {
  const i = a >> 8;
  const c = cosAt(i);
  return c + (((a & 255) * (cosAt(i + 1) - c)) >> 8);
};
const sin = (a) => cos(a - 32768);

/** Where the nose will point (deg) after holding for `held` s: 0 up to `aim.turn`, then from 0 again. */
export function angleAt(held, cfg) {
  const a = Math.max(0, held) * cfg.aim.rate;
  return a % cfg.aim.turn;
}

/** Where the spark is on the javelin after `held` s: 0 = the tail, 1 = the tip. */
export function sparkAt(held, cfg) {
  const k = (2 * angleAt(held, cfg)) / cfg.aim.turn;
  return k > 1 ? 2 - k : k;
}

/** The hold (s) that takes the spark to the tip: the nose at 45°, the way it's thrown, and close to the best. */
export const tipTime = (cfg) => cfg.aim.turn / 2 / cfg.aim.rate;

/** One throw, up to the landing: [the middle's x and y, the angle] at each tick. */
function fly({ releaseX, v, ticks }, cfg) {
  const { throw: T, flight: F } = cfg;
  const unit = TURN / 360;
  const turn = cfg.aim.turn * unit;
  const step = cfg.aim.rate * cfg.tick * unit;
  let a = whole((ticks * step) % turn);
  const deg = a / unit;
  const run = floor(v * SPEED + 1e-6) * T.speed;
  const dir = whole((T.angle * unit) / 256);
  let x = floor(releaseX * UNIT + 1e-6);
  let y = T.height * UNIT;
  let vx = floor((cos(dir) * run) / 16384);
  let vy = floor((sin(dir) * run) / 16384);
  let spin = 0;
  const g = [whole(F.gravity.nose * cfg.tick * SPEED), whole(F.gravity.tail * cfg.tick * SPEED)];
  const w = [F.air.nose * 512, F.air.tail * 512]; // how hard the air pushes on each end, and each end's share of the weight
  const damp = whole(F.spin * 256);
  const pts = [[x, y, a]];
  for (let n = 0; n < 2000; n++) {
    x += vx;
    y += vy;
    a += spin;
    spin = (spin * damp) >> 8;
    const c = cos(a >> 8) * 4;
    const s = sin(a >> 8) * 4;
    const nose = y + s;
    const tail = y - s;
    // The speed across the shaft, pushed back on by the air at each end.
    const across = floor((vx * s - vy * c) / UNIT) >> 6;
    let nx = floor((across * w[0] * -s) / 2 ** 24);
    let ny = floor((across * w[0] * c) / 2 ** 24) - g[0];
    let tx = floor((across * w[1] * -s) / 2 ** 24);
    let ty = floor((across * w[1] * c) / 2 ** 24) - g[1];
    if ((ny < 0 && nose < 0) || (ty < 0 && tail < 0)) {
      if (nose < 0 !== tail < 0) x = trunc(x + c + trunc((-2 * c * -nose) / (tail - nose))); // where the shaft meets the ground
      pts.push([x, 0, a]);
      break;
    }
    // The two ends are one stiff shaft: what would bend it turns it instead.
    const twist = floor(trunc(((nx * -s + ny * c) * w[0]) / 512) / UNIT) + floor(-trunc(((tx * -s + ty * c) * w[1]) / 512) / UNIT);
    spin += twist * 64;
    nx -= floor(trunc((twist * -s * w[0]) / 512) / UNIT);
    ny -= floor(trunc((twist * c * w[0]) / 512) / UNIT);
    tx += floor(trunc((twist * -s * w[1]) / 512) / UNIT);
    ty += floor(trunc((twist * c * w[1]) / 512) / UNIT);
    vx += nx + tx;
    vy += ny + ty;
    pts.push([x, y, a]);
  }
  return { pts, deg, x };
}

/**
 * The whole throw. `releaseX`: where it leaves your hand (m, negative = behind
 * the line); `v`: your running speed; `held`: s from the hold to letting go.
 * Returns { deg (the nose, as thrown), time (s in the air),
 *   at(t) -> {x, y, ang}: its TIP (m, y = 0 is the ground) and angle (rad, + = tip up) t s after it left,
 *   landX (m), mark (m of throw; null: over the line, or down short of it) }.
 */
export function flightPath({ releaseX, v, held }, cfg) {
  const f = fly({ releaseX, v, ticks: floor(Math.max(0, held) / cfg.tick + 1e-6) }, cfg);
  const n = f.pts.length - 1;
  const rad = (a) => (a / TURN) * 2 * Math.PI;
  const tip = (i) => {
    const [x, y, a] = f.pts[i];
    if (i === n) return [x / UNIT, 0, rad(a)];
    return [x / UNIT + Math.cos(rad(a)), Math.max(0, y / UNIT + Math.sin(rad(a))), rad(a)];
  };
  const cm = whole(trunc((f.x * 100) / whole(cfg.metre * UNIT)));
  return {
    deg: f.deg,
    time: n * cfg.tick,
    at(t) {
      const p = Math.min(n, Math.max(0, t / cfg.tick));
      const i = Math.min(n - 1, floor(p));
      const [a, b] = [tip(i), tip(i + 1)];
      const [x, y, ang] = a.map((k, j) => k + (b[j] - k) * (p - i));
      return { x, y, ang };
    },
    landX: f.x / UNIT,
    mark: releaseX <= 0 && cm > 0 ? cm / 100 : null,
  };
}

/** The mark (m of throw, from the foul line), or null. */
export const throwMark = (o, cfg) => flightPath(o, cfg).mark;

const rand = (a, b, rng) => a + (b - a) * rng();

/**
 * One rival's throw through the same physics as the player: a run-up with the
 * rival's pace (`makeRunUp` returns the speed at the release), a release some
 * way behind the line (negative gap = past it: foul), let go up to `holdErr` s
 * either side of the spark reaching the tip. Returns { mark } or { foul: true },
 * with `how` (understudy.js acts it out for the replay).
 */
export function rivalThrow(level, cfg, makeRunUp, rng = Math.random) {
  const v = makeRunUp();
  const how = { v, x: -rand(...level.gap, rng), held: tipTime(cfg) + rand(-level.holdErr, level.holdErr, rng) };
  if (how.x > 0) return { foul: true, how };
  const mark = throwMark({ releaseX: how.x, v, held: how.held }, cfg);
  return mark == null ? { foul: true, how } : { mark, how };
}
