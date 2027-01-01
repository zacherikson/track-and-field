import { CONFIG } from '../config.js';
import { clamp } from '../core/math.js';
import { text } from '../core/ui.js';
import { ORANGE, drawPad } from './pads.js';

/**
 * Kids mode's one big button (JUMP, VAULT, THROW), on the right, clear of the
 * athlete. It's only the cue: a tap anywhere on the screen presses it. A white ring
 * closes in on it, meeting it at the best moment (`left`: s until then).
 */
export function drawKidButton(ctx, view, label, left) {
  const { radius: r, y } = CONFIG.kids.button;
  const cx = view.w - view.safe.r - r - 44;
  const cy = view.h * y;
  drawPad(ctx, ORANGE, cx, cy, r);
  text(ctx, label, cx, cy + 2, { size: 40, font: 'display', track: 1, color: '#fff', shadow: true, maxWidth: r * 1.5 });
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, r * (1 + 0.7 * clamp(left, 0, 1)), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
