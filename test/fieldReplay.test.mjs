// The round's replay in the field events (src/events/fieldReplay.js, replayRules.js, understudy.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, countingCtx, down, LX } from './helpers/rig.mjs';
const { CONFIG } = await import('../src/config.js');
const { setCampaign } = await import('../src/core/storage.js');
const { EVENTS } = await import('../src/events/registry.js');
const { LongJump } = await import('../src/events/longJump.js');
const { PoleVault } = await import('../src/events/poleVault.js');
const { Javelin } = await import('../src/events/javelin.js');
const { Understudy } = await import('../src/events/understudy.js');
const { lineUp } = await import('../src/events/replayRules.js');
const { serverNow } = await import('../src/online/live.js');

const SCENES = [['longjump', LongJump], ['polevault', PoleVault], ['javelin', Javelin]];
const evOf = (id) => EVENTS.find((e) => e.id === id);

/** An event at its first round, with five computer rivals (or live, or none), its frames recorded as it's played. */
function start([id, Scene], { level = 'pro', live = null } = {}) {
  setCampaign(level);
  const sc = new Scene(evOf(id));
  if (live) sc.live = live;
  const rig = makeRig(sc);
  sc.enter();
  const ctx = countingCtx();
  let n = 0;
  const until = (f, max) => rig.runUntil(() => (n++ % 4 === 0 && sc.render(ctx, rig.game.view), f()), max);
  return { sc, rig, until };
}

/** Runs through without a jump, throw or vault: no mark. */
function runThrough({ sc, until }) {
  sc.setState('run');
  sc.runner.v = 10;
  sc.runner.x = -26;
  until(() => ['replay', 'mark'].includes(sc.state) || sc.after, 12);
}

const all = (g) => {
  let r;
  do r = g.next();
  while (!r.done);
  return r.value;
};

for (const [id, Scene] of SCENES) {
  test(`${id}: a rival's attempt, acted out, ends in exactly their mark`, () => {
    for (const level of ['highschool', 'collegiate', 'pro']) {
      const { sc } = start([id, Scene], { level });
      const u = new Understudy(sc);
      for (let i = 0; i < 25; i++) {
        const rv = sc.rivals[i % 5];
        const r = sc.rivalTry(rv);
        const { data, mark } = all(u.record(r.how, rv.colors, sc.replaySpec.from + 21));
        assert.equal(mark, r.mark ?? null, JSON.stringify(r.how));
        assert.ok(data.f.length > 0);
      }
    }
    setCampaign(null);
  });

  test(`${id}: after each round everyone goes again, the best last, then the marks`, () => {
    const g = start([id, Scene]);
    const { sc, until } = g;
    for (let round = 1; round <= sc.cfg.rounds; round++) {
      assert.equal(sc.round, round);
      runThrough(g);
      assert.equal(sc.state, 'replay');
      const { list } = sc.replay;
      assert.equal(list.length, 6);
      assert.ok(list.some((e) => e.isPlayer && e.mark == null), 'your no mark is in it');
      for (let i = 1; i < 6; i++) {
        assert.ok((list[i].mark ?? -1) >= (list[i - 1].mark ?? -1));
        assert.ok(list[i].shownAt > list[i - 1].shownAt);
      }
      assert.ok(sc.replay.length < 10.4, `${sc.replay.length} s`); // it has to fit between live rounds too
      until(() => sc.state !== 'replay' || sc.after, 12);
      assert.ok(list.every((e) => e.landed));
      const best = Math.max(...sc.rivals.map((r) => sc.best(r)));
      assert.equal(sc.lines.best, best > 0 ? best : null);
      for (const r of sc.rivals) assert.equal(r.jumps.length, round);
      if (round < sc.cfg.rounds) {
        assert.equal(sc.state, 'mark');
        sc.next();
      }
    }
    if (!sc.after) sc.next(); // the vault's marks come up first
    until(() => sc.after, 5);
    assert.ok(sc.after, 'the late hits follow the last one');
    setCampaign(null);
  });

  test(`${id}: a tap skips it; none in Training`, () => {
    const g = start([id, Scene]);
    runThrough(g);
    const { sc, rig, until } = g;
    rig.at(rig.time + 0.1, down(1, LX));
    until(() => rig.time - sc.stateT > 0.2, 1);
    assert.equal(sc.state, 'replay', 'not the tap that ended your attempt');
    rig.at(rig.time + 0.5, down(2, LX));
    until(() => sc.state !== 'replay', 1);
    assert.equal(sc.state, 'mark');
    assert.equal(sc.round, 1);
    const solo = start([id, Scene], { level: null });
    runThrough(solo);
    assert.equal(solo.sc.state, 'mark');
    setCampaign(null);
  });

  test(`${id}: live, it plays in the wait for the next round, if there's time`, () => {
    for (const [lead, plays] of [[60000, true], [3000, false], [null, false]]) {
      const other = { uid: 'b', name: 'Bea', athlete: 'juno' };
      let next = null;
      let first = null;
      const live = {
        name: 'Al', uid: 'a', others: [other], docs: new Map(), seedOf: (s) => s,
        stage: (ev, r = 0) => `0-${ev}${r ? `-${r}` : ''}`,
        startOf: (s) => (s.endsWith('-1') ? first ?? (first = serverNow() - 1) : next),
        listen: () => () => {}, send() {}, begin() {}, result() {}, ready() {}, flush() {}, waitingFor: () => [], left: () => false,
      };
      const g = start([id, Scene], { live });
      const { sc, rig, until } = g;
      rig.step();
      runThrough(g);
      assert.equal(sc.state, 'mark', 'your mark first');
      sc.rivals[0].jumps = [{ mark: 5 }];
      sc.rivals[0].trace.data = sc.ghost.tracer.data(null);
      if (lead != null) next = serverNow() + lead;
      until(() => sc.state === 'replay', 2.5);
      assert.equal(sc.state, plays ? 'replay' : 'mark');
      if (!plays) continue;
      assert.deepEqual(sc.replay.list.map((e) => e.name), ['YOU', 'Bea']);
      until(() => sc.state !== 'replay', 12);
      assert.equal(sc.state, 'mark');
      until(() => false, 2);
      assert.equal(sc.state, 'mark', 'once only');
      // The next round starting cuts it short, if it ever has to.
      sc.replay.shown = false;
      assert.ok(sc.replay.begin(sc.now));
      sc.setState('replay');
      next = serverNow() - 1;
      rig.step();
      assert.equal(sc.state, 'ready');
      assert.equal(sc.round, 2);
      assert.equal(sc.replay.on, false);
      assert.equal(sc.lines.best, 5);
    }
    setCampaign(null);
  });
}

test('the order: worst to best, fouls first, 4 m apart (closer when there are many)', () => {
  const run = (v) => {
    const f = [];
    for (let i = 0; i < 200; i++) f.push(i / 30, -40 + (v * i) / 30, 0, ...new Array(14).fill(0));
    return { v: 1, ev: 'longjump', hz: 30, props: 0, f };
  };
  const go = (marks) => lineUp(marks.map((mark, i) => ({ name: `${i}`, mark, data: run(10) })), { from: 2 });
  const l = go([7, null, 8, 6]);
  assert.deepEqual(l.map((e) => e.mark), [null, 6, 7, 8]);
  assert.deepEqual(l.map((e) => e.place), [4, 3, 2, 1]);
  const xs = l.map((e) => e.play.at(e.t0).x);
  xs.forEach((x, i) => assert.ok(Math.abs(x + 2 + 4 * i) < 0.4, `${x}`));
  const many = go([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(many[9].play.at(many[9].t0).x > -22.5);
  assert.deepEqual(lineUp([{ name: 'gone', mark: 3, data: null }], { from: 2 }), []);
});
