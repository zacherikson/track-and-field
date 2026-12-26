// The pole vault, the original's way (events/vaultPhysics.js, poleVault.js): heights and
// crashes against a tick-by-tick model of the original's rules, the lengths of its
// scripted demo vault against a recording of it, and the crash as the game plays it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { both } from './helpers/rig.mjs';
import * as S from './helpers/scenes.mjs';
import { CONFIG } from '../src/config.js';
import { VaultSim, FreePole, poleLength, polePose } from '../src/events/vaultPhysics.js';
import { vaultWorld } from '../src/events/poleVaultRules.js';

const cfg = CONFIG.poleVault;
const P = cfg.physics;
const near = (got, want, tol, msg) => assert.ok(Math.abs(got - want) <= tol, `${msg ?? ''}: ${got}, wanted ${want} within ${tol}`);
const start = (v, x0 = -20) => new VaultSim(P, { v, x0, world: vaultWorld(cfg) });
function plantOf(v, x0) {
  const s = start(v, x0);
  while (s.phase === 'approach') s.step();
  return s.plantTick;
}

// [m/s into the zone, the step it plants, press (steps from the plant), release (steps after both), cm; -1: no height]
const VAULTS = [
  [8, 61, 0, 24, 278], [8, 61, 0, 28, 312], [8, 61, 0, 32, 258], [8, 61, -3, 28, 291], [8, 61, 4, 26, 301], [8, 61, 10, 26, -1],
  [9, 54, 0, 24, 363], [9, 54, 0, 28, 395], [9, 54, 0, 32, 262], [9, 54, -3, 28, 342], [9, 54, 4, 26, 366], [9, 54, 10, 26, -1],
  [10, 49, 0, 24, 474], [10, 49, 0, 28, 471], [10, 49, 0, 32, 201], [10, 49, -3, 28, 432], [10, 49, 4, 26, 452], [10, 49, 10, 26, 260],
  [11, 44, 0, 24, 560], [11, 44, 0, 28, 562], [11, 44, 0, 32, 275], [11, 44, -3, 28, 483], [11, 44, 4, 26, 539], [11, 44, 10, 26, 100],
  [12, 41, 0, 24, 661], [12, 41, 0, 28, 498], [12, 41, 0, 32, 159], [12, 41, -3, 28, 580], [12, 41, 4, 26, 599], [12, 41, 10, 26, 590],
  // Let go long after the best moment, the pole nearly upright: its measured length jumps there, and
  // a millimetre's rounding decides which step. (Up to 86 cm out before the original's rounding.)
  [11.328125, 43, 0, 32, 271], [11.328125, 43, 0, 33, 202], [11.328125, 43, 0, 34, 120], [10.205078125, 48, 0, 33, 174],
];

test("a vault comes to the original's height: any speed, early, late, good and bad releases", () => {
  for (const [v, plant, press, release, cm] of VAULTS) {
    assert.equal(plantOf(v), plant, `${v} m/s plants`);
    const s = start(v);
    s.runTo(plant + press);
    s.press();
    s.runTo(plant + Math.max(0, press) + release);
    s.release();
    const { mark } = s.runOut();
    if (cm < 0) assert.equal(mark, null, `${v} m/s ${press} ${release}`);
    else near(mark * 100, cm, 3, `${v} m/s ${press} ${release}`);
  }
});

test("planted half a second early or more and held, you're thrown off when the original throws you", () => {
  for (const [v, early, after] of [[7.8125, 16, 12], [7.8125, 24, 11], [7.8125, 32, 11], [9, 16, 12], [9, 24, 11], [9, 32, 12], [10, 24, 12], [10, 32, 12]]) {
    const s = start(v);
    s.runTo(plantOf(v) - early);
    s.press();
    while (s.phase === 'approach' || s.onPole) s.step();
    near(s.ticks - 1 - s.plantTick, after, 1, `${v} m/s, ${early} steps early`);
    assert.equal(s.runOut().mark, null);
  }
});

test("the original's scripted demo, as recorded: zone, swing and flight take as long", () => {
  // Read off a recording (60 fps) in the original's 32 ms steps: 1.38 s, 0.97 s, 1.35 s. Its speed isn't
  // shown: 10.9-11.2 m/s from its script. It presses a step before the box and lets go as your hands stop rising.
  // Nor is where in its first step the zone starts, so that's swept too.
  let best = Infinity;
  for (let v = 10.88; v <= 11.19; v += 0.02) {
    for (let into = 0; into < 1; into += 0.1) {
      const x0 = -20 + v * P.tick * into;
      const plant = plantOf(v, x0);
      const s = start(v, x0);
      s.runTo(plant - 1);
      s.press();
      while (s.phase === 'approach' || s.poleTicks < 6 || s.hands.vy > P.gravity * P.tick) s.step();
      const swing = s.ticks - plant + 1;
      s.release();
      const off = s.ticks;
      s.runOut();
      best = Math.min(best, Math.max(Math.abs(plant - 43.2), Math.abs(swing - 30.2), Math.abs(s.ticks - off - 42.2)));
    }
  }
  assert.ok(best <= 1, `within ${best} steps`);
});

test('the pole is measured the quick way: up to 3% short leaning, a little long near level, never far out', () => {
  near(poleLength(3, 3) / Math.hypot(3, 3), 0.972, 0.001);
  for (let a = 0; a < 1.58; a += 0.02) near(poleLength(5 * Math.cos(a), -5 * Math.sin(a)) / 5, 1, 0.045, `at ${a}`);
});

test('the pose on the pole follows your height: slung back low, a handstand at the top, curling back up as you sink', () => {
  assert.equal(polePose(1.71875), 0);
  assert.equal(polePose(5), 1);
  for (let y = 1.75; y < 4.9; y += 0.1) assert.ok(polePose(y + 0.05) > polePose(y));
  assert.ok(polePose(0.8) > polePose(1.5));
});

test('a pole nobody holds falls and comes to rest on the runway, still a pole long', () => {
  const s = start(11);
  s.runTo(plantOf(11));
  s.press();
  s.runTo(plantOf(11) + 28);
  const { top, tip } = new FreePole(P, s, 40).at(400);
  assert.ok(top.y < 0.15 && tip.y < 0.15, `${top.y}, ${tip.y}`);
  near(Math.hypot(top.x - tip.x, top.y - tip.y), P.pole.length, 0.35);
});

/** Every joint of a pose, for telling a jump from a movement (whole turns don't count). */
const joints = (p) => {
  const m = p.flip ? -1 : 1;
  return [m * p.lean, ...p.legs.flatMap((l) => [m * l.thigh, m * l.shin]), ...p.arms.flatMap((a) => [m * a.upper, m * a.fore])];
};
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('pressed a second early, as recorded: a lunge in, slung under the pole, thrown off, over and up again; no height', () => {
  const at = S.plantOffset({ v: 7.9 });
  const { sc, rig, z } = S.poleVaultAt({ v: 7.9 });
  both(rig, z + at - 1.02, null);
  rig.runTo(z + at - 0.6);
  const lunge = sc.poseFor();
  assert.ok(lunge.legs[0].thigh > 1.2 && Math.abs(lunge.arms[0].upper) > 2.5, 'front knee up, hands overhead');
  assert.ok(sc.simAt('tip', sc.now).y < 0.2, 'the pole is down');
  rig.runUntil(() => sc.state === 'balk', 3);
  near(sc.now - sc.plantT, 0.375, 0.06, 's from the plant to coming off (0.35 recorded)');
  assert.equal(sc.failWhy, 'planted too early');
  const off = sc.now;
  let last = null;
  let worst = 0;
  let onBack = null;
  while (sc.state === 'balk' && sc.now < off + 5) {
    const pose = sc.poseFor();
    if (last) joints(pose).forEach((a, i) => (worst = Math.max(worst, turn(a, joints(last)[i]))));
    last = pose;
    if (onBack == null && pose.lean < -1.3 && pose.lean > -1.8) onBack = sc.now - off;
    assert.ok(Number.isFinite(sc.hip.x) && Number.isFinite(sc.hip.y) && sc.balkFall.feet >= 0);
    rig.step();
  }
  near(onBack, 0.44, 0.12, 's to landing on your back (about 0.45 recorded)');
  assert.ok(worst < 0.5, `a joint jumped ${worst} rad in a step`);
  assert.equal(sc.state, 'mark');
  assert.deepEqual(sc.mark, { fail: true });
  assert.ok(sc.hip.x < cfg.mat.from, 'on the runway');
  assert.equal(sc.poseFor().flip ?? false, false, 'on your feet, facing the bar');
});

test('no joint jumps anywhere in a vault, high or low, or hung on to', () => {
  for (const hold of [0.45, 0.7, 0.85, 1, 1.3, null]) {
    const { sc, rig, z } = S.poleVaultAt({ v: 10.5 });
    const at = S.plantOffset({ v: 10.5 });
    both(rig, z + at - 0.01, hold);
    rig.runUntil(() => sc.state === 'vault' && sc.now > sc.plantShownT + 0.2, 5);
    let last = null;
    let worst = [0];
    const end = sc.now + 8;
    while (!['landed', 'mark'].includes(sc.state) && sc.now < end) {
      const pose = sc.poseFor();
      sc.lastPose = pose; // as render() keeps it
      if (last) joints(pose).forEach((a, i) => { const d = turn(a, joints(last)[i]); if (d > worst[0]) worst = [d, i, sc.state, sc.now - sc.plantT]; });
      last = pose;
      rig.step();
    }
    assert.ok(sc.now < end, `held ${hold}: it ends`);
    assert.ok(worst[0] < 0.6, `held ${hold}: ${worst}`);
  }
});
