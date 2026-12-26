/**
 * Pole vault rules: the layout and the rivals' vaults. Pure logic (no DOM),
 * shared by the game and tools/simulate.mjs. The vault itself is physics, the
 * original's approach: events/vaultPhysics.js.
 *
 * - Run-up: the 100m's green targets and runner physics, carrying the pole.
 * - Plant zone: `zoneDistance` m before the plant the pads turn orange and
 *   blink. Strides stop and your speed holds; the pole comes down and a SPARK
 *   runs from your hands down the pole, reaching the tip as it plants.
 * - Press and HOLD both as the tip reaches the box. Earlier costs you
 *   (physics.press); later, you've stopped against the pole and swing from
 *   less (physics.late); not at all by `lateMiss` s after it and you've run
 *   through: no height. Let go before the plant and you bail out.
 * - While you hold, the bent pole throws you up and the spark climbs back up
 *   it. Let go as it reaches your hands: that's the best moment for this
 *   vault (bestRelease). Hold on and you come down with the pole: no height.
 * - Your height is the lowest your body is over the bar. Best of three counts.
 */
import { VaultSim, bestRelease } from './vaultPhysics.js';

/** Where the bar and the mat are, for the physics. */
export function vaultWorld(cfg) {
  return { barX: cfg.uprightX, matFrom: cfg.mat.from, matHeight: cfg.mat.height };
}

/** Where your hips are as the tip reaches the box (about: the physics decides), m from the box. */
export function plantX(cfg) {
  return -Math.sqrt(cfg.physics.pole.length ** 2 - cfg.pole.gripY ** 2);
}

/** Where the plant zone starts (m from the box): the physics takes over there. */
export function zoneX(cfg) {
  return plantX(cfg) - cfg.zoneDistance;
}

/** A new vault from the start of the zone at `v` m/s (body at `x0`, default the zone's start). */
export function newVault(cfg, v, x0 = zoneX(cfg)) {
  return new VaultSim(cfg.physics, { v, x0, world: vaultWorld(cfg) });
}

/**
 * A whole vault on its own, from the zone at `v`: the press `press` s from the
 * plant (negative: early) and the release `release` s from the best moment
 * (negative: early). Returns { mark (m, or null: no height), sim, best }.
 */
export function vaultWith(cfg, v, { press = 0, release = 0 } = {}) {
  const tick = cfg.physics.tick;
  const probe = newVault(cfg, v);
  while (probe.phase === 'approach' && probe.ticks < 600) probe.step();
  if (probe.plantTick == null) return { mark: null, sim: probe, best: null };
  const sim = newVault(cfg, v);
  sim.runTo(Math.max(0, probe.plantTick + Math.round(press / tick)));
  if (press > cfg.lateMiss || !sim.press()) return { mark: null, sim, best: null };
  const best = bestRelease(sim);
  if (!best) return { mark: null, sim: sim.runOut(), best: null };
  sim.runTo(Math.max(sim.ticks, best.tick + Math.round(release / tick)));
  sim.release();
  sim.runOut();
  return { mark: sim.mark, sim, best };
}

const rand = (a, b, rng) => a + (b - a) * rng();

/**
 * One rival's vault through the same physics as the player's: a run-up with
 * the rival's pace (`makeRunUp` returns the speed into the zone), a press
 * within ±`pressErr` s of the plant and a release within ±`releaseErr` s of the
 * best moment. Now and then they miss the plant: no height. `how` = their speed
 * and timing (understudy.js acts it out for the replay).
 */
export function rivalVault(level, cfg, makeRunUp, rng = Math.random) {
  const v = makeRunUp();
  if (rng() < level.missChance) return { fail: true, how: { v, press: null } }; // missed the plant
  const how = { v, press: rand(-level.pressErr, level.pressErr, rng), release: rand(-level.releaseErr, level.releaseErr, rng) };
  const { mark } = vaultWith(cfg, v, how);
  return mark == null ? { fail: true, how } : { mark, how };
}
