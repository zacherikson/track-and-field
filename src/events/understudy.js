import { heightOf } from '../athletes/roster.js';
import { CONFIG } from '../config.js';

/**
 * ACTS OUT A COMPUTER RIVAL'S ATTEMPT, off screen, for the round's replay. A
 * rival's mark comes from the event's physics with the numbers they drew (`how`:
 * their speed and timing; rivalJump, rivalVault, rivalThrow). Here a second copy
 * of the event scene, with nothing drawn and no sound, runs in at that speed and
 * presses at those moments, and records itself as yours does: the same physics,
 * so it goes just as far, moving just as you would.
 *
 * The scene says how with `act(how)`: called every step, it presses when it's time.
 */
const STEP = CONFIG.loop.fixedStep;
const FRAME = 4; // steps a recorded frame: 30 a second
const LONGEST = 12; // s

const nothing = () => {};
const gradient = { addColorStop: nothing };
/** A canvas that draws nothing. */
const BLANK = new Proxy({}, { get: (_, k) => (k === 'measureText' ? () => ({ width: 0 }) : /^create/.test(k) ? () => gradient : nothing), set: () => true });

export class Understudy {
  constructor(scene) {
    const sc = new scene.constructor(scene.ev);
    sc.game = { time: 0, view: scene.game.view, input: { consume: () => [], clear: nothing } };
    sc.replays = false;
    sc.kids = false; // a rival: they compete as ever
    sc.buzz = nothing;
    sc.setState = function (s) {
      this.state = s;
      this.stateT = this.now;
    };
    sc.enter();
    sc.rivals = [];
    for (const k of ['drawControls', 'drawHUD', 'drawReferee', 'drawSpark', 'drawGhost']) sc[k] = nothing;
    for (const k of ['draw', 'drawMat', 'drawUprightsBack', 'drawUprightsFront']) sc.track[k] = nothing;
    sc.showMark = () => (this.over = true);
    this.sc = sc;
  }

  /** Works through one attempt, `steps` at a time (a generator); returns its recording. `from`: m behind the line to start. */
  *record(how, colors, from, steps = 40) {
    const { sc } = this;
    this.over = false;
    sc.round = 0;
    sc.player.colors = colors;
    if (sc.figH != null) sc.figH = CONFIG.figure.height * (sc.tall = heightOf(colors));
    sc.startRound();
    sc.runner.x = -from;
    sc.runner.v = how.v;
    sc.runner.phase = Math.random() * 6;
    sc.runner.hold();
    sc.camera.snapTo(-from);
    sc.setState('run');
    const t0 = sc.game.time;
    for (let n = 1; !this.over && sc.game.time - t0 < LONGEST; n++) {
      if (sc.state === 'flight') break; // the javelin's away: the rest is in the field
      if (sc.state === 'run') sc.runner.v = how.v;
      sc.act(how);
      sc.update(STEP, sc.game.time);
      sc.game.time += STEP;
      if (n % FRAME === 0 && !this.over && sc.state !== 'flight') sc.render(BLANK, sc.game.view);
      if (n % steps === 0) yield;
    }
    return { data: sc.ghost.tracer.data(null), mark: sc.mark?.mark ?? sc.shot?.path?.mark ?? null };
  }
}
