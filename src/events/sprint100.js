import { CONFIG } from '../config.js';
import { LaneRace } from './laneRace.js';
import { StrideTargets } from './strideTargets.js';
import { liveRandom } from '../core/random.js';
import { Runner } from '../athletes/runner.js';
import { kidsMode } from '../core/storage.js';
import { ORANGE, blinkLit, drawPad, drawX } from '../render/pads.js';
import { drawDrop, drawHitRing } from '../render/targetPads.js';
import { isReplayable } from '../online/ghost.js';
import { pickGhost } from '../online/ghosts.js';
import { aiLevel } from '../survival/survival.js';


const LEFT_KEYS = ['ArrowLeft', 'KeyA', 'KeyZ', 'KeyF'];
const RIGHT_KEYS = ['ArrowRight', 'KeyD', 'KeyX', 'KeyJ'];
const DIP_KEYS = ['Space', 'ArrowUp', 'ArrowDown'];

/**
 * 100m Dash controls: ONE green target at a time, on a RANDOM side, but never
 * more than two in a row on the same side (see strideTargets.js). Reading the
 * pattern, not mashing, is what makes you fast.
 *
 * Look and motion (measured from footage of the original):
 * - Each side's target has one fixed spot. The first target simply appears at
 *   GO; every one after that DROPS onto its spot from above: it accelerates like it's falling (ease-in), with a faint trailing
 *   echo of its rim, and stops dead on the spot, with no bounce.
 * - When you hit it, the green body vanishes instantly and its rim is left
 *   behind as a thin white outline that expands and fades.
 * - The circle is only a cue: the hit zone is that whole half of the screen, so
 *   touching just outside the circle still counts.
 * - Only two states: a green target (tap now) or a red ✕ (wrong side, wait).
 *   A wrong tap costs speed and flashes the ✕ on the side you tapped. The
 *   green target stays where it landed; it only drops once.
 * - Nothing is shown during the countdown, and taps then are ignored. The first
 *   thing to appear is the first green target at GO.
 * - In the lean zone both pads show orange: press both together to lean.
 *
 * Every run is recorded. With GHOST turned on in the menu, the fastest one on
 * this phone races again in the lane next to you ("Your best"). A ghost picked
 * on the online leaderboard races whatever the toggle says. In a tournament the
 * ghost is your best tournament's run, in your own lane (see online/ghosts.js).
 */
export class Sprint100 extends LaneRace {
  constructor(ev) {
    super(ev, CONFIG.sprint100);
    // The shared rival levels, with the 100m's slower start (CONFIG.sprint100.ai).
    this.difficulty = { ...this.difficulty, ...aiLevel(CONFIG.sprint100.ai, this.level) };
    this.recordGhost = true;
    this.kids = kidsMode();
  }

  enter() {
    if (this.kids) this.cfg = { ...this.cfg, ...CONFIG.kids.lane };
    const r = this.kids ? CONFIG.kids.radius : CONFIG.sprint100.pads.radius;
    this.pads = { L: { home: { x: 0, y: 0 }, r }, R: { home: { x: 0, y: 0 }, r } };
    this.missSide = null; // side of the last wrong tap (✕ shows there briefly)
    this.missT = -Infinity;
    this.spawnT = -Infinity; // when the current target started dropping in
    this.rings = []; // hit outlines: { side, t0 }
    const like = { runner: CONFIG.runner, dip: CONFIG.dip };
    this.ghostSpec = this.live || !this.ev.ghosts ? null : pickGhost(this.ev, (d) => isReplayable(d, like)); // a live race has real people instead
    super.enter();
    this.judge = new StrideTargets(this.player.runner, this.kids ? { ...CONFIG.sprint100.targets, ...CONFIG.kids.targets } : CONFIG.sprint100.targets);
  }

  makeRunner(startX, isPlayer) {
    if (!this.kids || !isPlayer) return super.makeRunner(startX);
    const r = new Runner({ ...CONFIG.runner, ...CONFIG.kids.mash, ...CONFIG.kids.race }, undefined, startX);
    return r;
  }

  /** The targets' random numbers (`what`: which run of them): live, the same for everyone in the room (core/random.js). */
  targetRandom(what) {
    return liveRandom(this.live, this.stage, what);
  }

  /** Player numbers for the results screen. */
  raceStats() {
    return { hits: this.judge.hits, misses: this.judge.misses, topSpeed: this.playerTopV ?? 0, input: this.inputStats() };
  }

  get target() {
    return this.judge?.target ?? null;
  }

  onResize(view) {
    super.onResize(view);
    const cfg = CONFIG.sprint100.pads;
    const { L, R } = this.pads;
    const y = view.h * cfg.homeY;
    L.home = { x: view.safe.l + cfg.edgeInset + L.r, y };
    R.home = { x: view.w - view.safe.r - cfg.edgeInset - R.r, y };
  }

  onCountdown() {
    this.missSide = null;
    this.rings = [];
    if (this.judge) this.judge.target = null;
  }

  onGo() {
    this.judge.seq.rng = this.targetRandom('targets'); // from the top on every start, so a restart can't put you out of step
    this.judge.start(this.goT);
    this.spawnT = -Infinity; // the first target just appears in place at GO; later ones drop in
  }

  mapInput(e) {
    if (e.type === 'down') return e.x < this.game.view.w / 2 ? 'L' : 'R';
    if (LEFT_KEYS.includes(e.code)) return 'L';
    if (RIGHT_KEYS.includes(e.code)) return 'R';
    if (DIP_KEYS.includes(e.code)) return 'DIP';
    return null;
  }

  onPlayerAction(side, t) {
    if (side === 'DIP') return;
    const result = this.judge.press(side, t);
    if (result === 'hit') {
      this.rings.push({ side, t0: t });
      this.spawnT = t; // the next target drops in right away (even on the same side)
      // Each spot shows one thing at a time: a new target clears a ✕ on its side.
      if (this.judge.target === this.missSide) this.missT = -Infinity;
    } else if (result === 'miss') {
      this.missSide = side; // the green target stays put: no re-drop
      this.missT = t;
      navigator.vibrate?.(40);
    }
    return result;
  }

  updateControls() {
    const now = this.game.time;
    if (this.state === 'race' && this.player.runner.mode === 'run' && this.judge.drop(now)) {
      this.spawnT = now;
      if (this.target === this.missSide) this.missT = -Infinity;
    }
    this.rings = this.rings.filter((ring) => now - ring.t0 < CONFIG.sprint100.pads.hitRing.duration);
  }

  drawControls(ctx) {
    if (this.state !== 'race') return; // nothing during the countdown
    const mode = this.player.runner.mode;
    const now = this.game.time;
    if (mode === 'run' && this.target) {
      drawDrop(ctx, this.pads[this.target], now - this.spawnT, CONFIG.sprint100.pads);
      if (now - this.missT < CONFIG.sprint100.pads.missX) drawX(ctx, this.pads[this.missSide].home.x, this.pads[this.missSide].home.y);
    } else if (mode === 'run' && this.judge.held) {
      for (const p of [this.pads.L, this.pads.R]) drawX(ctx, p.home.x, p.home.y); // kids mode: mashing, so stop a moment
    } else if (mode === 'carry' && !this.kids && blinkLit(now - this.carryT, CONFIG.dip.blink)) {
      // The lean pads blink, as in the original (looks only: a press counts lit or not).
      drawPad(ctx, ORANGE, this.pads.L.home.x, this.pads.L.home.y, this.pads.L.r);
      drawPad(ctx, ORANGE, this.pads.R.home.x, this.pads.R.home.y, this.pads.R.r);
    }
    for (const ring of this.rings) drawHitRing(ctx, this.pads[ring.side], now - ring.t0, CONFIG.sprint100.pads);
  }
}
