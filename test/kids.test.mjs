// Kids mode (CONFIG.kids): the five events in the real scenes, played as a small child would, in any way they
// like: every attempt gets a mark, and nothing counts. Prints how they place against the High School rivals.
// Run: node --test test/kids.test.mjs (KIDS_RUNS=40 for steadier places; KIDS_LEVEL=pro)
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
globalThis.Path2D ??= class {};
const { makeRig, down, up, LX, RX, W, countingCtx } = await import('./helpers/rig.mjs');
const { CONFIG } = await import('../src/config.js');
const { EVENTS } = await import('../src/events/registry.js');
const { setKidsOn, kidsMode, setCampaign, getBeaten, markBeaten, getTopMarks } = await import('../src/core/storage.js');
const { counts, recordTopMark } = await import('../src/online/bests.js');
const { postMark } = await import('../src/online/post.js');
const { Hurdles110 } = await import('../src/events/hurdles110.js');
const { HomeScene } = await import('../src/scenes/homeScene.js');

const RUNS = Number(process.env.KIDS_RUNS ?? 4);
const ctx = countingCtx();
const rand = (a, b) => a + Math.random() * (b - a);

/** Plays `ev` through: `see` = [min, max] s to find each target; `press(sc, zoneT)` = when JUMP etc. is pressed (null: never). */
function play(ev, { see = [0.6, 1.1], press = (z) => z + rand(0.5, 1.5), wrong = 0.15, mash = false } = {}) {
  const sc = ev.create();
  assert.equal(sc.kids, true);
  sc.replays = false;
  const rig = makeRig(sc);
  sc.enter();
  let results = false;
  sc.finish = () => (results = true);
  let id = 1;
  const tap = (x) => {
    rig.at(rig.time, down(++id, x)).at(rig.time + 0.08, up(id, x));
  };
  let seen = null;
  let at = 0;
  let pressAt = null;
  let zone = null;
  const t0 = rig.time;
  for (let n = 0; !results && rig.time - t0 < 150; n++) {
    const now = rig.time;
    if (sc.state === 'waiting' && n % 60 === 30) tap(LX);
    if (sc.state === 'mark' && now - sc.stateT > 0.6 && n % 60 === 0) tap(LX);
    const judge = sc.judge ?? sc.runUp?.judge;
    if (mash && ['race', 'ready', 'run', 'air', 'vault', 'throw'].includes(sc.state) && n % 9 === 0) tap([LX, RX, W / 2][n % 3]);
    else if (sc.set?.slots && sc.state === 'race' && !sc.set.done) {
      const key = `${sc.set.sets}:${sc.set.next}`;
      if (key !== seen) [seen, at] = [key, now + rand(...see)];
      if (now >= at) {
        const right = sc.slotPos[sc.set.slots.indexOf(sc.set.next)].x;
        if (Math.random() < wrong) tap([LX, W / 2, RX][Math.floor(Math.random() * 3)]);
        else tap(right);
        at = now + 0.5;
      }
    } else if (judge?.target && (sc.state !== 'waiting')) {
      if (seen !== judge.targetT) [seen, at] = [judge.targetT, now + rand(...see)];
      if (now >= at) {
        tap((judge.target === 'L') === Math.random() >= wrong ? LX : RX);
        at = now + 0.5;
      }
    } else if (sc.runUp && !sc.runUp.striding) {
      if (zone !== sc.runUp.zoneT) [zone, pressAt] = [sc.runUp.zoneT, press(sc.runUp.zoneT)];
      if (pressAt != null && now >= pressAt) {
        tap(W / 2);
        pressAt = null;
      }
    }
    rig.step();
    if (n % 40 === 0 && !results) sc.render(ctx, rig.game.view);
    if (sc.after && !results) assert.equal(sc.after.controls.buttons.length, 3, 'the late hits, as ever');
  }
  assert.ok(results, `${ev.id}: got to the results (${sc.state})`);
  return sc;
}

/** Your place among the field, and every mark you made. */
function outcome(sc) {
  if (sc.athletes) {
    const m = sc.player.mark;
    return { marks: [m], place: 1 + sc.athletes.filter((a) => !a.isPlayer && a.mark != null && a.mark < m).length };
  }
  const best = sc.best(sc.player);
  return { marks: sc.player.jumps.map((j) => j.mark ?? null), place: 1 + sc.rivals.filter((r) => (sc.best(r) ?? -1) > best).length };
}

const on = (level = 'highschool') => {
  setKidsOn(true);
  setCampaign(level);
};

for (const ev of EVENTS) {
  test(`${ev.id}: a 5-year-old gets a mark every time`, () => {
    on(process.env.KIDS_LEVEL);
    const all = Array.from({ length: RUNS }, () => outcome(play(ev)));
    for (const o of all) for (const m of o.marks) assert.ok(m > 0, `${ev.id}: ${JSON.stringify(o)}`);
    const marks = all.map((o) => (ev.lowerIsBetter ? Math.min(...o.marks) : Math.max(...o.marks))).sort((a, b) => a - b);
    console.log(`# ${ev.id}: median ${marks[marks.length >> 1].toFixed(2)}, places ${all.map((o) => o.place).sort().join('')}, won ${Math.round((100 * all.filter((o) => o.place === 1).length) / RUNS)}%`);
  });

  test(`${ev.id}: mashing everything still gets a mark, but a worse one than taking your time`, () => {
    on();
    const avg = (opts) => {
      const marks = Array.from({ length: 4 }, () => outcome(play(ev, opts)).marks).flat();
      for (const m of marks) assert.ok(m > 0, `${ev.id}: ${m}`);
      return marks.reduce((a, b) => a + b, 0) / marks.length;
    };
    const mash = avg({ mash: true });
    const careful = avg({ wrong: 0.05 });
    console.log(`# ${ev.id}: mashing ${mash.toFixed(2)}, careful ${careful.toFixed(2)}`);
    assert.ok(ev.lowerIsBetter ? mash > careful * 1.08 : mash < careful * 0.85, `mashing ${mash}, careful ${careful}`);
  });
}

for (const ev of EVENTS.filter((e) => e.rounds || ['longjump', 'polevault', 'javelin'].includes(e.id))) {
  test(`${ev.id}: too early, or never pressed, still gets a mark, and pressing in time does better`, () => {
    on();
    const opts = { see: [0.8, 0.8], wrong: 0 };
    const worst = (press) => Math.min(...outcome(play(ev, { ...opts, press })).marks.map((m) => m ?? 0));
    const early = worst((z) => z + 0.35);
    const good = worst((z) => z + (ev.id === 'javelin' ? 1.8 : 1.2));
    const never = worst(() => null);
    console.log(`# ${ev.id}: early ${early.toFixed(2)}, good ${good.toFixed(2)}, never ${never.toFixed(2)}`);
    assert.ok(early > 0 && never > 0);
    assert.ok(good > early && good > never, `good ${good}, early ${early}, never ${never}`);
    assert.ok(early > never || ev.id === 'javelin', 'pressing early beats not pressing');
  });
}

test('targets come one at a time, with a pause between', () => {
  on();
  const sc = EVENTS.find((e) => e.id === 'sprint100').create();
  const rig = makeRig(sc);
  sc.enter();
  rig.at(rig.time + 0.02, down(1, LX)).at(rig.time + 0.1, up(1, LX));
  rig.runUntil(() => sc.state === 'race');
  rig.runTo(rig.time + 0.5);
  rig.at(rig.time, down(9, sc.target === 'L' ? LX : RX)); // off the line
  rig.runTo(rig.time + 0.8);
  const v = sc.player.runner.v;
  const lit = sc.target;
  rig.at(rig.time, down(2, lit === 'L' ? RX : LX)); // the wrong side: a ✕, a bit slower, and the target stays
  rig.runTo(rig.time + 0.1);
  assert.equal(sc.judge.misses, 1);
  assert.equal(sc.target, lit);
  assert.ok(sc.missSide && sc.missSide !== lit);
  assert.ok(sc.player.runner.v < v && sc.player.runner.v >= CONFIG.kids.race.baseSpeed - 1e-9, `${v} -> ${sc.player.runner.v}`);
  const t = rig.time;
  rig.at(t, down(3, sc.target === 'L' ? LX : RX));
  rig.runTo(t + 0.1);
  assert.equal(sc.target, null);
  rig.at(rig.time, down(4, LX)); // too eager: nothing there to miss
  const back = rig.runUntil(() => sc.target != null, 2);
  assert.equal(sc.judge.misses, 1);
  assert.ok(Math.abs(back - t - CONFIG.kids.targets.gap) < 0.03, `${back - t}`);
});

test('a fumble after a miss is not mashing: one penalty, and the button stays where it is', () => {
  on();
  for (const taps of ['www.r', 'wr-wr', 'wwwwr', 'wrrr', 'rrrr']) {
    const sc = EVENTS.find((e) => e.id === 'sprint100').create();
    const rig = makeRig(sc);
    sc.enter();
    rig.at(rig.time + 0.02, down(1, LX)).at(rig.time + 0.1, up(1, LX));
    rig.runUntil(() => sc.state === 'race');
    for (let miss = 0; miss < 3; miss++) {
      rig.runUntil(() => sc.target, 2);
      rig.runTo(rig.time + 0.7);
      const t = rig.time;
      const right = sc.target === 'L' ? LX : RX;
      [...taps].forEach((c, i) => 'wr'.includes(c) && rig.at(t + i * 0.22, down(50 + i, c === 'r' ? right : LX + RX - right)));
      const firstHit = taps.indexOf('r') * 0.22;
      for (const n = taps.length * 0.22 + 0.3; rig.time < t + n; ) {
        rig.step();
        assert.equal(sc.player.runner.mashing, false, `${taps}: not mashing`);
        if (rig.time < t + firstHit - 0.02) assert.equal(sc.target === 'L' ? LX : RX, right, `${taps}: the button stays put`);
      }
    }
  }
});

test('mashing: the buttons go grey until you pause', () => {
  on();
  const sc = EVENTS.find((e) => e.id === 'sprint100').create();
  const rig = makeRig(sc);
  sc.enter();
  rig.at(rig.time + 0.02, down(1, LX)).at(rig.time + 0.1, up(1, LX));
  rig.runUntil(() => sc.state === 'race');
  const t = rig.time;
  for (let i = 0; i < 12; i++) rig.at(t + i * 0.15, down(20 + i, i % 2 ? LX : RX));
  rig.runTo(t + 1.7);
  assert.equal(sc.player.runner.mashing, true);
  assert.ok(Math.abs(sc.player.runner.v - CONFIG.kids.race.baseSpeed) < 1e-6);
  sc.render(ctx, rig.game.view);
  const grey = sc.target;
  const back = rig.runUntil(() => sc.target != null && !sc.player.runner.mashing, 3);
  if (grey) assert.equal(sc.target, grey, 'the same button, green again');
  assert.ok(back - t < 1.65 + 1.2, `${back - t}`);
});

test('hurdles: four sets of 1 2 3, and never a trip, even with no taps after the first', () => {
  on();
  const sc = new Hurdles110(EVENTS.find((e) => e.id === 'hurdles110'));
  const rig = makeRig(sc);
  sc.enter();
  rig.at(rig.time + 0.02, down(1, LX)).at(rig.time + 0.1, up(1, LX));
  rig.runUntil(() => sc.state === 'race');
  rig.at(rig.time + 0.5, down(2, sc.slotPos[sc.set.slots.indexOf(1)].x));
  rig.runUntil(() => sc.player.mark != null, 40);
  assert.ok(sc.player.mark > 0);
  assert.equal(sc.set.sets, 4);
  assert.equal(sc.player.hurdles.trips, 0);
});

test('nothing counts: no bests, no ticks, no posts; and it all comes back with kids mode off', () => {
  on();
  const ev = EVENTS[0];
  const said = [];
  assert.equal(counts(), false);
  assert.equal(recordTopMark(ev, 9), 0);
  assert.equal(markBeaten('highschool', ev.id), false);
  postMark(ev, 9, {}, (s) => said.push(s));
  assert.deepEqual(said, []);
  assert.deepEqual(getBeaten('highschool'), {});
  assert.deepEqual(getTopMarks(ev.id), []);
  setKidsOn(false);
  assert.equal(kidsMode(), false);
  assert.equal(counts(), true);
  assert.equal(ev.create().kids, false);
  assert.equal(markBeaten('highschool', ev.id), true);
});

test('the home screen stays on Play', () => {
  on();
  assert.equal(new HomeScene('shop').tab, 2);
  setKidsOn(false);
  assert.equal(new HomeScene('shop').tab, 0);
});

// ---------------------------------------------------------------- live

const { setClock, LiveSession } = await import('../src/online/live.js');
const { applyPatch } = await import('../src/meet/protocol.js');

/** Two phones in one live room, on one clock: the niece's in kids mode, the grown-up's not. */
function liveRoom(ev) {
  setCampaign(null);
  let ms = 1e12;
  setClock(() => ms);
  const players = [{ uid: 'niece', name: 'Niece', athlete: 'juno' }, { uid: 'adult', name: 'Adult', athlete: 'juno' }];
  const info = { kind: ev.id, room: 'r1', players, startAt: ms + 6000, setLen: 1.5, squad: null };
  const phones = players.map(({ uid, name }) => {
    setKidsOn(uid === 'niece');
    const s = new LiveSession({ ...info, uid, name }, ev.id);
    const sc = ev.create(s);
    sc.live = s;
    return { uid, s, sc };
  });
  const [n, a] = phones;
  // The server: passes each one's updates on to the other.
  for (const [me, other] of [[n, a], [a, n]]) {
    const pass = (p) => other.s.update(me.uid, (d) => applyPatch(d, JSON.parse(JSON.stringify(p))));
    me.s.batches.forEach(pass);
    me.s.send = pass;
  }
  for (const p of phones) {
    setKidsOn(p === n);
    p.sc.replays = false;
    p.rig = makeRig(p.sc);
    p.sc.enter();
    p.results = null;
    p.sc.finish = () => (p.results = true);
  }
  let id = 1;
  const tap = (p, x) => p.rig.at(p.rig.time, down(++id, x)).at(p.rig.time + 0.06, up(id, x));
  const thumbs = (p, delay) => {
    const { sc } = p;
    const judge = sc.judge ?? sc.runUp?.judge;
    const key = sc.set?.slots ? `${sc.set.sets}:${sc.set.next}` : judge?.target ? judge.targetT : sc.runUp && !sc.runUp.striding ? `z${sc.runUp.zoneT}` : null;
    if (key == null || !['race', 'run', 'ready'].includes(sc.state)) return;
    if (key !== p.key) Object.assign(p, { key, at: p.rig.time + delay });
    if (p.rig.time < p.at) return;
    p.at = p.rig.time + 1;
    // The kid taps the wrong side now and then, and mashes: it has to replay the same on the other phone.
    if (p === n && judge?.target && Math.random() < 0.3) for (const d of [0, 0.07, 0.2, 0.3, 0.5]) p.rig.at(p.rig.time + d, down(++id, judge.target === 'L' ? RX : LX));
    else if (sc.set?.slots) tap(p, sc.slotPos[sc.set.slots.indexOf(sc.set.next)]?.x ?? W / 2);
    else if (judge?.target) tap(p, judge.target === 'L' ? LX : RX);
    else tap(p, W / 2);
  };
  const run = (until, max = 200) => {
    for (let t = 0; t < max && !until(); t += 1 / 120) {
      thumbs(n, 0.8);
      thumbs(a, 0.2);
      for (const p of phones) {
        setKidsOn(p === n);
        if (!p.results) p.rig.step();
        if (Math.round(t * 120) % 60 === 0 && !p.results) p.sc.render(ctx, p.rig.game.view);
      }
      ms += 1000 / 120;
    }
    assert.ok(until(), `${ev.id}: ${phones.map((p) => p.sc.state)}`);
  };
  return { n, a, run, done: () => setClock(null) };
}

for (const ev of EVENTS) {
  test(`live ${ev.id}: a kid against a grown-up, both phones agreeing`, () => {
    const r = liveRoom(ev);
    assert.equal(r.n.sc.kids, true);
    assert.equal(r.a.sc.kids, false);
    assert.equal(r.a.s.docs.get('niece').kids, true);
    assert.equal(r.n.s.docs.get('adult').kids, undefined);
    try {
      r.run(() => r.n.results && r.a.results);
    } finally {
      r.done();
    }
    if (r.n.sc.athletes) {
      const there = r.a.sc.athletes.find((x) => x.uid === 'niece');
      assert.ok(r.n.sc.player.mark > 0);
      assert.ok(Math.abs(there.mark - r.n.sc.player.mark) < 1e-6, `${there.mark} ${r.n.sc.player.mark}`);
      if (ev.id === 'hurdles110') {
        const here = r.n.sc.athletes.find((x) => x.uid === 'adult');
        assert.deepEqual([r.n.sc.player.hurdles, there.hurdles, r.a.sc.player.hurdles, here.hurdles].map((h) => h.positions.length), [4, 4, 7, 7]);
        assert.deepEqual([there.hurdles.next, here.hurdles.next], [4, 7], 'they go over every one of their own');
      }
    } else {
      const mine = r.n.sc.player.jumps.map((j) => j.mark);
      assert.equal(mine.length, 3);
      assert.ok(mine.every((m) => m > 0), `${mine}`);
      assert.deepEqual(r.a.sc.rivals[0].jumps.map((j) => j.mark), mine);
    }
  });
}

test('hurdles: quick, perfect thumbs run the same time as over the normal course', async () => {
  const { Hurdler } = await import('../src/athletes/hurdler.js');
  const { ButtonSet, HurdleRun, hurdlePositions, stepHurdles } = await import('../src/events/hurdleRules.js');
  const H = { ...CONFIG.sprint100, ...CONFIG.hurdles110 };
  const K = CONFIG.kids;
  const dt = CONFIG.loop.fixedStep;
  /** A run with every tap right, `gap` s apart. */
  const run = (kid, gap, over = {}) => {
    const cfg = kid ? { ...H, ...K.lane, forgiving: true, hurdles: { ...H.hurdles, ...K.course } } : H;
    const r = new Hurdler({ ...CONFIG.runner, ...H.runner, ...(kid ? { ...K.mash, ...K.hurdles, ...over } : {}) }, undefined, H.startX);
    const set = new ButtonSet(r, cfg);
    const course = new HurdleRun(hurdlePositions(cfg.hurdles), cfg.clear);
    let key = null;
    let next = 0;
    r.go(0);
    set.start(0);
    for (let t = 0; t < 60; t += dt) {
      if (set.slots && !set.done) {
        if (key !== `${set.sets}:${set.next}`) [key, next] = [`${set.sets}:${set.next}`, t + gap];
        if (t >= next) set.press(set.slots.indexOf(set.next), t);
      }
      if (H.distance - r.x <= (cfg.dipPromptDistance ?? CONFIG.dip.promptDistance) && r.mode === 'run') r.carry();
      if (r.mode === 'carry' && H.distance - r.x <= r.idealDipDistance()) r.lean();
      r.update(dt, t);
      stepHurdles(course, r, set, t);
      const mark = r.crossing(H.distance, t, dt);
      if (mark != null) return mark;
    }
    return null;
  };
  for (const gap of [0.15, 0.2, 0.25, 0.3]) assert.ok(Math.abs(run(true, gap) - run(false, gap)) < 0.06, `${gap}: kids ${run(true, gap)}, normal ${run(false, gap)}`);
  for (const gap of [0.6, 0.8, 1.1]) assert.equal(run(true, gap), run(true, gap, { quickGain: 0 }), 'a small child’s pace is untouched');
});
