// The lines to beat (src/events/markLines.js): red = world record, blue = the best so far. Run: node --test test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MarkLines, fieldBest } from '../src/events/markLines.js';
import { both, up, LX, RX } from './helpers/rig.mjs';
import * as S from './helpers/scenes.mjs';

test('no line for what nobody has; both hold still during an attempt', () => {
  const l = new MarkLines(null);
  l.hold(null);
  assert.deepEqual(l.at(5), { best: null, record: null });
  const m = new MarkLines(9.5);
  m.hold(8);
  for (const t of [0, 1, 50]) assert.deepEqual(m.at(t), { best: 8, record: 9.5 });
});

test('a mark that beats neither moves neither; no mark at all is safe', () => {
  const l = new MarkLines(9.5);
  l.hold(8);
  l.result(7.9, 1);
  l.result(null, 1);
  assert.deepEqual(l.at(1.2), { best: 8, record: 9.5 });
});

test('beat the best: blue slides on, blinks for 2 s, then stays; red stays put', () => {
  const l = new MarkLines(9.5);
  l.hold(8);
  l.result(8.5, 10); // 50 cm: 0.5 s
  assert.equal(l.at(9.9).best, 8);
  const mid = l.at(10.25).best;
  assert.ok(mid > 8.2 && mid < 8.3, `${mid}`);
  assert.equal(l.at(10.55).best, 8.5);
  assert.equal(l.at(10.65).best, null, 'blinked off');
  assert.equal(l.at(10.75).best, 8.5);
  for (const t of [12.6, 12.65, 20]) assert.equal(l.at(t).best, 8.5);
  assert.equal(l.at(11).record, 9.5);
});

test('beat the record: red follows once blue is there', () => {
  const l = new MarkLines(9);
  l.hold(8);
  l.result(9.4, 0); // blue: 1 s at most, then red: 0.4 s
  assert.equal(l.at(0.9).record, 9);
  assert.ok(l.at(1.2).record > 9 && l.at(1.2).record < 9.4);
  assert.equal(l.at(1.5).record, 9.4);
  l.hold(9.4);
  assert.deepEqual(l.at(2), { best: 9.4, record: 9.4 });
});

test("the first mark's line comes out from the start (at most 10 m of it)", () => {
  const l = new MarkLines(null);
  l.hold(null);
  l.result(8, 1);
  assert.equal(l.at(0.5).best, null);
  assert.ok(l.at(1.5).best > 3 && l.at(1.5).best < 5);
  const j = new MarkLines(null);
  j.hold(null);
  j.result(90, 1);
  assert.equal(j.at(1).best, 80);
});

test('fieldBest: the best of everyone with a mark', () => {
  const best = (a) => a.m;
  assert.equal(fieldBest([{ m: 7 }, { m: null }, { m: 8 }], best), 8);
  assert.equal(fieldBest([{ m: null }], best), null);
});

test('in the events: a rival’s mark is the line in the next round, and yours moves it', () => {
  for (const [name, at] of [['long jump', S.longJump], ['pole vault', S.poleVaultAt], ['javelin', S.javelin]]) {
    const { sc } = at();
    assert.equal(sc.lines.best, null, name);
    if (!sc.rivals.length) sc.rivals.push({ jumps: [] });
    sc.rivals[0].jumps.push({ mark: 5 });
    sc.rivals[0].jumps.push(name === 'pole vault' ? { fail: true } : { foul: true });
    sc.startRound();
    assert.equal(sc.lines.best, 5, name);
  }
  const { sc, rig, z } = S.longJump();
  both(rig, z + 1.3, 0.08);
  rig.runUntil(() => sc.state === 'landed', 5);
  assert.equal(sc.lines.best, sc.mark.mark);
  const v = S.poleVaultAt();
  both(v.rig, v.sc.plantDueT, null);
  v.rig.runUntil(() => v.sc.idealT != null, 5);
  v.rig.at(v.sc.idealT, up(1, LX), up(2, RX));
  v.rig.runUntil(() => v.sc.state === 'landed', 6);
  assert.ok(v.sc.mark.mark > 0);
  assert.equal(v.sc.lines.best, v.sc.mark.mark);
});

test('in the events: a mark short of the best leaves the lines alone, and the last round shows the rivals', () => {
  for (const at of [S.longJump, S.javelin, S.poleVaultAt]) {
    const { sc } = at();
    sc.lines = new MarkLines(200);
    sc.lines.hold(150);
    sc.mark = { mark: 3 };
    sc.lines.result(3, 1);
    assert.deepEqual(sc.lines.at(1.5), { best: 150, record: 200 });
    sc.rivals = [{ jumps: [{ mark: 4 }], live: true }]; // a live rival: their marks come from their phone
    sc.round = sc.cfg.rounds;
    sc.liveField = null;
    sc.showMark();
    assert.equal(sc.lines.best, 4);
  }
});
