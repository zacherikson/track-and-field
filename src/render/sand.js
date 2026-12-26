import { clamp, rand } from '../core/math.js';

/**
 * THE LONG JUMP'S SAND: the raked pit, what a landing digs in it (heels in, a
 * furrow where you slide, a dent where you go down on your face), and the sand
 * it throws up. Looks only: nothing here changes a mark.
 *
 * Depths (`z`) are across the runway's one lane, 0 = its near edge, 1 = far;
 * you come down the middle (0.5). Colors come from the venue's sand.
 */
const MID = 0.5;
const GRAVITY = 9.8; // m/s²
const MAX_GRAINS = 420; // in the air at once
const MAX_SPECKS = 170; // left lying on the pit

/** `hex` darker (k < 1) or toward white (k > 1: 1.5 = half way). */
const tones = new Map();
export function tone(hex, k) {
  const key = hex + k;
  if (!tones.has(key)) {
    const n = parseInt(hex.slice(1), 16);
    const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(k <= 1 ? v * k : v + (255 - v) * (k - 1)));
    tones.set(key, `rgb(${c.join(',')})`);
  }
  return tones.get(key);
}

/** The same "random" 0..1 every time for a whole number (the pit doesn't shimmer as it scrolls). */
const hash = (n) => {
  const s = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Smoothly varying `hash` along x (m), `per` steps a metre. */
const wobble = (x, per, seed) => {
  const i = Math.floor(x * per);
  const q = x * per - i;
  return hash(i + seed) * (1 - q) + hash(i + 1 + seed) * q;
};

/** The pit's surface over world x `from`..`to`, depth z0..z1: rake lines and loose grains. `at(x, z)` -> screen. */
export function drawRaked(ctx, at, [l, r], pit, [z0, z1], sand) {
  const from = Math.max(pit.from, l);
  const to = Math.min(pit.to, r);
  if (to <= from) return;
  // The rim's shadow along the far side: the sand lies a little below it.
  const line = (z, off) => {
    ctx.beginPath();
    for (let x = from; ; x = Math.min(to, x + 0.5)) {
      const p = at(x, z + (wobble(x, 1, z * 100) - 0.5) * 0.012);
      if (x === from) ctx.moveTo(p.x, p.y + off);
      else ctx.lineTo(p.x, p.y + off);
      if (x >= to) break;
    }
    ctx.stroke();
  };
  ctx.lineWidth = 3;
  ctx.strokeStyle = tone(sand, 0.86);
  line(z1 - 0.012, 1);
  // Raked: short, broken scratches along the pit.
  ctx.lineWidth = 1;
  for (const [k, seed, dy] of [[0.93, 900, 0], [1.16, 900, 1.1]]) {
    ctx.strokeStyle = tone(sand, k);
    ctx.beginPath();
    for (let i = Math.floor(from * 9) - 9; i < to * 9; i++) {
      const x = Math.max(from, i / 9);
      const end = Math.min(to, i / 9 + 0.35 + 0.9 * hash(i + seed));
      if (end <= x) continue;
      const z = z0 + 0.03 + hash(i * 7 + seed + 2) * (z1 - z0 - 0.06);
      const a = at(x, z);
      const b = at(end, z);
      ctx.moveTo(a.x, a.y + dy);
      ctx.lineTo(b.x, b.y + dy);
    }
    ctx.stroke();
  }
  for (const [k, seed] of [[0.84, 0], [1.4, 5000]]) {
    ctx.fillStyle = tone(sand, k);
    for (let i = Math.floor(from * 5); i < to * 5; i++) {
      const x = (i + hash(i + seed)) / 5;
      if (x < from || x > to) continue;
      const p = at(x, z0 + 0.02 + hash(i * 3 + seed + 1) * (z1 - z0 - 0.04));
      ctx.fillRect(p.x, p.y, 1.6, 1.3);
    }
  }
}

const NEAR_HEAP = 0.5; // how far the heap reaches back past the heels, x its width: under half a line to beat

/** Scooped-out troughs with soft, heaped edges, run together where they overlap. `dents`: [x0, x1 (m), half (depth either side of the middle)]. */
function hollows(ctx, at, dents, sand, seed) {
  const layer = (grow, dy, k) => dents.forEach((d, i) => shape(...d, grow, dy, k, seed + i * 9));
  const shape = (x0, x1, half, grow, dy, k, seed) => {
    const a = x0 - grow * (grow > 0 ? NEAR_HEAP : 1.5); // hardly any behind you: that's the edge a jump is measured to
    const b = x1 + grow * 2.5; // most of it is pushed ahead of you
    const xs = [0, 0.02, 0.06, 0.12, 0.2].map((d) => a + d);
    for (let x = Math.ceil((a + 0.21) / 0.12) * 0.12; x < b - 0.21; x += 0.12) xs.push(x);
    xs.push(...[0.2, 0.12, 0.06, 0.02, 0].map((d) => b - d));
    const h = (x, s) => {
      const e = clamp(Math.min((x - a) / 0.16, (b - x) / 0.3), 0, 1); // rounded ends, blunter where the heels went in
      return (half + grow) * Math.sqrt(e * (2 - e)) * (0.62 + 0.5 * wobble(x, 2.2, s) + 0.26 * wobble(x, 7, s + 20));
    };
    const top = xs.map((x) => at(x, MID + h(x, seed)));
    const low = xs.map((x) => at(x, MID - h(x, seed + 50))).reverse();
    const pts = [...top, ...low];
    ctx.fillStyle = tone(sand, k);
    ctx.beginPath();
    pts.forEach((p, i) => {
      const n = pts[(i + 1) % pts.length];
      const mid = [(p.x + n.x) / 2, (p.y + n.y) / 2 + dy];
      if (i) ctx.quadraticCurveTo(p.x, p.y + dy, ...mid);
      else ctx.moveTo(...mid);
    });
    ctx.closePath();
    ctx.fill();
  };
  layer(0.055, 2, 0.93); // the heap's shadow
  layer(0.05, 0, 1.1); // the heap round it, lighter to its crest
  layer(0.028, 0, 1.24);
  layer(0, 0, 0.8); // the far wall, in shade
  layer(-0.014, 2, 0.87);
  layer(-0.028, 3.5, 0.92); // the floor
}

/**
 * What a landing dug, starting right on the mark (as a real jump is measured: to the nearest
 * break in the sand). `m`: { x: where the heels went in, x1: how far the slide
 * has got, face: [from, to] of a body flat in it (or null) }, in m.
 */
export function drawDug(ctx, at, pit, m, sand) {
  const x0 = Math.max(pit.from, m.x);
  const x1 = Math.min(pit.to - 0.15, m.x1 ?? m.x + 0.25);
  const seed = Math.round(m.x * 100);
  const dents = [[x0, x1, 0.078]];
  if (m.face) dents.push([Math.max(x0, m.face[0] - 0.3), Math.min(pit.to - 0.1, m.face[1]), 0.095]);
  hollows(ctx, at, dents.filter(([a, b]) => b > a), sand, seed);
}

/** The near lip of the sand over whatever is in it at x (m), `w` m wide: drawn after the body, so it sits in, not on. */
export function drawLip(ctx, at, x, w, px, sand, k = 1) {
  if (k <= 0) return;
  const p = at(x, MID);
  const n = 9;
  const half = (w / 2) * px;
  for (const [dy, t] of [[1.5, 0.94], [0, 1.16]]) {
    ctx.fillStyle = tone(sand, t);
    ctx.beginPath();
    ctx.moveTo(p.x - half, p.y + 11 + dy);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const h = Math.sin(Math.PI * u) * (5 + 4 * hash(i + Math.round(x))) * k;
      ctx.lineTo(p.x - half + u * 2 * half, p.y + 10 - h + dy);
    }
    ctx.lineTo(p.x + half, p.y + 11 + dy);
    ctx.quadraticCurveTo(p.x, p.y + 15 + dy, p.x - half, p.y + 11 + dy);
    ctx.fill();
  }
}

/** Sand in the air: grains that arc up and drop back onto the pit, where they stay, and a low haze of dust. */
export class SandSpray {
  constructor() {
    this.grains = []; // { x, z, y, vx, vz, vy, r (m), shade }
    this.dust = []; // { x, y, vx, vy, r (m), age, life, near }
    this.specks = []; // { x, z, r, shade }: come to rest
  }

  /** `n` grains thrown from x (give or take `spread` m), at up to `up` m/s, carried on at about `along` m/s. */
  burst(x, n, { up = 4.5, along = 2, spread = 0.2, y = 0 } = {}) {
    for (let i = 0; i < n && this.grains.length < MAX_GRAINS; i++) {
      const s = 0.35 + 0.65 * Math.random(); // more of it low
      this.grains.push({
        x: x + rand(-spread, spread),
        z: MID + rand(-0.06, 0.06),
        y: y * Math.random(),
        vx: along * rand(-0.15, 1.4),
        vz: rand(-0.3, 0.3),
        vy: up * rand(0.2, 1) * s,
        r: Math.random() < 0.1 ? rand(0.03, 0.048) : rand(0.012, 0.028),
        shade: Math.floor(Math.random() * 3),
      });
    }
  }

  /** A puff of the fine stuff, hanging low. */
  haze(x, n, { along = 1, spread = 0.3, size = 0.3 } = {}) {
    for (let i = 0; i < n && this.dust.length < 24; i++) {
      this.dust.push({ x: x + rand(-spread, spread), y: rand(0.02, 0.15), vx: along * rand(0, 1), vy: rand(0.15, 0.6), r: size * rand(0.6, 1.2), age: 0, life: rand(0.5, 1), near: Math.random() < 0.35 });
    }
  }

  update(dt) {
    const up = [];
    for (const g of this.grains) {
      g.vy -= GRAVITY * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z = clamp(g.z + g.vz * dt, 0.18, 0.82);
      if (g.y > 0 || g.vy > 0) up.push(g);
      else if (this.specks.length < MAX_SPECKS) this.specks.push({ x: g.x, z: g.z, r: Math.min(g.r, 0.022), shade: g.shade });
    }
    this.grains = up;
    for (const d of this.dust) {
      d.age += dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vx *= 1 - 2.5 * dt;
      d.vy *= 1 - 2 * dt;
    }
    this.dust = this.dust.filter((d) => d.age < d.life);
  }

  /** `near`: the half in front of you (draw it after the body). `px`: pixels a metre. */
  draw(ctx, at, px, sand, near) {
    const n = parseInt(sand.slice(1), 16);
    const rgb = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * 0.45)).join(',');
    for (const d of this.dust) {
      if (d.near !== near) continue;
      const u = d.age / d.life;
      const p = at(d.x, MID);
      const r = d.r * (0.7 + 1.1 * Math.sqrt(u)) * px;
      const a = 0.7 * Math.min(1, d.age / 0.05) * (1 - u) * (near ? 0.6 : 1);
      const g = ctx.createRadialGradient(p.x, p.y + 4 - d.y * px, 0, p.x, p.y + 4 - d.y * px, r);
      g.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 4 - d.y * px, r, r * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    dots(ctx, this.grains.filter((g) => g.z < MID === near), at, px, sand, 4, FLYING);
  }
}

const FLYING = [1.6, 1.2, 0.8];
const LYING = [1.35, 1.12, 0.84];
/** Grains or specks, a shade at a time. */
export function dots(ctx, list, at, px, sand, dy = 0, shades = LYING) {
  shades.forEach((k, s) => {
    ctx.fillStyle = tone(sand, k);
    ctx.beginPath();
    for (const g of list) {
      if (g.shade !== s) continue;
      const p = at(g.x, g.z);
      const r = Math.max(0.8, g.r * px);
      const y = p.y + dy - (g.y ?? 0) * px;
      ctx.moveTo(p.x + r, y);
      ctx.arc(p.x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  });
}
