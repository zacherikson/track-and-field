// The long jump's sand (src/render/sand.js and the landing in longJump.js). Looks only. Run: node --test test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/config.js';
import { SandSpray, drawDug } from '../src/render/sand.js';
import { landingSlide } from '../src/events/longJumpRules.js';
import { both } from './helpers/rig.mjs';
import * as S from './helpers/scenes.mjs';

/** Jump `at` s into the zone (no stretch unless `stretch`), to the end of the landing. */
function land(at, stretch) {
  const { sc, rig, z } = S.longJump();
  both(rig, z + at, 0.08);
  rig.runUntil(() => sc.jump != null, 3);
  if (stretch) both(rig, sc.jump.apexT + 0.03, 0.08, { id: 3 });
  rig.runUntil(() => sc.state === 'landed', 5);
  let most = 0;
  rig.runUntil(() => {
    most = Math.max(most, sc.sand.grains.length);
    return sc.state === 'mark';
  }, 5);
  return { sc, most, dug: sc.track.marks[0] };
}

test('grains go up, come down inside the pit and stay there', () => {
  const sand = new SandSpray();
  sand.burst(10, 100);
  assert.equal(sand.grains.length, 100);
  for (let i = 0; i < 240; i++) sand.update(1 / 120);
  assert.equal(sand.grains.length, 0);
  assert.equal(sand.specks.length, 100);
  for (const s of sand.specks) assert.ok(s.z >= 0.16 && s.z <= 0.84, `${s.z}`);
  for (let i = 0; i < 50; i++) sand.burst(10, 100);
  assert.ok(sand.grains.length <= 420, 'never more than a phone can draw');
});

test('a landing digs from where you came down to where you slid, throws sand, and leaves the mark alone', () => {
  for (const stretch of [true, false]) {
    const { sc, most, dug } = land(1.3, stretch);
    const j = sc.jump;
    assert.equal(sc.mark.mark, j.path.mark);
    assert.equal(dug.x, j.path.landX);
    assert.ok(dug.x1 >= j.path.landX + landingSlide(j.path, CONFIG.longJump.landing), `${dug.x1}`);
    assert.equal(!!dug.face, !stretch, 'face down only if you crumple');
    assert.ok(most > 60, `${most} grains`);
    assert.equal(sc.sand.grains.length, 0, 'all down before the banner');
  }
});

test('down short of the pit: no sand to throw', () => {
  const { sc, most } = land(0.5, false); // about 11 m out: down before the line
  assert.equal(sc.mark.foul, true);
  assert.equal(most, 0);
});

test('a new round starts on raked sand', () => {
  const { sc } = land(1.3, true);
  sc.startRound();
  assert.deepEqual([sc.track.marks, sc.track.specks, sc.sand.grains], [[], [], []]);
});

test('the dent starts on the mark: its near edge hides under the line drawn there', () => {
  const HALF_LINE = 0.045; // m (runway.js drawLines)
  for (const face of [null, [10.3, 11.6]]) {
    const xs = [];
    const ctx = new Proxy({}, { get: () => () => {}, set: () => true });
    drawDug(ctx, (x) => (xs.push(x), { x, y: 0 }), { from: 5, to: 20 }, { x: 10, x1: 11, face }, '#e8d8a8');
    const near = Math.min(...xs);
    assert.ok(near <= 10 && near > 10 - HALF_LINE, `${near}`);
  }
});
