// The hurdles' new board: marks from the old rules stay stored and apart. No network. Run: node --test test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.fetch = (url) => assert.fail(`the real network was asked for ${url}`);
const kept = new Map();
globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
await import('./helpers/rig.mjs');
const { CONFIG } = await import('../src/config.js');
const { boardKey, boardOf } = await import('../src/events/boardKeys.js');
const store = await import('../src/core/storage.js');
const { merge, clean } = await import('../src/online/progressRules.js');
const { ranCourse } = await import('../src/events/hurdles110.js');
const { HEAD } = await import('../src/online/trace.js');

const EV = { id: 'hurdles110', lowerIsBetter: true };
const old = { mark: 11.33, at: 1, who: 'Joey', where: 'pro' };
const now = { mark: 12.49, at: 2, who: 'Joey', where: 'pro' };

test('on the phone: a new best, top list and ghost go under the new key, and the old ones stay', () => {
  assert.equal(boardKey('hurdles110'), 'hurdles110v2');
  assert.equal(boardOf('hurdles110v2'), 'hurdles110');
  kept.set('trackroyale.v1', JSON.stringify({ best: { hurdles110: 11.33 }, top: { hurdles110: [old] } }));
  assert.equal(store.getBest(EV.id), null, 'an old time is no longer your best');
  assert.equal(store.submitBest(EV.id, 12.49, true), true);
  store.addTopMark(EV.id, now, true);
  const d = JSON.parse(kept.get('trackroyale.v1'));
  assert.deepEqual(d.best, { hurdles110: 11.33, hurdles110v2: 12.49 });
  assert.deepEqual(d.top.hurdles110, [old]);
  assert.deepEqual(d.top.hurdles110v2.map((e) => e.mark), [12.49]);
  // The ghosts, wherever storage keeps them.
  store.setGhost(EV.id, { mark: 12.6 });
  const [key] = [...kept].find(([, v]) => v.includes('12.6'));
  kept.set(key, JSON.stringify({ hurdles110: { mark: 11.33 } }));
  store.saveGhostIfBetter(EV, { mark: 12.49 });
  assert.deepEqual(JSON.parse(kept.get(key)), { hurdles110: { mark: 11.33 }, hurdles110v2: { mark: 12.49 } });
});

test("in your account: a sync keeps the old top list, even from a phone that hasn't got it", () => {
  const p = (top) => clean({ beaten: {}, top, lineup: {}, lineupAt: 0 }, true);
  assert.deepEqual(merge(p({ hurdles110v2: [now] }), p({ hurdles110: [old] })).top, { hurdles110v2: [now], hurdles110: [old] });
});

test('a recording from the old 110 m course is not raced on this one', () => {
  const trace = (x) => ({ v: 1, kind: 'trace', ev: 'hurdles110', props: 1, mark: 12, f: [0, 12, 13].flatMap((t) => [t, t ? x + (t - 12) * 8 : 0, 0, ...Array(HEAD - 3 + 1).fill(0)]) });
  assert.equal(ranCourse(trace(119.5), CONFIG.hurdles110.distance), true);
  assert.equal(ranCourse(trace(109.5), CONFIG.hurdles110.distance), false);
});
