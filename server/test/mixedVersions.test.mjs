// A phone and a server from different versions, around the hurdles' new board (events/boardKeys.js
// postName). All in memory (phones.mjs). Run: npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { makePhone, makeServer, strays } from './phones.mjs';
import { boardKey, postName, readPostName } from '../../src/events/boardKeys.js';
import { BOARDS } from '../src/marks.js';

after(() => assert.deepEqual(strays, [], 'nothing asked for the real network'));

const NEW = 'leaderboards/hurdles110v2/runs/u1';
const OLD = 'leaderboards/hurdles110/runs/u1';
const names = (s) => s.paths().filter((p) => /^(leaderboards|ghosts)\//.test(p));
const trace = (mark, ev = 'hurdles110', props = 1) => ({ v: 1, kind: 'trace', ev, mark, athlete: null, props, f: '0,1,2,3' });
/** What a phone on 1.25.0 or before sends: the event's id. */
const oldPost = (s, board, mark, ghost = null) =>
  s.answer('https://track-royale-live.trackroyale.workers.dev/api/mark', { method: 'POST', headers: { Authorization: 'Bearer dev:u1:Kai' }, body: JSON.stringify({ action: 'post', board, mark, ghost }) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
/** A 1.25.0 server's answer to a board it hasn't heard of. */
const beforeV2 = (body) => (Object.hasOwn(BOARDS, body.board) ? null : Response.json({ error: 'bad-board' }, { status: 400 }));

test('old phone, new server: its hurdles time is refused and nothing is written on either board', async () => {
  const s = await makeServer();
  await s.set(OLD, { name: 'Kai', mark: 11.9, traced: true, v: 1 });
  const before = JSON.stringify([s.paths(), await s.read(OLD)]);
  for (const ghost of [trace(11.33), null]) assert.deepEqual(await oldPost(s, 'hurdles110', 11.33, ghost), { status: 409, error: 'old-version' });
  assert.equal(JSON.stringify([s.paths(), await s.read(OLD)]), before);
});

test("old phone, new server: a board that never restarted still takes its marks", async () => {
  const s = await makeServer();
  assert.equal((await oldPost(s, 'tournament', 5100)).improved, true);
  assert.deepEqual(names(s).filter((p) => p.startsWith('leaderboards')), ['leaderboards/tournament/runs/u1']);
});

test('the vault restarts the same way: an old phone is refused, a new vault lands on the new board, the old marks stay', async () => {
  const s = await makeServer();
  const was = 'leaderboards/polevaultv2/runs/u1';
  await s.set(was, { name: 'Kai', mark: 7.1, traced: true, v: 1 });
  assert.deepEqual(await oldPost(s, 'polevault', 7.2, trace(7.2, 'polevault', 9)), { status: 409, error: 'old-version' });
  assert.equal((await oldPost(s, 'polevaultv2', 7.2)).error, 'bad-board');
  const p = await makePhone(s);
  assert.equal(await p.finish('polevault', 6.1), 'Online leaderboard: #1');
  assert.equal((await s.read('leaderboards/polevaultv3/runs/u1')).mark, 6.1);
  assert.equal((await s.read(was)).mark, 7.1);
});

test('the long jump restarts the same way', async () => {
  const s = await makeServer();
  const was = 'leaderboards/longjump/runs/u1';
  await s.set(was, { name: 'Kai', mark: 10.3, traced: true, v: 1 });
  assert.deepEqual(await oldPost(s, 'longjump', 10.4, trace(10.4, 'longjump', 0)), { status: 409, error: 'old-version' });
  const p = await makePhone(s);
  assert.equal(await p.finish('longjump', 8.91), 'Online leaderboard: #1');
  assert.equal((await s.read('leaderboards/longjumpv2/runs/u1')).mark, 8.91);
  assert.equal((await s.read(was)).mark, 10.3);
});

test('the javelin restarts the same way', async () => {
  const s = await makeServer();
  const was = 'leaderboards/javelin/runs/u1';
  await s.set(was, { name: 'Kai', mark: 99.2, traced: true, v: 1 });
  assert.deepEqual(await oldPost(s, 'javelin', 99.4, trace(99.4, 'javelin', 3)), { status: 409, error: 'old-version' });
  const p = await makePhone(s);
  assert.equal(await p.finish('javelin', 92.7), 'Online leaderboard: #1');
  assert.equal((await s.read('leaderboards/javelinv2/runs/u1')).mark, 92.7);
  assert.equal((await s.read(was)).mark, 99.2);
});

test('new phone, new server: a new time goes on the new board with its ghost', async () => {
  const s = await makeServer();
  const p = await makePhone(s);
  assert.equal(await p.finish('hurdles110', 12.49), 'Online leaderboard: #1');
  assert.equal(p.posts[0].board, 'hurdles110v2');
  assert.equal((await s.read(NEW)).mark, 12.49);
  assert.deepEqual(names(s), ['ghosts/hurdles110v2/runs/u1', NEW]);
});

test('new phone, old server (mid-deploy): not filed on the old board; it waits on the phone and goes up later', async () => {
  const old = await makeServer({ handle: beforeV2 });
  const p = await makePhone(old);
  assert.match(await p.finish('hurdles110', 12.49), /goes up soon/);
  assert.deepEqual(names(old), [], 'nothing written');
  await p.menu(); // the server's still old: the best is kept, not cleared
  assert.equal(p.store.getBest('hurdles110'), 12.49);
  assert.ok(p.store.getGhost('hurdles110'));
  p.server = await makeServer();
  await p.menu();
  assert.equal((await p.server.read(NEW)).mark, 12.49);
  assert.ok(await p.server.read('ghosts/hurdles110v2/runs/u1'));
  assert.equal(p.store.getUnposted('hurdles110'), null);
  const n = p.posts.length;
  await p.menu();
  assert.equal(p.posts.length, n, 'once');
  assert.equal(p.store.getBest('hurdles110'), 12.49);
});

test("a waiting time that's no longer worth posting is dropped, and one refused for itself isn't tried for ever", async () => {
  const p = await makePhone(await makeServer({ handle: beforeV2 }));
  await p.finish('hurdles110', 12.49);
  p.server = await makeServer();
  await p.server.set(NEW, { name: 'Kai', mark: 12.1, v: 1 }); // a better one, from another phone
  await p.menu();
  assert.equal(p.store.getBest('hurdles110'), 12.1);
  assert.equal(p.store.getUnposted('hurdles110'), null);

  const q = await makePhone(await makeServer({ handle: beforeV2 }));
  await q.finish('hurdles110', 12.49);
  q.server = await makeServer({ handle: () => Response.json({ error: 'implausible' }, { status: 409 }) });
  await q.menu();
  assert.equal(q.store.getUnposted('hurdles110'), null);
  assert.equal(q.store.getBest('hurdles110'), null, 'as any best the board refuses');
});

test('new phone and server, the database rules not out yet: the time is kept both ends', async () => {
  const s = await makeServer({ readable: ['sprint100v2', 'longjump', 'hurdles110', 'polevaultv2', 'javelin', 'tournament', 'survival'] });
  const p = await makePhone(s);
  await p.finish('hurdles110', 12.49);
  assert.equal((await s.read(NEW)).mark, 12.49);
  await p.menu();
  assert.equal(p.store.getBest('hurdles110'), 12.49);
});

test("the phone's own old times are never sent to the new board", async () => {
  const s = await makeServer();
  const p = await makePhone(s);
  p.kept.set('trackroyale.v1', JSON.stringify({ best: { hurdles110: 11.33 }, top: { hurdles110: [{ mark: 11.33, at: 1, who: 'Joey', where: 'pro' }] } }));
  await p.menu();
  await p.syncProgress();
  assert.deepEqual(p.posts, []);
  assert.deepEqual(names(s), []);
  assert.deepEqual(Object.keys((await s.read('progress/u1')).top), ['hurdles110'], 'the account keeps them under the old key');
});

test('posted names: only a restarted board changes its name, and nothing reads as a board by accident', () => {
  assert.deepEqual(Object.keys(BOARDS).filter((id) => postName(id) !== id).sort(), ['hurdles110', 'javelin', 'longjump', 'polevault']);
  for (const id of Object.keys(BOARDS)) assert.deepEqual(readPostName(postName(id)), { id, old: false });
  assert.deepEqual(readPostName('hurdles110'), { id: 'hurdles110', old: true });
  for (const bad of ['sprint100v2', '__proto__', 'constructor', null, 7, {}]) {
    const { id, old } = readPostName(bad);
    assert.ok(!old && !(typeof id === 'string' && Object.hasOwn(BOARDS, id)), String(bad));
  }
  assert.equal(boardKey('hurdles110'), 'hurdles110v2');
});
