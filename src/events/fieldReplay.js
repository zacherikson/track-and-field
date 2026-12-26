import { text, roundRect } from '../core/ui.js';
import { heightOf } from '../athletes/roster.js';
import { CONFIG } from '../config.js';
import { serverNow } from '../online/live.js';
import * as audio from '../core/audio.js';
import { fieldBest } from './markLines.js';
import { lineUp } from './replayRules.js';
import { Understudy } from './understudy.js';

/**
 * THE ROUND'S REPLAY in the long jump, pole vault and javelin, as in the
 * original: after each round everyone's attempt again, all at once, worst to
 * best (replayRules.js), each mark coming up as they land. A tap skips it.
 * You, and the other live players, are played back from the frames recorded as
 * you went (online/trace.js); a computer rival's are acted out off screen while
 * your own attempt finishes (understudy.js).
 *
 * Offline it comes between your landing and the marks. Live, everyone has gone
 * by the time the next round's start is known, so it plays in the wait for it,
 * if there's time; the last round goes straight to the late hits.
 *
 * The scene provides:
 *   replaySpec        { from, line, tail, miss }: m before x = 0 the first picks up; where a foul on foot shows; s it holds after the last mark; what no mark's called
 *   rivalTry(rival)   a computer rival's attempt: { mark, how } or { foul/fail: true, how }
 *   act(how)          see understudy.js
 *   replayStart(rp), replayStep(rp, dt), replayLand(rp, entry), and maybe replayPlan(rp) (changes when marks come up), replayEnd(rp)
 *   renderReplay(ctx, view)
 */
const SKIP_AFTER = 0.3; // s before a tap skips it (the tap that ended your attempt doesn't)
const LIVE_LOOK = 1.2; // s at the marks before a live replay
const LIVE_SPARE = 0.4; // s it has to be over before the next round
const TAG = 1.7; // s a mark stays over its athlete

export class FieldReplay {
  constructor(scene) {
    this.scene = scene;
    this.reset();
  }

  /** A new round (even if it cuts a replay short). */
  reset() {
    if (this.on) this.end();
    this.tries = null; // the computer rivals' attempts this round: [{ rival, result, data }]
    this.work = null;
    this.list = []; // who's in it, in order (replayRules.js lineUp)
    this.on = false;
    this.shown = false;
  }

  get wanted() {
    const sc = this.scene;
    return sc.replays !== false && sc.rivals.length > 0;
  }

  // ------------------------------------------------------- the rivals' attempts

  /** Your attempt is decided: works out the rivals' and acts them out, a little each step. */
  prepare() {
    if (this.scene.replays === false) return; // nothing to show them in: tryAll() will do
    this.start();
    this.work.next();
  }

  start() {
    if (this.tries) return;
    const sc = this.scene;
    this.tries = sc.rivals.filter((r) => !r.live).map((rival) => ({ rival, result: sc.rivalTry(rival), data: null }));
    this.work = this.act();
  }

  *act() {
    const sc = this.scene;
    const from = sc.replaySpec.from + 21; // the last to go picks up 20 m behind the first
    for (const t of this.tries) {
      if (!sc.understudy) {
        sc.understudy = new Understudy(sc);
        yield;
      }
      t.data = (yield* sc.understudy.record(t.result.how, t.rival.colors, from)).data;
    }
  }

  /** The rivals' marks go on the board (acting out whatever's left, if there's a replay to show it in). */
  tryAll() {
    this.start();
    if (this.wanted) while (!this.work.next().done);
    for (const t of this.tries) t.rival.jumps.push(t.result);
  }

  // ------------------------------------------------------------------ playing it

  /** Everyone's attempt this round. */
  entries() {
    const sc = this.scene;
    const n = sc.round - 1;
    const mark = (r) => (Number.isFinite(r?.mark) ? r.mark : null);
    const out = [{ name: 'YOU', isPlayer: true, colors: sc.player.colors, mark: mark(sc.player.jumps[n]), data: sc.ghost.tracer.data(null) }];
    for (const t of this.tries ?? []) out.push({ name: t.rival.name, colors: t.rival.colors, mark: mark(t.result), data: t.data });
    for (const p of sc.rivals) if (p.live && p.jumps[n]) out.push({ name: p.name, live: true, colors: p.colors, mark: mark(p.jumps[n]), data: p.trace?.data });
    return out;
  }

  /** Starts it, with `within` s to spare. False if there's nothing to show, or no time. */
  begin(t, within = Infinity) {
    const sc = this.scene;
    if (!this.wanted || this.shown) return false;
    const list = lineUp(this.entries(), sc.replaySpec);
    if (list.length < 2) return false;
    this.list = list;
    list.forEach((e, i) => {
      e.landed = false;
      e.dy = ((i * 5) % 7) * 2 - 6; // px nearer or further on the runway: they don't all run on one line
    });
    sc.replayPlan?.(this);
    this.length = list[list.length - 1].shownAt + (sc.replaySpec.tail ?? 1.8);
    if (this.length > within) return false;
    this.t0 = t;
    this.t = 0;
    this.shown = true;
    this.on = true;
    this.kept = { x: sc.camera.x, lines: sc.lines };
    sc.lines = sc.lines.again(); // as they were before the round: each mark moves them in turn
    sc.replayStart(this);
    return true;
  }

  /** Live, at the marks: starts it once everyone's done and there's time before the next round. */
  beginLive(t) {
    const sc = this.scene;
    const wait = sc.liveField?.wait;
    if (!wait || this.shown || t - sc.stateT < LIVE_LOOK) return false;
    const start = sc.live.startOf(wait.stage);
    return start != null && this.begin(t, (start - serverNow()) / 1000 - LIVE_SPARE);
  }

  /** One step. True when it's over. */
  update(dt, t) {
    this.t = t - this.t0;
    const sc = this.scene;
    for (const e of this.list) {
      if (e.landed || this.t < e.shownAt) continue;
      e.landed = true;
      sc.replayLand(this, e);
      if (e.mark != null) sc.lines.result(e.mark, t, e.isPlayer || e.live);
      if (e.place === 1) audio.onState('landed', { mark: e.mark, foul: e.mark == null });
    }
    sc.replayStep(this, dt);
    return this.t >= this.length;
  }

  /** A tap: skip it? */
  get skippable() {
    return this.t >= SKIP_AFTER;
  }

  end() {
    const sc = this.scene;
    this.on = false;
    sc.camera.x = this.kept.x;
    sc.replayEnd?.(this);
    sc.lines = this.kept.lines;
    sc.lines.hold(fieldBest([sc.player, ...sc.rivals], (a) => sc.best(a)));
  }

  /** Everyone as they are now, back to front, as FieldGhost figures: { frame, colors, dy, alpha, gone, entry }. */
  figures() {
    const out = this.list.map((e) => {
      const at = e.t0 + this.t;
      const end = e.play.duration;
      const old = this.t - e.shownAt - TAG;
      return {
        entry: e,
        solid: true,
        colors: e.colors,
        dy: e.dy,
        frame: e.play.at(Math.min(at, end)),
        gone: at > end - 0.02, // the recording's run out: they stay as they were, but nothing's still flying
        alpha: old > 0 && e.place > 1 ? Math.max(0.3, 1 - old * 2) : 1, // out of the way of the next
      };
    });
    return out.sort((a, b) => a.dy - b.dy);
  }

  // -------------------------------------------------------------------- drawing

  /** Names over the runners, and each mark as it comes in; a new one pushes the last ones up. `head(fig)` -> { x, y }: the top of their head. */
  drawTags(ctx, figs, head) {
    const boxes = [];
    for (const f of [...figs].sort((a, b) => b.entry.shownAt - a.entry.shownAt)) {
      const e = f.entry;
      const p = head(f);
      const age = this.t - e.shownAt;
      if (!e.landed) {
        const w = e.name.length * 8 + 6;
        const y = p.y - 10;
        if (f.frame.e > 0.1 || f.gone || boxes.some((b) => Math.abs(b.x - p.x) < (b.w + w) / 2 && Math.abs(b.y - y) < (b.h + 16) / 2)) continue;
        boxes.push({ x: p.x, y, w, h: 16 });
        text(ctx, e.name, p.x, y, { size: 13, color: e.isPlayer ? '#ffb400' : 'rgba(255,255,255,0.9)', shadow: true });
      } else if (age < TAG || e.place === 1) this.drawMark(ctx, e, p.x, p.y - 18, age, boxes);
    }
  }

  drawMark(ctx, e, x, y, age, boxes) {
    const label = e.mark == null ? this.scene.replaySpec.miss : `${e.mark.toFixed(2)} m`;
    const full = e.place === 1 ? 24 : 18;
    const size = Math.round(full * (1 + 0.35 * Math.max(0, 1 - age / 0.15)));
    const w = label.length * full * 0.58 + 16;
    for (const b of boxes) if (Math.abs(b.x - x) < (b.w + w) / 2 + 4 && Math.abs(b.y - y) < (b.h + full * 1.5) / 2 + 3) y = b.y - (b.h + full * 1.5) / 2 - 3;
    boxes.push({ x, y, w, h: full * 1.5 });
    roundRect(ctx, x - w / 2, y - size * 0.75, w, size * 1.5, 7);
    ctx.fillStyle = e.mark == null ? 'rgba(200,30,30,0.92)' : e.place === 1 ? '#ffb400' : 'rgba(12,22,44,0.88)';
    ctx.fill();
    text(ctx, label, x, y + 1, { size, color: e.place === 1 && e.mark != null ? '#1b2433' : '#fff' });
  }

  /** REPLAY (blinking, as in the original), the round's marks as they come in, best on top, and ▶▶. */
  drawHUD(ctx, view) {
    const s = view.safe;
    if (this.t % 1 < 0.65) text(ctx, 'REPLAY', view.w / 2, 30 + s.t, { size: 26, color: '#fff', shadow: true });
    const x = 12 + s.l;
    const y = 8 + s.t;
    const n = this.list.length;
    const row = Math.min(24, 230 / n);
    roundRect(ctx, x, y, 208, n * row + 12, 10);
    ctx.fillStyle = 'rgba(12,22,44,0.72)';
    ctx.fill();
    for (const e of this.list) {
      const at = y + 6 + (e.place - 0.5) * row;
      text(ctx, `${e.place}`, x + 18, at, { size: 13, color: 'rgba(255,255,255,0.55)' });
      if (!e.landed) continue;
      ctx.fillStyle = e.colors.shirt;
      ctx.fillRect(x + 32, at - 7, 4, 14);
      text(ctx, e.name, x + 43, at, { size: 14, align: 'left', weight: e.isPlayer ? 800 : 600, color: e.isPlayer ? '#ffb400' : '#fff', maxWidth: 100 });
      text(ctx, e.mark == null ? 'X' : e.mark.toFixed(2), x + 197, at, { size: 14, align: 'right', color: e.mark == null ? '#ff7a70' : '#fff' });
    }
    const hint = this.scene.liveField?.hint();
    if (hint) text(ctx, hint, view.w / 2, 58 + s.t, { size: 15, color: 'rgba(255,255,255,0.9)', shadow: true });
    const bx = view.w - s.r - 38;
    const by = view.h - s.b - 34;
    ctx.fillStyle = 'rgba(12,22,44,0.85)';
    ctx.beginPath();
    ctx.arc(bx, by, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    for (const dx of [-11, 1]) {
      ctx.beginPath();
      ctx.moveTo(bx + dx, by - 9);
      ctx.lineTo(bx + dx + 11, by);
      ctx.lineTo(bx + dx, by + 9);
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** m a figure stands tall. */
export const tallOf = (colors) => CONFIG.figure.height * heightOf(colors);
