/**
 * Long jump rules and flight physics: the original's, in our own code. Pure
 * logic (no DOM), shared by the game, the rivals and tools/simulate.mjs.
 *
 * - Run-up: the 100m's green targets and runner physics.
 * - Takeoff zone: `zoneDistance` m before the foul line the pads turn orange
 *   and blink; strides stop counting and you carry your speed. Press BOTH to
 *   take off where you are. Over the line is a foul, and so is running through.
 * - Rising: half of your speed over `forward.floor` is kept, and your speed
 *   sets how high you go (`lift`).
 * - At the top of the jump the pads come back: press both for the STRETCH, a
 *   second jump in mid-air (`stretch.kick`) that also keeps your forward speed.
 *   Until you do, you lose it fast (`collapse`), and height with it, so every
 *   tick of delay costs. Never, and you flop down short.
 * - Press again BEFORE the top and that was your stretch, wasted: you start
 *   losing speed at once.
 * - Measured from the foul line to where you land, in jump metres: the
 *   original's pit is drawn big, `metre` m of running to a metre of jump, so
 *   taking off early costs less than it looks. Down short of the line: no mark.
 *
 * Stepped in the original's whole units at its fixed tick (it rounds every
 * sum), so the same speed and the same timing jump the same centimetre.
 */
const UNIT = 65536; // position units in a metre
const SPEED = 2048; // speed units in a m/s (at 32 ticks a second)
const whole = (v) => Math.trunc(v + (v < 0 ? -1e-6 : 1e-6));

/** One jump up to the landing: `second` is how many ticks into it both are pressed again (null = never). */
function fly({ takeoffX, v, second }, j) {
  const run = Math.floor(v * SPEED + 1e-6);
  const floor = j.forward.floor * SPEED;
  const g = (j.gravity * j.tick) * SPEED;
  const slow = (j.collapse * j.tick) * SPEED;
  let x = Math.floor(takeoffX * UNIT + 1e-6);
  let y = 0;
  let vx = floor + whole((run - floor) * j.forward.keep);
  let vy = Math.min(j.lift.max * SPEED, j.lift.base * SPEED + whole(run * j.lift.perMps));
  const vx0 = vx / SPEED;
  let top = null; // ticks until the pads come back
  let kind = null; // 'stretch', or 'early': pressed on the way up
  const pts = [[x, 0]];
  for (let n = 0; ; n++) {
    if (top == null && vy <= g) top = n;
    if (kind == null && second != null && n >= second) {
      kind = top == null ? 'early' : 'stretch';
      if (kind === 'stretch') vy += Math.max(0, j.stretch.kick * SPEED - whole(Math.abs(vy) * j.stretch.fallCost));
    }
    if (kind === 'early' || (kind == null && vy <= 0)) vx = Math.max(0, vx - slow);
    x += vx;
    vy -= g;
    y += vy;
    if (y < 0) {
      pts.push([x, 0]);
      return { pts, top: top ?? n, kind, x, vx: vx / SPEED, vx0 };
    }
    pts.push([x, y]);
  }
}

/**
 * The whole flight.
 * `stretchDelay`: s after the top of the jump (when the pads come back) that
 * you pressed both again; `early`: s after TAKEOFF, if you did it on the way
 * up. Both null: never.
 * Returns, with times in s since takeoff:
 * { k: how good the stretch was (0..1, of the ground a perfect one gains),
 *   apex, stretchAt, early, time, at(t) -> {x, y} (your feet: y = 0 is the ground),
 *   vx0, vx (forward speed at takeoff and landing), landX (m), mark (m of jump;
 *   null: down short of the line), collapse }.
 */
export function flightPath({ takeoffX, v, stretchDelay = null, early = null }, cfg) {
  const j = cfg.jump;
  const dt = j.tick;
  const go = (second) => fly({ takeoffX, v, second }, j);
  const none = go(null);
  const ticks = (t) => Math.floor(t / dt + 1e-6);
  let f = none;
  if (early != null) f = go(Math.min(ticks(early), none.top - 1));
  else if (stretchDelay != null) f = go(none.top + ticks(Math.max(0, stretchDelay)));
  const stretched = f.kind === 'stretch';
  const n = f.pts.length - 1;
  const cm = whole((f.x * 100) / (cfg.metre * UNIT));
  const best = stretched ? go(none.top).x - none.x : 1;
  return {
    k: stretched ? Math.min(1, Math.max(0, (f.x - none.x) / best)) : 0,
    apex: none.top * dt,
    stretchAt: stretched ? none.top * dt + Math.max(0, stretchDelay) : null,
    early: f.kind === 'early',
    time: n * dt,
    at(t) {
      const p = Math.min(n, Math.max(0, t / dt));
      const i = Math.min(n - 1, Math.floor(p));
      const [a, b] = [f.pts[i], f.pts[i + 1]];
      const q = p - i;
      return { x: (a[0] + (b[0] - a[0]) * q) / UNIT, y: (a[1] + (b[1] - a[1]) * q) / UNIT };
    },
    vx0: f.vx0,
    vx: f.vx,
    landX: f.x / UNIT,
    mark: f.x >= 0 && cm > 0 ? cm / 100 : null,
    collapse: !stretched,
  };
}

/** How far you've slid on through the sand `t` s after landing (m), and how far that goes in all. */
export function landingSlide(path, landing, t = Infinity) {
  const v = Math.max(path.vx, path.collapse ? landing.flopSpeed : landing.sitSpeed);
  const s = Math.min(t, v / landing.slow);
  return v * s - 0.5 * landing.slow * s * s;
}

/** Your mark (m of jump, from the foul line), or null. `takeoffX` < 0 = behind the line. */
export function jumpMark({ takeoffX, v, stretchDelay = null }, cfg) {
  return flightPath({ takeoffX, v, stretchDelay }, cfg).mark;
}

const rand = (a, b, rng) => a + (b - a) * rng();

/**
 * One rival's jump, through the same physics as the player: a run-up with the
 * rival's tapping pace (AIController + Runner, built by `makeRunUp`), takeoff
 * some distance from the line (negative = over it: foul), a stretch after a
 * reaction delay. Returns { mark } or { foul: true }, with `how` (their speed,
 * takeoff and stretch: understudy.js acts it out for the replay).
 */
export function rivalJump(level, cfg, makeRunUp, rng = Math.random) {
  const v = makeRunUp(cfg.runway);
  const how = { v, x: -rand(...level.takeoffGap, rng), stretchDelay: null };
  if (how.x > 0) return { foul: true, how };
  how.stretchDelay = rand(...level.stretchDelay, rng);
  const mark = jumpMark({ takeoffX: how.x, v, stretchDelay: how.stretchDelay }, cfg);
  return mark == null ? { foul: true, how } : { mark, how };
}
