// The javelin's physics (src/events/javelinRules.js). The marks come from
// a separate model of the original's rules, in its whole units. Run: node --test test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { angleAt, sparkAt, tipTime, flightPath, throwMark, rivalThrow } from '../src/events/javelinRules.js';

const JV = CONFIG.javelin;
const T = JV.tick;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('marks from the line, by running speed and hold (0, 16, 30, 34, 48 and 67 ticks)', () => {
  const want = {
    9: [47.41, 55.45, 57.91, 57.5, 52.45, 39.38],
    10: [57.14, 67.18, 70.54, 70.24, 64.62, 49.48],
    11: [67.72, 80.07, 84.43, 84.17, 77.98, 60.52],
    12: [79.27, 94.1, 99.54, 99.36, 92.48, 72.42],
    12.5: [85.44, 101.53, 107.55, 107.38, 100.17, 78.72],
  };
  for (const [v, marks] of Object.entries(want)) {
    const got = [0, 16, 30, 34, 48, 67].map((n) => throwMark({ releaseX: 0, v: +v, held: n * T }, JV));
    assert.deepEqual(got, marks, `${v} m/s`);
  }
});

test('the spark goes from the tail to the tip and back, and starts again', () => {
  near(tipTime(JV), 1.0667, 1e-3, 'at the tip');
  near(sparkAt(0, JV), 0, 1e-9, 'start');
  near(sparkAt(tipTime(JV), JV), 1, 1e-9, 'tip');
  near(sparkAt(1.5 * tipTime(JV), JV), 0.5, 1e-9, 'half way back');
  near(angleAt(tipTime(JV), JV), 45, 1e-9, 'the nose at the tip');
  near(sparkAt(2.5 * tipTime(JV), JV), 0.5, 1e-9, 'round again');
});

test('letting go at the tip is within half a metre of the best; well before or after costs more and more', () => {
  for (const v of [9, 10, 11, 12, 13]) {
    const at = (held) => throwMark({ releaseX: 0, v, held }, JV);
    const best = Math.max(...Array.from({ length: 68 }, (_, n) => at(n * T)));
    assert.ok(best - at(tipTime(JV)) < 0.5, `${v} m/s: ${at(tipTime(JV))} of ${best}`);
    for (const dir of [-1, 1]) {
      let last = at(tipTime(JV) + dir * 0.3);
      for (const off of [0.5, 0.7, 0.9]) {
        const m = at(tipTime(JV) + dir * off);
        assert.ok(m < last, `${v} m/s, ${dir * off} s off: ${m}`);
        last = m;
      }
    }
  }
});

test('faster is further, and ground given up before the line comes off in throw metres', () => {
  let last = 0;
  for (let v = 7; v <= 14; v += 0.5) {
    const m = throwMark({ releaseX: 0, v, held: 1 }, JV);
    assert.ok(m > last);
    last = m;
  }
  near(throwMark({ releaseX: 0, v: 11, held: 1 }, JV) - throwMark({ releaseX: -JV.metre * 2, v: 11, held: 1 }, JV), 2, 0.011, '2 m');
});

test('over the line is no mark', () => {
  assert.equal(throwMark({ releaseX: 0.01, v: 11, held: 1 }, JV), null);
  assert.ok(throwMark({ releaseX: -0.01, v: 11, held: 1 }, JV) > 80);
  assert.deepEqual(rivalThrow({ gap: [-1, -0.5], holdErr: 0 }, JV, () => 11), { foul: true });
});

test('the flight: from the hand, smoothly, nose over, into the ground tip first where the mark is', () => {
  for (const [v, held] of [[8, 0.2], [11, 1.07], [12.3, 1], [12, 2]]) {
    const p = flightPath({ releaseX: -1, v, held }, JV);
    let a = p.at(0);
    assert.ok(a.x > -1 && a.x <= 0.01 && a.y >= 2 && a.y <= 3.01, `starts at ${a.x}, ${a.y}`);
    for (let t = 1 / 120; t <= p.time; t += 1 / 120) {
      const b = p.at(t);
      assert.ok(b.y >= 0 && b.x - a.x > -0.05 && b.x - a.x < 0.6 && Math.abs(b.y - a.y) < 0.6, `at ${t}`);
      a = b;
    }
    const end = p.at(p.time);
    assert.equal(end.y, 0);
    assert.equal(end.x, p.landX);
    assert.ok(end.ang < 0, 'nose down');
    near(p.landX / JV.metre, p.mark, 0.011, 'the mark');
  }
});
