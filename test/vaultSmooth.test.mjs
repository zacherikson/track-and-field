// The vault's physics steps 32 times a second; the screen draws 60 or 120. The
// vaulter and the pole have to move smoothly in between: drawn only where the
// steps land, they shake back and forth against the camera (as they did up to 1.28.0).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { both, countingCtx } from './helpers/rig.mjs';
import * as S from './helpers/scenes.mjs';
import { FreePole } from '../src/events/vaultPhysics.js';
import { CONFIG } from '../src/config.js';

/** Draws a whole vault every `every` steps; where the body, the pole's ends and the lower arm are on screen, frame by frame. */
function frames({ v = 10, press = 0, hold = 0.95, every }) {
  const { sc, rig, z } = S.poleVaultAt({ v });
  sc.camera.snapTo(sc.runner.x + 4);
  if (press != null) both(rig, sc.plantDueT + press, hold);
  const ctx = countingCtx();
  const view = rig.game.view;
  const out = [];
  while (sc.state !== 'landed' && sc.state !== 'mark' && rig.time < z + 6) {
    for (let i = 0; i < every; i++) rig.step();
    sc.render(ctx, view);
    const p = sc.poleDrawn;
    out.push({
      state: sc.state,
      body: sc.track.toScreen(sc.camera, view, sc.hip.x, 1).x,
      topX: p?.a.x, topY: p?.a.y, tipX: p?.b.x, tipY: p?.b.y,
      arm: (sc.lastPose.arms[1].upper * 180) / Math.PI,
    });
  }
  return out;
}

/** How many frames in `state` move `key` one way and straight back (by over `least` px or degrees). */
function shakes(list, state, key, least = 0.75) {
  let n = 0;
  for (let i = 3; i < list.length; i++) {
    const w = list.slice(i - 3, i + 1);
    if (w.some((f) => f.state !== state || f[key] == null)) continue;
    const a = w[2][key] - 2 * w[1][key] + w[0][key];
    const b = w[3][key] - 2 * w[2][key] + w[1][key];
    if (a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) > least) n++;
  }
  return n;
}

for (const [name, o] of Object.entries({
  'a clean vault': {},
  'a fast one': { v: 12.3 },
  'pressed early': { press: -0.2, hold: 1.1 },
  'pressed late': { press: 0.2, hold: 0.7 },
  'never pressed': { press: null },
})) {
  test(`pole vault: the vaulter and the pole don't shake (${name})`, () => {
    for (const every of [1, 2]) {
      const list = frames({ ...o, every });
      for (const state of ['run', 'vault', 'fly', 'balk']) {
        for (const key of ['body', 'topX', 'topY', 'tipX', 'tipY', 'arm']) {
          // A few single jolts are real (the plant, letting go, the pole bouncing); shaking is dozens.
          const n = shakes(list, state, key);
          assert.ok(n <= 9, `${state} ${key}: back and forth ${n} times, ${120 / every} frames a second`);
        }
      }
    }
  });
}

test('pole vault: the dropped pole moves between its steps too', () => {
  const P = CONFIG.poleVault.physics;
  const end = (y) => ({ x: 0, y, vx: 1, vy: 0 });
  const pole = new FreePole(P, { hands: end(5), tip: { ...end(0), vx: 0 } });
  const [a, b, c] = [4, 4.5, 5].map((k) => pole.at(k).top);
  assert.ok(Math.abs(b.x - (a.x + c.x) / 2) < 1e-9 && b.x !== a.x && b.x !== c.x, `${a.x} ${b.x} ${c.x}`);
});
