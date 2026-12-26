import { LINE_COLORS } from '../events/markLines.js';
import { text, roundRect } from '../core/ui.js';
import { RunwayRenderer, runwayZones } from './runway.js';
import { venueFor } from './venues.js';

// The pit across the lane (0 = near edge, 1 = far edge), and its sections along the mat.
const N0 = 0.12;
const N1 = 0.88;
const SECTIONS = 4;
/** The sloped pads either side of the box: from `from` m up to the mat, `low` to `high` m tall, `wide` of the lane each. */
const PAD = { from: -0.4, low: 0.09, high: 0.5, wide: 0.17 }; // (low and narrow enough to leave the box in view)

/**
 * Pole vault: the long jump's runway (with the colored edge stripes) ending
 * at the plant box (world x = 0), a big landing mat past it and the uprights,
 * as in the original. Heights are drawn at the same scale as the athletes, so
 * the scene can be tall: the vault scene pans the camera up and this renderer
 * draws sky above the stadium.
 */
export class VaultRenderer extends RunwayRenderer {
  constructor(cfg, venue = venueFor()) {
    super(cfg.runway, { from: 0, to: 0 }, runwayZones(cfg), venue);
    this.cfg = cfg;
    this.bar = null; // crossbar height (m), or null: the vault moves it (rising with you, stopping where you go over)
    this.lastHeight = null; // marker on the upright for the last vault (m)
    this.lines = { best: null, record: null }; // the lines to beat (m; events/markLines.js), on the far upright
  }

  drawSky(ctx, view) {
    // Tall enough for the camera to rise into.
    const top = -900;
    const g = ctx.createLinearGradient(0, top, 0, this.L.standsTop + 40);
    g.addColorStop(0, this.venue.sky.high);
    g.addColorStop(1, this.venue.sky.bottom);
    ctx.fillStyle = g;
    // Down to the boards: bleachers (Collegiate, High School) stand in front of this sky, not one of their own.
    ctx.fillRect(0, top, view.w, this.L.boardsTop - top);
  }

  drawStands(ctx, view, camera, opts) {
    return super.drawStands(ctx, view, camera, { sky: false, ...opts });
  }

  drawTrack(ctx, view, camera) {
    const z = (f) => this.zNear + f;
    this.drawRunway(ctx, view, camera, this.cfg.mat.from + 0.3); // it ends at the box, under the mat
    this.drawBox(ctx, view, camera);
  }

  /**
   * The box the pole plants in: a steel trough sunk into the runway, sloping
   * down to its back wall at x = 0 (the same metal as the starting blocks:
   * shiny at the big meets, rusty at home).
   */
  drawBox(ctx, view, camera) {
    const z = (f) => this.zNear + f;
    const B = this.venue.blocks;
    const P = (x, f) => this.project(camera, view, x, z(f));
    ctx.fillStyle = B.railTop; // the rim, flush with the runway
    this.quad(ctx, camera, view, -1, 0.08, z(0.37), z(0.63));
    // The trough narrows and darkens as it deepens.
    const inside = [P(-0.92, 0.4), P(-0.02, 0.44), P(-0.02, 0.56), P(-0.92, 0.6)];
    const g = ctx.createLinearGradient(inside[0].x, 0, inside[1].x, 0);
    g.addColorStop(0, B.railTop);
    g.addColorStop(0.35, B.rail);
    g.addColorStop(1, '#0d1016');
    this.poly(ctx, inside, g);
    // The far wall catches the light, the near lip is a thin dark edge.
    this.poly(ctx, [P(-0.92, 0.6), P(-0.02, 0.6), P(-0.02, 0.56)], 'rgba(255,255,255,0.28)');
    this.poly(ctx, [P(-0.92, 0.4), P(-0.02, 0.4), P(-0.02, 0.44)], 'rgba(0,0,0,0.35)');
  }

  /** Pixels per meter of height at depth z (the athletes' own scale in their lane). */
  hPx(camera, z) {
    return camera.ppm * Math.pow(this.scaleAt(z), 0.2);
  }

  /** Screen point at world x, depth z, height h (m). */
  point(camera, view, x, z, h) {
    const p = this.project(camera, view, x, z);
    return { x: p.x, y: p.y - h * this.hPx(camera, z) };
  }

  poly(ctx, pts, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }

  /**
   * The landing pit, before the athlete: a shadow on the grass, two sloped
   * pads either side of the box, and the mat (`cfg.mat`, where the physics
   * lands you): two layers of foam under a padded, seamed cover.
   */
  drawMat(ctx, view, camera) {
    const m = this.cfg.mat;
    const M = this.venue.mat;
    const zAt = (f) => this.zNear + f;
    const P = (x, f, h) => this.point(camera, view, x, zAt(f), h);
    const face = (pts, fill) => this.poly(ctx, pts, fill);
    const seam = (a, b, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };
    /** Light at the top of a face, dark at the bottom, over its own color. */
    const shadeDown = (pts, top, bottom, light, dark) => {
      const g = ctx.createLinearGradient(0, top, 0, bottom);
      g.addColorStop(0, `rgba(255,255,255,${light})`);
      g.addColorStop(0.45, 'rgba(255,255,255,0)');
      g.addColorStop(0.55, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${dark})`);
      face(pts, g);
    };
    ctx.save();
    ctx.lineCap = 'butt';

    // Shadows on the ground, softer further out: the mat's, and the sloped pads'.
    const pads = [[1 - PAD.wide - N0, N1], [N0, N0 + PAD.wide]]; // the far one first
    for (const [out, a] of [[0.22, 0.1], [0.1, 0.16]]) {
      const shadow = (x0, x1, f0, f1) => face([P(x0, f0, 0), P(x1, f0, 0), P(x1, f1, 0), P(x0, f1, 0)], `rgba(0,0,0,${a})`);
      shadow(m.from, m.to + out * 1.6, N0 - out * 0.35, N1 + 0.02);
      for (const [f0] of pads) shadow(PAD.from - out, m.from, f0 - out * 0.35, f0 + 0.05);
    }

    // The ends of the mat, whichever the camera sees.
    for (const x of [m.from, m.to]) {
      const end = [P(x, N0, 0), P(x, N1, 0), P(x, N1, m.height), P(x, N0, m.height)];
      face(end, M.side);
      shadeDown(end, end[2].y, end[0].y, 0.04, 0.3);
    }

    // The sloped pads either side of the box.
    for (const [f0, f1] of pads) {
      const top = [P(PAD.from, f0, PAD.low), P(m.from, f0, PAD.high), P(m.from, f1, PAD.high), P(PAD.from, f1, PAD.low)];
      const side = [P(PAD.from, f0, 0), P(m.from, f0, 0), top[1], top[0]];
      const nose = [P(PAD.from, f0, 0), top[0], top[3], P(PAD.from, f1, 0)];
      face(nose, M.side);
      face(side, M.front);
      shadeDown(side, top[1].y, side[0].y, 0.08, 0.28);
      face(top, M.topBand);
      const g = ctx.createLinearGradient(top[0].x, 0, top[1].x, 0); // darker where it tucks in under the mat
      g.addColorStop(0, 'rgba(255,255,255,0.12)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.04)');
      g.addColorStop(1, 'rgba(0,0,0,0.3)');
      face(top, g);
      seam(top[0], top[1], 1.5, 'rgba(255,255,255,0.35)');
    }

    // The front: two layers of foam, each rounded by its shading, in sections.
    const split = m.height * 0.42;
    for (const [h0, h1, dark] of [[0, split, 0.34], [split, m.height, 0.2]]) {
      const layer = [P(m.from, N0, h0), P(m.to, N0, h0), P(m.to, N0, h1), P(m.from, N0, h1)];
      face(layer, M.front);
      shadeDown(layer, layer[2].y, layer[0].y, 0.14, dark);
    }
    seam(P(m.from, N0, split), P(m.to, N0, split), 1.5, M.handle);
    const step = (m.to - m.from) / SECTIONS;
    for (let i = 1; i < SECTIONS; i++) {
      const x = m.from + i * step;
      seam(P(x, N0, 0), P(x, N0, m.height), 1.5, M.handle);
      seam(P(x + 0.025, N0, 0), P(x + 0.025, N0, m.height), 1, 'rgba(255,255,255,0.12)');
    }
    // Carrying straps on the lower layer, the name across the upper one.
    const px = this.hPx(camera, zAt(N0));
    ctx.lineCap = 'round';
    for (let i = 0; i < SECTIONS; i++) {
      const x = m.from + (i + 0.5) * step;
      seam(P(x - 0.17, N0, split * 0.52), P(x + 0.17, N0, split * 0.52), 4, M.handle);
      seam(P(x - 0.15, N0, split * 0.56), P(x + 0.15, N0, split * 0.56), 1, 'rgba(255,255,255,0.22)');
    }
    ctx.lineCap = 'butt';
    const name = P((m.from + m.to) / 2, N0, (split + m.height) / 2 - 0.03);
    text(ctx, 'TRACK ROYALE', name.x, name.y, { size: Math.max(9, 0.32 * px), align: 'center', color: M.topBand, shadow: false });

    // The top: a cover edged in the side's color, padded sections, light from the far side.
    const T0 = N0 + 0.055;
    const T1 = N1 - 0.045;
    const h = m.height;
    const cover = [P(m.from, N0, h), P(m.to, N0, h), P(m.to, N1, h), P(m.from, N1, h)];
    face(cover, M.front);
    face(cover, 'rgba(255,255,255,0.1)');
    face([P(m.from + 0.2, T0, h), P(m.to - 0.2, T0, h), P(m.to - 0.2, T1, h), P(m.from + 0.2, T1, h)], M.top);
    const mid = (T0 + T1) / 2;
    const inner = (m.to - m.from - 0.4) / SECTIONS;
    for (let i = 0; i < SECTIONS; i++) {
      const x0 = m.from + 0.2 + i * inner;
      for (const [f0, f1] of [[mid, T1], [T0, mid]]) {
        // Each section puffs up: lighter toward its far edge, darker into its near seam.
        const sec = [P(x0, f0, h), P(x0 + inner, f0, h), P(x0 + inner, f1, h), P(x0, f1, h)];
        shadeDown(sec, sec[2].y, sec[0].y, 0.16, 0.1);
      }
    }
    for (let i = 1; i < SECTIONS; i++) {
      const x = m.from + 0.2 + i * inner;
      seam(P(x, T0, h), P(x, T1, h), 5, 'rgba(0,0,0,0.06)');
      seam(P(x, T0, h), P(x, T1, h), 1.5, 'rgba(0,0,0,0.22)');
    }
    seam(P(m.from + 0.2, mid, h), P(m.to - 0.2, mid, h), 1.5, 'rgba(0,0,0,0.2)');
    // Piping along the front edge.
    seam(cover[0], cover[1], 3.5, M.topBand);
    ctx.restore();
  }

  /** Where a vault of `mark` m crosses the bar: your body's height there (vaultPhysics.js). */
  drawnHeight(mark) {
    return mark / (this.cfg.physics?.markScale ?? 1);
  }

  /** One upright (yellow post) at depth z, from the ground to above the lines to beat and the bar. */
  drawPost(ctx, view, camera, z, labels) {
    const x = this.cfg.uprightX;
    const base = this.point(camera, view, x, z, 0);
    const top = this.point(camera, view, x, z, Math.max(7.4, this.drawnHeight(Math.max(this.lines.record ?? 0, this.lines.best ?? 0)) + 0.5, (this.bar ?? 0) + 0.5));
    const w = Math.max(3, 0.07 * this.hPx(camera, z));
    const U = this.venue.upright;
    // The far one stands behind the mat, which hides its foot.
    if (labels) base.y = Math.min(base.y, this.point(camera, view, x, this.zNear + N1, this.cfg.mat.height).y);
    else this.drawFoot(ctx, view, camera, z);
    // A sleeve with a thinner mast sliding out of it, rounded by a light and a dark edge.
    const joint = Math.min(base.y, this.point(camera, view, x, z, 2.6).y);
    for (const [y0, y1, wide] of [[top.y, joint, w * 0.8], [joint, base.y, w * 1.25]]) {
      ctx.fillStyle = U.post;
      ctx.fillRect(base.x - wide / 2, y0, wide, y1 - y0);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(base.x - wide * 0.28, y0, wide * 0.22, y1 - y0);
      ctx.fillStyle = U.shade;
      ctx.fillRect(base.x + wide * 0.2, y0, wide * 0.3, y1 - y0);
    }
    ctx.fillStyle = U.shade;
    if (joint < base.y) ctx.fillRect(base.x - w * 0.85, joint - 3, w * 1.7, 6); // the clamp
    ctx.fillRect(base.x - w * 0.55, top.y - 2, w * 1.1, 4); // the cap
    if (!labels) this.drawPad(ctx, view, camera, z);
    if (this.bar != null) {
      // The slide that carries the bar.
      const c = this.point(camera, view, x, z, this.bar);
      ctx.fillStyle = '#20242c';
      ctx.fillRect(c.x - w * 0.9, c.y - 2, w * 1.8, 9);
    }
    if (!labels) return;
    // The lines to beat, sticking out from the far post where a vault that high crosses it: your
    // body flies higher than your mark (physics.markScale), so no meter marks (they'd be wrong).
    for (const line of ['record', 'best']) {
      if (this.lines[line] == null) continue;
      const p = this.point(camera, view, x, z, this.drawnHeight(this.lines[line]));
      ctx.fillStyle = 'rgba(10,20,40,0.35)';
      ctx.fillRect(p.x + w / 2, p.y + 2, 34, 2);
      ctx.fillStyle = LINE_COLORS[line];
      ctx.fillRect(p.x + w / 2, p.y - 2, 34, 4);
      if (line !== 'record') continue;
      ctx.fillRect(p.x + w / 2 + 34, p.y - 8, 26, 16);
      text(ctx, 'WR', p.x + w / 2 + 47, p.y + 0.5, { size: 11, color: '#fff' });
    }
    if (this.lastHeight != null) {
      const p = this.point(camera, view, x, z, this.lastHeight);
      ctx.fillStyle = '#ff4b3e';
      ctx.beginPath();
      ctx.moveTo(p.x - w / 2 - 2, p.y);
      ctx.lineTo(p.x - w / 2 - 14, p.y - 7);
      ctx.lineTo(p.x - w / 2 - 14, p.y + 7);
      ctx.closePath();
      ctx.fill();
    }
  }

  /** The near post's steel foot, flat on the grass. */
  drawFoot(ctx, view, camera, z) {
    const x = this.cfg.uprightX;
    const P = (dx, dz, h) => this.point(camera, view, x + dx, z + dz, h);
    this.poly(ctx, [P(-0.62, -0.05, 0), P(0.66, -0.05, 0), P(0.66, 0.04, 0), P(-0.62, 0.04, 0)], 'rgba(0,0,0,0.25)');
    this.poly(ctx, [P(-0.55, -0.035, 0.09), P(0.55, -0.035, 0.09), P(0.55, 0.035, 0.09), P(-0.55, 0.035, 0.09)], this.venue.blocks.rail);
    this.poly(ctx, [P(-0.55, 0.02, 0.09), P(0.55, 0.02, 0.09), P(0.55, 0.035, 0.09), P(-0.55, 0.035, 0.09)], 'rgba(255,255,255,0.2)');
    this.poly(ctx, [P(-0.55, -0.035, 0), P(0.55, -0.035, 0), P(0.55, -0.035, 0.09), P(-0.55, -0.035, 0.09)], this.venue.mat.handle);
  }

  /** The foam pad wrapped round the foot of the near post. */
  drawPad(ctx, view, camera, z) {
    const M = this.venue.mat;
    const a = this.point(camera, view, this.cfg.uprightX, z, 1.25);
    const b = this.point(camera, view, this.cfg.uprightX, z, 0.09);
    const w = 0.3 * this.hPx(camera, z);
    const g = ctx.createLinearGradient(a.x - w / 2, 0, a.x + w / 2, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.3)');
    g.addColorStop(1, 'rgba(0,0,0,0.35)');
    for (const fill of [M.top, g]) {
      ctx.fillStyle = fill;
      roundRect(ctx, a.x - w / 2, a.y, w, b.y - a.y, w * 0.3);
      ctx.fill();
    }
    ctx.fillStyle = M.handle;
    for (const k of [0.22, 0.72]) ctx.fillRect(a.x - w / 2, a.y + (b.y - a.y) * k, w, 3); // straps
  }

  /** Far post and the crossbar: before the athlete. */
  drawUprightsBack(ctx, view, camera) {
    const zF = this.zNear + 0.95;
    const zN = this.zNear + 0.05;
    this.drawPost(ctx, view, camera, zF, true);
    if (this.bar != null) {
      const a = this.point(camera, view, this.cfg.uprightX, zF, this.bar);
      const b = this.point(camera, view, this.cfg.uprightX, zN, this.bar);
      // Striped red and white with a dark edge, so it reads against the sky (seen end-on it's short).
      const line = (color, width, dash = []) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      };
      const stripe = Math.hypot(b.x - a.x, b.y - a.y) / 6;
      ctx.save();
      ctx.lineCap = 'round';
      line('rgba(10,20,40,0.6)', 8);
      ctx.lineCap = 'butt';
      line('#fff', 5);
      line('#e8281e', 5, [stripe, stripe]);
      line('rgba(255,255,255,0.35)', 1.5); // a shine along it
      ctx.restore();
    }
  }

  /** Near post: after the athlete. */
  drawUprightsFront(ctx, view, camera) {
    this.drawPost(ctx, view, camera, this.zNear + 0.05, false);
  }
}
