// The orange pads take holds as reliably as taps, and blink 0.60 s / 0.30 s.
// The real scenes (long jump, pole vault, javelin, 100m, hurdles) driven
// through the real Input by synthetic touches and keys (test/helpers/rig.mjs).
// Numbered as the test cases in /workspace/specs/orange-pad-fix-v1.md §5;
// times are seconds from the orange pads appearing.
// Run: node --test test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEP, LX, RX, down, up, cancel, key, keyup, both, countingCtx } from './helpers/rig.mjs';
import * as S from './helpers/scenes.mjs';
import { run100, runUpLJ } from './helpers/strideRuns.mjs';
import { sparkAt } from '../src/events/javelinRules.js';
import { CONFIG } from '../src/config.js';
import { blinkLit } from '../src/render/pads.js';
import { BrawlControls } from '../src/brawl/controls.js';
import { seededRandom } from '../src/core/random.js';
import { replayMark } from '../src/online/ghost.js';

const near = (a, b, tol = 1e-6, msg) => assert.ok(a != null && Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b}`);
/** Within the step that handles time b (gates are checked once per step). */
const inStep = (a, b, msg) => assert.ok(a != null && a >= b - STEP - 1e-9 && a <= b + STEP + 1e-9, `${msg ?? ''} ${a} vs ${b}`);
/** With `patch` applied to CONFIG section `obj` for the duration of fn. */
function withConfig(obj, patch, fn) {
  const old = Object.fromEntries(Object.keys(patch).map((k) => [k, obj[k]]));
  Object.assign(obj, patch);
  try {
    fn();
  } finally {
    Object.assign(obj, old);
  }
}
const HOLDS = [['snap tap', 0.08], ['0.5 s hold', 0.5], ['2 s hold', 2]];

// ---------------------------------------------------------------- long jump takeoff

/** Takeoff time from the pads appearing, or null. */
function ljTakeoff(schedule, o) {
  const { sc, rig, z } = S.longJump(o);
  schedule(rig, z);
  rig.runTo(z + 3);
  return { t: sc.jump ? sc.jump.t0 - z : null, sc };
}

test('#1 #2 long jump: a snap tap and a 0.5 s or 2 s hold take off at the second thumb', () => {
  for (const [name, hold] of HOLDS) near(ljTakeoff((rig, z) => both(rig, z + 0.5, hold)).t, 0.51, 1e-6, name);
});

test('#3 long jump: held, thumbs 0.12 s and 0.40 s apart: takeoff at the later press', () => {
  for (const gap of [0.12, 0.4]) near(ljTakeoff((rig, z) => both(rig, z + 0.5, 2, { gap })).t, 0.5 + gap, 1e-6, `gap ${gap}`);
});

test('#4 long jump: left thumb still down from the last stride, right pressed at 0.6: takeoff at 0.6', () => {
  const r = ljTakeoff((rig, z) => rig.at(z + 0.6, down(2, RX)).at(z + 2.6, up(1, LX), up(2, RX)), { before: (rig) => rig.at(rig.time + 0.005, down(1, LX)) });
  near(r.t, 0.6);
});

test('#5 long jump: both thumbs down before the pads lit, never pressed again: no takeoff, overrun foul', () => {
  const r = ljTakeoff(() => {}, { before: (rig) => rig.at(rig.time + 0.005, down(1, LX)).at(rig.time + 0.01, down(2, RX)) });
  assert.equal(r.t, null);
  assert.deepEqual(r.sc.mark, { foul: true });
});

// ---------------------------------------------------------------- long jump stretch

/** Take off with a snap tap at 0.9 (L id 1, R id 2, both still down), then `after(rig, apexT)`; returns the jump. */
function ljStretch(after) {
  const { sc, rig, z } = S.longJump();
  both(rig, z + 0.9, null); // about 7 m out: 0.5 s in would land short of the pit
  rig.runUntil(() => sc.jump != null, 2);
  after(rig, sc.jump.apexT);
  rig.runUntil(() => sc.state === 'landed', 5);
  return sc.jump;
}

test('#6 long jump stretch: released after takeoff, pressed again after the top: stretch at the press', () => {
  const j = ljStretch((rig, apex) => {
    rig.at(apex - 0.3, up(1, LX), up(2, RX));
    both(rig, apex + 0.05, 0.08, { id: 3 });
  });
  near(j.stretchT, j.apexT + 0.06);
  assert.ok(!j.path.collapse);
});

test('#7 long jump stretch: one thumb held since takeoff, the other pressed near or after the top', () => {
  const press = (dt) =>
    ljStretch((rig, apex) => {
      rig.at(apex - 0.3, up(2, RX)); // right lifts; left stays down from the takeoff
      rig.at(apex + dt, down(3, RX)).at(apex + dt + 0.5, up(3, RX), up(1, LX));
    });
  let j = press(-0.1); // within stretch.grace (0.12) before the top: stretch right at the top
  near(j.stretchT, j.apexT);
  j = press(0.1); // after the top: at the press
  near(j.stretchT, j.apexT + 0.1);
  j = press(-0.25); // too early, held through the top: wasted (crumple)
  assert.equal(j.early, true);
  assert.equal(j.stretchT, null);
  assert.ok(j.path.collapse);
});

test('#8 long jump stretch: both thumbs held all the way from takeoff: no stretch, and not a wasted one', () => {
  const j = ljStretch(() => {});
  assert.equal(j.stretchT, null);
  assert.equal(j.early, false);
  assert.ok(j.path.collapse);
});

test('#8b long jump stretch: both pressed again on the way up: wasted, and pressing at the top does nothing', () => {
  const j = ljStretch((rig, apex) => {
    rig.at(apex - 0.4, up(1, LX), up(2, RX));
    both(rig, apex - 0.3, 0.08, { id: 3 });
    both(rig, apex + 0.02, 0.08, { id: 5 });
  });
  assert.equal(j.early, true);
  assert.equal(j.stretchT, null);
  const never = ljStretch(() => {});
  assert.ok(j.path.mark < never.path.mark, `${j.path.mark} vs ${never.path.mark}`);
});

// ---------------------------------------------------------------- finish lean

const RACES = [['100m', S.sprint100], ['hurdles', S.hurdles110]];
/** Lean time from the lean pads appearing (the step it happened in), or null. */
function leanAt(race, schedule, o) {
  const { rig, z, lean } = race(o);
  schedule(rig, z);
  rig.runTo(z + 1.2);
  return lean.t == null ? null : lean.t - z;
}

test('#9 lean: a snap tap at 0.5 leans at 0.51', () => {
  for (const [name, race] of RACES) inStep(leanAt(race, (rig, z) => both(rig, z + 0.5, 0.08)), 0.51, name);
});

test('#10 lean: both pressed at 0.1 (as the pads light) and held 2 s: lean at 0.30 (armDelay)', () => {
  for (const [name, race] of RACES) {
    const t = leanAt(race, (rig, z) => both(rig, z + 0.1, 2));
    assert.ok(t >= CONFIG.dip.armDelay - 1e-9 && t <= CONFIG.dip.armDelay + STEP + 1e-9, `${name} ${t}`);
  }
});

test('#11 lean: held, thumbs 0.08 s and 0.3 s apart: lean at the later press (no earlier than 0.30)', () => {
  for (const [name, race] of RACES) {
    for (const gap of [0.08, 0.3]) inStep(leanAt(race, (rig, z) => both(rig, z + 0.5, 2, { gap })), 0.5 + gap, `${name} gap ${gap}`);
    inStep(leanAt(race, (rig, z) => both(rig, z + 0.1, 2, { gap: 0.1 })), CONFIG.dip.armDelay, `${name} both before armDelay`);
  }
});

test('#12 lean: stray stride taps as the zone begins (L -0.05..0.03, R 0.08..0.15) never lean', () => {
  for (const [name, race] of RACES) {
    const t = leanAt(race, (rig, z) => rig.at(z + 0.03, up(1, LX)).at(z + 0.08, down(2, RX)).at(z + 0.15, up(2, RX)), {
      lead: 0.55, // the zone starts ~0.05 s after the left tap
      before: (rig) => rig.at(rig.time + 0.001, down(1, LX)),
    });
    assert.equal(t, null, name);
  }
});

// ---------------------------------------------------------------- pole vault

const P = S.plantOffset(); // s from the pads lighting to the plant, at the scenes' speed
const TICK = CONFIG.poleVault.physics.tick;

function vault(schedule, o) {
  const { sc, rig, z } = S.poleVaultAt(o);
  schedule(rig, z);
  rig.runUntil(() => sc.state === 'fly' || sc.state === 'balk' || sc.state === 'landed', 5);
  return { sc, rig, z, hold: sc.holdT == null ? null : sc.holdT - z, release: sc.releaseT == null ? null : sc.releaseT - z };
}

/** The whole vault, to the result. */
function vaultMark(schedule, o) {
  const v = vault(schedule, o);
  const { sc } = v;
  if (sc.state === 'fly') v.rig.runUntil(() => sc.state === 'landed', 5);
  return { ...v, mark: sc.state === 'balk' ? null : sc.vault?.height ?? null };
}

/** When to let go for the best vault (s after the pads lit), pressing at `press`. */
function idealAfter(press) {
  const { sc, rig, z } = S.poleVaultAt();
  both(rig, z + press, null);
  rig.runUntil(() => sc.idealT != null, 5);
  return sc.idealT - z;
}

test('#13 pole vault: a tap or a 0.5 s hold at the plant plants; release when both thumbs are up; held on, you come down with the pole', () => {
  // Released when the second thumb comes up (both() lifts them 0.01 s apart, as it pressed them).
  let v = vault((rig, z) => both(rig, z + P, 0.08));
  near(v.hold, P + 0.01);
  near(v.release, P + 0.09);
  assert.equal(v.sc.state, 'fly');
  v = vault((rig, z) => both(rig, z + P, 0.5));
  near(v.hold, P + 0.01);
  near(v.release, P + 0.51);
  assert.equal(v.sc.state, 'fly');
  v = vault((rig, z) => both(rig, z + P, 4));
  near(v.hold, P + 0.01);
  assert.equal(v.sc.state, 'balk');
  assert.deepEqual(v.sc.mark, { fail: true });
  assert.equal(v.sc.failWhy, 'held on too long');
});

test('#14 pole vault: thumbs held from before the zone press once its first moment is over (early: it costs height)', () => {
  const { settle } = CONFIG.poleVault;
  const [i0, iP] = [idealAfter(settle), idealAfter(P)];
  const early = vaultMark((rig, z) => both(rig, z - 0.3, 0.3 + i0));
  assert.ok(Math.abs(early.hold - settle) <= TICK, `hold ${early.hold} vs ${settle}`);
  const onTime = vaultMark((rig, z) => both(rig, z + P - 0.01, iP - P));
  assert.ok(onTime.mark > 0, `on time ${onTime.mark}`);
  assert.ok(early.mark == null || early.mark < onTime.mark - 0.5, `early ${early.mark} vs on time ${onTime.mark}`);
});

test('#14b pole vault: the plant, the original\'s way: early costs height for every bit of pole short of the box, a little late costs little', () => {
  const at = (dt) => {
    const ideal = idealAfter(P + dt - 0.01);
    return vaultMark((rig, z) => both(rig, z + P + dt - 0.01, ideal - (P + dt - 0.01))).mark;
  };
  const m0 = at(0);
  const early = at(-0.125);
  const late = at(0.125);
  assert.ok(m0 > 0 && early < m0 && late < m0, `on time ${m0}, early ${early}, late ${late}`);
  assert.ok(m0 - early > m0 - late, `early costs more: ${m0 - early} vs late ${m0 - late}`);
  assert.ok(m0 - at(-0.0625) > 0.1, 'two steps early already costs');
});

test('#14c pole vault: no press by lateMiss after the plant: you run through, no height', () => {
  const v = vault(() => {});
  assert.equal(v.sc.state, 'balk');
  assert.deepEqual(v.sc.mark, { fail: true });
  assert.equal(v.sc.failWhy, 'no press at the plant');
  near(v.sc.stateT - v.sc.plantT, CONFIG.poleVault.lateMiss, 2 * STEP);
});

test('#15 pole vault: left thumb from the run-up, right pressed in the zone: plant', () => {
  const before = (rig) => rig.at(rig.time + 0.005, down(1, LX)); // a stride (it changes your speed, so the plant: dry run first)
  const real = Math.random;
  let P1, v;
  try {
    Math.random = seededRandom('pv15'); // the same targets both times, so the same stride
    P1 = S.plantOffset({ before });
    Math.random = seededRandom('pv15');
    v = vault((rig, z) => rig.at(z + P1 - 0.1, down(2, RX)).at(z + P1 + 0.6, up(2, RX), up(1, LX)), { before });
  } finally {
    Math.random = real;
  }
  near(v.hold, P1 - 0.1);
  near(v.release, P1 + 0.6);
});

test('#15c pole vault: one thumb coming up (a slip, or the last stride lifting) is not a release; both off is', () => {
  // Left still down from a stride, right pressed at the plant, left lifts straight after.
  let v = vault((rig, z) => rig.at(z + P - 0.1, down(1, LX)).at(z + P, down(2, RX)).at(z + P + 0.06, up(1, LX)).at(z + P + 0.7, up(2, RX)));
  near(v.release, P + 0.7);
  // Both pressed, one slips up and back down.
  v = vault((rig, z) => rig.at(z + P, down(1, LX), down(2, RX)).at(z + P + 0.1, up(1, LX)).at(z + P + 0.15, down(3, LX)).at(z + P + 0.7, up(2, RX), up(3, LX)));
  near(v.release, P + 0.7);
});

test('#15d pole vault: let go before the plant and you bail out: no height', () => {
  const v = vault((rig, z) => both(rig, z + P - 0.3, 0.1));
  assert.equal(v.sc.state, 'balk');
  assert.deepEqual(v.sc.mark, { fail: true });
  assert.equal(v.sc.failWhy, 'let go before the plant');
});

test('#15b pole vault: letting go as the spark reaches your hands is the best vault; late costs more than early', () => {
  const ideal = idealAfter(P - 0.01);
  assert.ok(ideal - P > 0.4 && ideal - P < 1.2, `the best release ${ideal - P} s after the plant`);
  const let_ = (dt) => vaultMark((rig, z) => both(rig, z + P - 0.01, ideal - P + dt)).mark;
  const best = let_(0);
  const early = let_(-0.125);
  const late = let_(0.125);
  assert.ok(best > 0 && best >= early && best >= late, `best ${best}, early ${early}, late ${late}`);
  assert.ok(best - late > best - early, `late costs more: ${best - late} vs early ${best - early}`);
  // The spark is at the tip at the plant, and at your hands at the best moment.
  const { sc, rig, z } = S.poleVaultAt();
  both(rig, z + P - 0.01, null);
  rig.runUntil(() => sc.state === 'vault', 5);
  assert.ok(Math.abs(sc.idealT - z - ideal) < 1e-6);
});

test('#15e pole vault: no pop at the plant, and the camera stays on the mat after you land (a late plant and release, as played)', () => {
  const { sc, rig, z } = S.poleVaultAt({ v: 10.5 });
  both(rig, z + P + 0.11, 1.0);
  let before = null; // hips just before the swing takes over
  let worst = 0;
  rig.runUntil(() => {
    if (sc.state === 'run') before = sc.hip.y;
    else if (sc.state === 'vault' && sc.now - sc.plantShownT < 0.1) worst = Math.max(worst, sc.hip.y - before);
    return sc.state === 'mark';
  }, 10);
  assert.ok(worst < 0.15, `the hips jumped ${worst} m at the plant`);
  assert.ok(Number.isFinite(sc.camera.x), `camera ${sc.camera.x}`);
  assert.ok(Math.abs(sc.camera.x - sc.fly.landX) < 4, `camera ${sc.camera.x} vs landing ${sc.fly.landX}`);
});

// ---------------------------------------------------------------- javelin

function javelin(schedule, o) {
  const { sc, rig, z } = S.javelin(o);
  schedule(rig, z);
  rig.runUntil(() => sc.state !== 'run', 5);
  return { sc, hold: sc.holdT == null ? null : sc.holdT - z, letGo: sc.shot ? sc.shot.t0 - z : null };
}

test('#16 javelin: a tap, 0.5 s or 2 s hold: holding from the press, thrown at the lift', () => {
  for (const [name, hold] of HOLDS) {
    const j = javelin((rig, z) => both(rig, z + 0.5, hold), { v: 6 }); // 6 m/s: still short of the line after 2.5 s
    near(j.hold, 0.51, 1e-6, name);
    near(j.letGo, 0.5 + hold, 1e-6, name);
  }
});

test('#17 javelin: left thumb from the run-up, right pressed at 0.6: holding from 0.6, thrown at the lift', () => {
  const j = javelin((rig, z) => rig.at(z + 0.6, down(2, RX)).at(z + 1.4, up(2, RX)).at(z + 1.5, up(1, LX)), { before: (rig) => rig.at(rig.time + 0.005, down(1, LX)) });
  near(j.hold, 0.6);
  near(j.letGo, 1.4);
});

test('#17b javelin: the stride thumb comes up to grip again just after the hold starts: still holding, thrown at the real release', () => {
  // Left thumb down from the run-up; in the zone the right goes down (the hold starts), the left comes up and down again.
  const j = javelin((rig, z) => rig.at(z + 0.1, down(2, RX)).at(z + 0.15, up(1, LX)).at(z + 0.2, down(3, LX)).at(z + 1.3, up(2, RX)).at(z + 1.32, up(3, LX)), { v: 6, before: (rig) => rig.at(rig.time + 0.005, down(1, LX)) });
  near(j.hold, 0.1);
  near(j.letGo, 1.3);
  near(j.sc.shot.held, 1.2, 1e-6, 'held');
});

test('#17c javelin: a thumb up inside the re-grip window and not back down: thrown when it came up', () => {
  const j = javelin((rig, z) => both(rig, z + 0.5, 0.1).at(z + 0.62, up(9, LX)), { v: 6 });
  near(j.hold, 0.51, 1e-6);
  near(j.letGo, 0.6, 1e-6);
  near(j.sc.shot.held, 0.09, 1e-6, 'held');
  withConfig(CONFIG.javelin, { regrip: 0, settle: 0 }, () => {
    const k = javelin((rig, z) => rig.at(z + 0.1, down(2, RX)).at(z + 0.15, up(1, LX)).at(z + 0.2, down(3, LX)).at(z + 1.3, up(2, RX)), { v: 6, before: (rig) => rig.at(rig.time + 0.005, down(1, LX)) });
    near(k.letGo, 0.15, 1e-6, 'regrip 0: the old behaviour');
  });
});

test('#17d javelin: a phone stall as you let go: thrown with the spark where it was on the screen, not dated back into the hold', () => {
  const { sc, rig, z } = S.javelin({ v: 6 });
  both(rig, z + 0.2, null);
  rig.runTo(z + 1.5);
  const shown = rig.time - sc.holdT; // s: where the spark is
  near(sc.sparkS(), sparkAt(shown, CONFIG.javelin), 1e-9, 'the spark');
  // A 1.2 s stall with both thumbs coming up 0.1 s into it; the loop then moves the sim on only maxFrameDt.
  const wall0 = rig.time;
  rig.input.onTouchEnd({ target: null, timeStamp: (wall0 + 0.1) * 1000, changedTouches: [{ identifier: 1, clientX: LX, clientY: 300 }, { identifier: 2, clientX: RX, clientY: 300 }], preventDefault() {} });
  const sim1 = rig.time + CONFIG.loop.maxFrameDt;
  rig.input.syncClock((wall0 + 1.2) * 1000, sim1);
  while (rig.time + STEP <= sim1 + 1e-9 && sc.state === 'run') {
    sc.update(STEP, rig.time);
    rig.game.time += STEP;
  }
  assert.ok(sc.shot, 'thrown');
  assert.ok(sc.shot.held >= shown - 1e-6 && sc.shot.held < shown + 0.02, `thrown at ${sc.shot.held} s, ${shown} on the screen`);
});

test('#17e javelin: you run on after letting go and stop where it leaves your hand; that spot past the line is a foul', () => {
  const J = CONFIG.javelin;
  for (const [stopAt, foul] of [[-0.6, false], [0.4, true]]) {
    const { sc, rig } = S.javelin({ v: 10 });
    const goX = stopAt - 10 * J.throw.runOn; // where to let go
    const t = rig.time + (goX - sc.runner.x) / 10;
    both(rig, t - 1.05, null).at(t, up(1, LX)).at(t, up(2, RX));
    rig.runUntil(() => sc.state !== 'run', 5);
    assert.equal(sc.state, 'throw');
    near(sc.shot.x0, stopAt, 0.011, 'where it leaves the hand');
    assert.equal(sc.shot.foul, foul);
    rig.runTo(sc.shot.runT + 0.05);
    assert.equal(sc.runner.x, sc.shot.x0);
    assert.equal(sc.runner.v, 0);
    rig.runUntil(() => sc.state === 'mark', 15);
    if (foul) assert.deepEqual(sc.mark, { foul: true });
    else assert.equal(sc.mark.mark, sc.shot.path.mark);
  }
});

// ---------------------------------------------------------------- stride thumbs into the zone

test('#17f fast thumbs overlapping from the last strides as the zone starts do nothing; still held after `settle`, they count', () => {
  const { settle } = CONFIG.longJump;
  // L and R, overlapping, both up again before `settle`.
  const stray = (rig, z) => rig.at(z + 0.02, down(11, LX)).at(z + 0.09, down(12, RX)).at(z + 0.15, up(11, LX)).at(z + 0.22, up(12, RX));
  const held = (rig, z) => both(rig, z + 0.1, 0.9);
  for (const [name, at] of [['long jump', S.longJump], ['pole vault', S.poleVaultAt], ['javelin', S.javelin]]) {
    let { sc, rig, z } = at();
    stray(rig, z);
    rig.runTo(z + 0.8);
    assert.equal(sc.state, 'run', `${name}: still running`);
    assert.ok(sc.holdT == null, `${name}: not holding`);
    ({ sc, rig, z } = at());
    held(rig, z);
    rig.runTo(z + 0.6);
    if (name === 'long jump') inStep(sc.jump.t0 - z, settle, 'takes off once settled');
    else if (name === 'pole vault') inStep(sc.holdT - z, settle, 'plants once settled');
    else near(sc.holdT - z, 0.11, 1e-6, 'the hold counts from the press');
  }
});

// ---------------------------------------------------------------- keyboard, cancels

test('#18 keyboard: Space held 2 s works as a 2 s two-thumb hold in every event', () => {
  const space = (t) => (rig, z) => rig.at(z + t, key('Space')).at(z + t + 2, keyup('Space'));
  near(ljTakeoff(space(0.5)).t, 0.5, 1e-6, 'long jump takeoff');
  const { sc, rig, z } = S.longJump();
  space(0.5)(rig, z);
  rig.runUntil(() => sc.state === 'landed', 5);
  assert.equal(sc.jump.stretchT, null, 'held through the top: no stretch, as with thumbs');
  for (const [name, race] of RACES) {
    const t = leanAt(race, space(0.1));
    assert.ok(t >= CONFIG.dip.armDelay - 1e-9 && t <= CONFIG.dip.armDelay + STEP + 1e-9, `${name} lean ${t}`);
  }
  const v = vault(space(P));
  near(v.hold, P);
  near(v.release, P + 2); // let go with the key: a very late release, still on the pole
  assert.equal(v.sc.state, 'fly');
  const j = javelin(space(0.5), { v: 6 });
  near(j.hold, 0.5);
  near(j.letGo, 2.5);
});

test('#19 touchcancel mid-hold (pole vault, javelin) is a release, counted in stats.cancels', () => {
  {
    const { sc, rig, z } = S.poleVaultAt();
    both(rig, z + P, null).at(z + P + 0.4, cancel(2, RX)).at(z + P + 0.6, up(1, LX));
    rig.runUntil(() => sc.state === 'fly' || sc.state === 'balk', 5);
    near(sc.releaseT - z, P + 0.6); // let go once both thumbs are off (the cancel counts as one coming off)
    assert.equal(rig.input.stats.cancels, 1);
  }
  {
    const { sc, rig, z } = S.javelin();
    both(rig, z + 0.5, null).at(z + 0.9, cancel(1, LX)).at(z + 1.2, up(2, RX));
    rig.runUntil(() => sc.state !== 'run', 5);
    near(sc.shot.t0 - z, 0.9);
    assert.equal(rig.input.stats.cancels, 1);
  }
});

// ---------------------------------------------------------------- blink

test('#20 a press while the pads are blinked off still counts', () => {
  const off = (t, blink) => assert.ok(!blinkLit(t, blink), `${t} is in the off phase`);
  off(0.4, CONFIG.longJump.blink);
  near(ljTakeoff((rig, z) => both(rig, z + 0.4, 0.08)).t, 0.41, 1e-6, 'long jump');
  off(0.4, CONFIG.javelin.blink);
  near(javelin((rig, z) => both(rig, z + 0.4, 0.1)).hold, 0.41, 1e-6, 'javelin');
  // Pole vault: the latest off-phase moment before the plant.
  let tp = P - 0.02;
  while (blinkLit(tp, CONFIG.poleVault.blink)) tp -= 0.01;
  assert.ok(tp > 0, `${tp} is inside the plant zone`);
  near(vault((rig, z) => both(rig, z + tp, 0.1)).hold, tp + 0.01, 1e-6, 'pole vault');
  off(0.4, CONFIG.dip.blink);
  for (const [name, race] of RACES) inStep(leanAt(race, (rig, z) => both(rig, z + 0.4, 0.08)), 0.41, name);
});

test('#21 the orange pads are drawn exactly while (now - shown) % 0.6 < 0.3, in all five events', () => {
  const ages = [0.02, 0.17, 0.29, 0.33, 0.47, 0.58, 0.63, 0.81, 0.92, 1.05];
  const scenes = [
    ['long jump', S.longJump, CONFIG.longJump.blink],
    ['pole vault', S.poleVaultAt, CONFIG.poleVault.blink],
    ['javelin', S.javelin, CONFIG.javelin.blink],
    ['100m', S.sprint100, CONFIG.dip.blink],
    ['hurdles', S.hurdles110, CONFIG.dip.blink],
  ];
  for (const [name, make, blink] of scenes) {
    const { sc, rig, z } = make();
    for (const age of ages) {
      rig.runTo(z + age);
      const ctx = countingCtx();
      sc.drawControls(ctx, rig.game.view);
      const lit = blinkLit(rig.time - z, blink);
      assert.equal(ctx.arcs > 0, lit, `${name} at ${(rig.time - z).toFixed(3)} s: drawn ${ctx.arcs > 0}, lit ${lit}`);
    }
  }
});

// ---------------------------------------------------------------- strides untouched

test('#22 strides: the same taps give the same hits, misses and race time as before (100m, long jump run-up)', async () => {
  // Golden values: the same scripted runs (test/helpers/strideRuns.mjs) as of 1.24.0 (the original's running).
  const H = 'hit';
  const M = 'miss';
  const seq100 = [...Array(8).fill(H), M, ...Array(8).fill(H), M, ...Array(8).fill(H), M, ...Array(5).fill(H)];
  const golden100 = { 'ghost-100': 9.462106624137625, c: 9.454698595482872 };
  for (const [seed, mark] of Object.entries(golden100)) {
    const r = await run100(seed);
    assert.deepEqual(r.results, seq100, seed);
    assert.equal(r.hits, 29);
    assert.equal(r.misses, 3);
    near(r.mark, mark, 1e-9, `${seed} race time`);
  }
  const { zoneDistance, runway } = CONFIG.longJump;
  Object.assign(CONFIG.longJump, { zoneDistance: 12, runway: 45 }); // master's run-up: a 45 m runway and a 12 m zone
  let lj;
  try {
    lj = await runUpLJ('ghost-lj');
  } finally {
    Object.assign(CONFIG.longJump, { zoneDistance, runway });
  }
  assert.deepEqual(lj.results, [...Array(8).fill(H), M, ...Array(5).fill(H)]);
  near(lj.v, 11.466666082000167, 1e-9, 'long jump speed into the zone');
});

test('a held lean is recorded in the ghost and replays to the same time', async () => {
  for (const leanHold of [0.1, 0.9]) {
    const r = await run100('ghost-100', { leanHold });
    assert.ok(r.leanUsed, `leaned (${leanHold})`);
    near(replayMark(r.ghost), r.mark, 1e-9, `replay vs race (${leanHold})`);
  }
});

test('#22 strides: a key release is never a stride (100m, hurdles), and never starts the countdown', async () => {
  const { Sprint100 } = await import('../src/events/sprint100.js');
  const { Hurdles110 } = await import('../src/events/hurdles110.js');
  const { makeRig } = await import('./helpers/rig.mjs');
  for (const Scene of [Sprint100, Hurdles110]) {
    const sc = new Scene({ id: Scene === Sprint100 ? 'sprint100' : 'hurdles110', name: 'x' });
    const rig = makeRig(sc);
    sc.enter();
    assert.ok(rig.input.wantReleases);
    rig.at(rig.time + 0.02, keyup('Enter'), keyup('ArrowLeft')); // e.g. the key that opened the event
    rig.runTo(rig.time + 0.2);
    assert.equal(sc.state, 'waiting', `${Scene.name}: a keyup doesn't start the race`);
    rig.at(rig.time + 0.02, key('Enter'));
    rig.runUntil(() => sc.state === 'race', 10);
    let actions = 0;
    const real = sc.onPlayerAction.bind(sc);
    sc.onPlayerAction = (...a) => {
      actions++;
      return real(...a);
    };
    rig.at(rig.time + 0.1, key('ArrowLeft')).at(rig.time + 0.2, keyup('ArrowLeft'));
    rig.at(rig.time + 0.3, down(5, LX)).at(rig.time + 0.35, up(5, LX));
    rig.runTo(rig.time + 0.5);
    assert.equal(actions, 2, `${Scene.name}: one key press and one tap, two strides`);
  }
});

// ---------------------------------------------------------------- the late hits take lifts

test('late hits controls (brawl/aftermath.js -> controls.js) use the lifts: the stick and walking keys let go', () => {
  const c = new BrawlControls(null);
  c.layout({ w: 960, h: 540, safe: { l: 0, r: 0, t: 0, b: 0 } }, 60);
  assert.ok(c.handle({ type: 'down', id: 't1', x: 100, y: 300 }));
  assert.ok(c.stick);
  assert.ok(c.handle({ type: 'up', id: 't1', x: 100, y: 300 }));
  assert.equal(c.stick, null);
  c.handle({ type: 'key', code: 'ArrowLeft' });
  assert.ok(c.keys.has('ArrowLeft'));
  c.handle({ type: 'keyup', code: 'ArrowLeft' });
  assert.ok(!c.keys.has('ArrowLeft'));
});
