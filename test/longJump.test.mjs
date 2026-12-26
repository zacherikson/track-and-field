// The long jump's physics (src/events/longJumpRules.js). The marks come from
// a separate model of the original's rules, in its whole units. Run: node --test test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { flightPath, jumpMark, landingSlide } from '../src/events/longJumpRules.js';

const LJ = CONFIG.longJump;
const T = LJ.jump.tick;
const jump = (v, opts = {}) => flightPath({ takeoffX: 0, v, ...opts }, LJ);
const speed = (units) => units / 2048; // the original's speed units

test('marks: by run-up speed, for no stretch, one right at the top, and ones 4 and 8 ticks late', () => {
  const want = {
    16000: [3.54, 6.61, 5.45, 4.54],
    20000: [4.47, 7.94, 6.82, 5.67],
    23000: [5.27, 8.97, 7.94, 6.82],
    25600: [5.97, 10.15, 8.88, 7.84],
  };
  for (const [u, marks] of Object.entries(want)) {
    const got = [null, 0, 4 * T, 8 * T].map((stretchDelay) => jumpMark({ takeoffX: 0, v: speed(+u), stretchDelay }, LJ));
    assert.deepEqual(got, marks, `${u}`);
  }
});

test('the later the stretch, the shorter; a perfect one is 100%, and past the landing there is none', () => {
  let last = Infinity;
  for (let n = 0; n < 16; n++) {
    const p = jump(11, { stretchDelay: n * T });
    assert.ok(p.mark < last, `${n} ticks late: ${p.mark}`);
    assert.ok(p.k <= 1 && p.k >= 0);
    assert.equal(p.collapse, false);
    if (n === 0) assert.equal(p.k, 1);
    last = p.mark;
  }
  assert.ok(last > jump(11).mark);
});

test('stretching on the way up is worse than not at all, and the sooner the worse', () => {
  const none = jump(11);
  const late = jump(11, { early: none.apex - T });
  const soon = jump(11, { early: 0.1 });
  assert.ok(late.early && late.collapse && late.k === 0 && late.stretchAt == null);
  assert.ok(soon.mark < late.mark && late.mark < none.mark, `${soon.mark} ${late.mark} ${none.mark}`);
});

test('measured from the line: taking off early costs its distance in jump metres; short of the line is no mark', () => {
  const near = jump(11, { stretchDelay: 0 });
  const far = flightPath({ takeoffX: -1.625, v: 11, stretchDelay: 0 }, LJ);
  assert.ok(Math.abs(near.mark - far.mark - 1) < 0.011, `${near.mark} ${far.mark}`);
  assert.equal(flightPath({ takeoffX: -12, v: 7.8 }, LJ).mark, null);
});

test('the path starts at the takeoff, comes down on the ground where the mark is, and never jumps', () => {
  const p = flightPath({ takeoffX: -0.2, v: 11.4, stretchDelay: 0.1 }, LJ);
  assert.ok(Math.abs(p.at(0).x + 0.2) < 1e-4);
  assert.equal(p.at(p.time).y, 0);
  assert.equal(p.at(p.time).x, p.landX);
  assert.ok(Math.abs(p.landX / LJ.metre - p.mark) < 0.01);
  for (let t = 0; t < p.time; t += 1 / 120) {
    const [a, b] = [p.at(t), p.at(t + 1 / 120)];
    assert.ok(a.y >= 0 && b.x > a.x && b.x - a.x < 0.1 && Math.abs(b.y - a.y) < 0.1, `at ${t}`);
  }
});

test('the slide through the sand is only for show, and stops', () => {
  for (const p of [jump(11), jump(11, { stretchDelay: 0 })]) {
    assert.equal(landingSlide(p, LJ.landing, 0), 0);
    const all = landingSlide(p, LJ.landing);
    assert.ok(all > 1 && all < 3, `${all}`);
    assert.equal(landingSlide(p, LJ.landing, 5), all);
  }
});
