// The running model (athletes/runner.js): the original's rules. Run: node --test test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { Runner } from '../src/athletes/runner.js';
import { boardKey, boardOf } from '../src/events/boardKeys.js';
import { isReplayable } from '../src/online/ghost.js';
import { merge } from '../src/online/progressRules.js';
import { VaultSim } from '../src/events/vaultPhysics.js';
import { vaultWorld } from '../src/events/poleVaultRules.js';

const S = CONFIG.loop.fixedStep;
const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, wanted ${b}`);

/** Taps every `gap` s from 0.25 s, wrong at `wrong` (tap numbers), for `T` s or to the line; `leanAt` m before it. */
function run({ gap, wrong = [], T = 30, leanAt = null, last = Infinity, robot = false }) {
  const r = new Runner(undefined, undefined, -CONFIG.dip.torsoLead); // the chest on the line
  r.mashable = !robot;
  r.go(0);
  let k = 0;
  const v = [];
  for (let n = 0; n * S < T; n++) {
    const t = n * S;
    while (k < last && 0.25 + k * gap < t + S) {
      if (wrong.includes(k)) r.stumble(CONFIG.sprint100.targets.missGap, 0.25 + k * gap);
      else r.stride(0.25 + k * gap);
      k++;
    }
    if (100 - r.front <= 20) r.carry();
    if (leanAt != null && r.mode === 'carry' && 100 - r.front <= leanAt) r.lean();
    r.update(S, t);
    v.push(r.v);
    const c = r.crossing(100, t, S);
    if (c != null) return { r, v, time: c };
  }
  return { r, v, time: null };
}

test('race times match a tick-by-tick model of the original', () => {
  for (const [opts, time] of [
    [{ gap: 10 / 32 }, 9.508], [{ gap: 8 / 32 }, 9.086], [{ gap: 6 / 32 }, 8.649], [{ gap: 5 / 32 }, 8.44],
    [{ gap: 4 / 32 }, 12.82], [{ gap: 8 / 32, wrong: [12, 20] }, 9.359],
    [{ gap: 6 / 32, leanAt: 6.25 }, 8.583], [{ gap: 6 / 32, leanAt: 12 }, 8.665], [{ gap: 6 / 32, leanAt: 3 }, 8.621],
  ]) near(run(opts).time, time, 0.03, JSON.stringify(opts));
});

test('you stand until your first tap, then jump to about 8.4 m/s, and never run slower than 7.8', () => {
  const { v } = run({ gap: 0.25, T: 6, last: 1 });
  assert.equal(v[0], 0);
  near(Math.max(...v), 8.43, 0.02, 'first tap');
  near(v.at(-1), CONFIG.runner.baseSpeed, 1e-6, 'after a long pause');
});

test('a wrong tap costs about 1.5 m/s at once, most of it back in four taps and all by the tenth', () => {
  const clean = run({ gap: 0.2, T: 6 }).v;
  const { v } = run({ gap: 0.2, wrong: [15], T: 6 });
  const at = (s) => Math.round(s / S);
  const drop = (s) => clean[at(s)] - v[at(s)];
  near(drop(3.27), 1.57, 0.05, 'at once');
  near(drop(4.2), 0.18, 0.02, 'after four taps');
  assert.ok(drop(5.9) < 0.05, `after a dozen ${drop(5.9)}`);
});

test('mashing drops you to your slowest until you pause; computer runners are let off', () => {
  const m = run({ gap: 0.1, T: 2.5 });
  assert.ok(m.r.mashing);
  near(m.r.v, CONFIG.runner.baseSpeed, 1e-6, 'mashing');
  assert.ok(run({ gap: 0.1, T: 2.5, robot: true }).r.v > 12);
  for (let t = 2.5; t < 4; t += S) m.r.update(S, t);
  assert.equal(m.r.mashing, false);
});

test('a lean is best 6.25 m out, at any speed, and too early is worse than none', () => {
  for (const gap of [0.2, 0.4]) {
    const none = run({ gap }).time;
    const at = (leanAt) => run({ gap, leanAt }).time;
    const best = at(6.25);
    assert.ok(best < none - 0.05);
    assert.ok(best <= at(5) && best <= at(7.5));
    assert.ok(at(16) > none);
  }
});

test("the 100m's board starts over under a new key; its old runs aren't replayed", () => {
  assert.equal(boardKey('sprint100'), 'sprint100v2');
  assert.equal(boardOf('sprint100v2'), 'sprint100');
  assert.equal(boardKey('javelin'), 'javelin');
  assert.equal(boardOf('javelin'), 'javelin');
  assert.equal(boardKey('polevault'), 'polevaultv2');
  const old = { v: 1, mark: 9, off: 0, step: S, distance: 100, startX: 0, prompt: 20, runner: { ...CONFIG.runner }, dip: { ...CONFIG.dip }, ev: [] };
  assert.equal(isReplayable(old, CONFIG), false);
  assert.equal(isReplayable({ ...old, v: 2 }, CONFIG), true);
  assert.equal(isReplayable({ ...old, v: 2, runner: { ...CONFIG.runner, gaps: 1e9 } }, CONFIG), false);
});

test('a restarted field board still keeps its highest marks when progress is merged; the races their lowest', () => {
  const p = (top) => ({ beaten: {}, top, lineup: {}, character: null, lineupAt: 0 });
  const list = (...marks) => marks.map((mark, at) => ({ mark, at: at + 1, who: null, where: null }));
  const a = p({ [boardKey('polevault')]: list(6.1), [boardKey('sprint100')]: list(9.1) });
  const b = p({ [boardKey('polevault')]: list(6.8, 5), [boardKey('sprint100')]: list(8.9, 10) });
  const { top } = merge(a, b);
  assert.deepEqual(top[boardKey('polevault')].map((e) => e.mark), [6.8, 6.1, 5]);
  assert.deepEqual(top[boardKey('sprint100')].map((e) => e.mark), [8.9, 9.1, 10]);
});

test("a clean vault at the original's speeds comes to the original's height", () => {
  for (const [v, mark] of [[8, 3.26], [10, 5.08], [11.7, 6.55], [12.56, 7.25]]) {
    const cfg = CONFIG.poleVault;
    const start = { v, x0: -20, world: vaultWorld(cfg) };
    const probe = new VaultSim(cfg.physics, start);
    while (probe.phase === 'approach') probe.step();
    const s = new VaultSim(cfg.physics, start);
    s.runTo(probe.plantTick);
    s.press();
    s.runTo(probe.plantTick + 26);
    s.release();
    near(s.runOut().mark, mark, mark * 0.025, `${v} m/s`);
  }
});
