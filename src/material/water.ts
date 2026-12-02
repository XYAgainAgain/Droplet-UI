import { luma } from '../utilities/color.js';
import { cover, css } from './common.js';
import type { Bounds, Incidence, MaterialRecord, RGB, SurfaceExtras } from './common.js';

interface Edge {
  x: number;
  y: number;
  nx: number;
  ny: number;
  spread: number;
}

// Soft weights, so a flat edge facing the light holds one steady spot instead of jumping along it
const EDGE_WEIGHT = 12;

function facingEdge (points: ReadonlyArray<{ x: number; y: number }>, bounds: Bounds, dirX: number, dirY: number): Edge {
  const cx = bounds.x + bounds.w / 2;
  const cy = bounds.y + bounds.h / 2;

  // A track hands over only its corners, so its capsule outline stands in
  if (points.length < 8) points = capsule(bounds);

  const n      = points.length;
  const nxs    = new Float64Array(n);
  const nys    = new Float64Array(n);
  const scores = new Float64Array(n).fill(-Infinity);

  let best = -Infinity;

  for (let i = 0; i < n; i++) {
    const p    = points[i]!;
    const prev = points[(i - 1 + n) % n]!;
    const next = points[(i + 1) % n]!;
    const tx   = next.x - prev.x;
    const ty   = next.y - prev.y;
    const len  = Math.hypot(tx, ty);

    if (len < 1e-6) continue;

    let nx = ty / len;
    let ny = -tx / len;

    if (nx * (p.x - cx) + ny * (p.y - cy) < 0) {
      nx = -nx;
      ny = -ny;
    }

    nxs[i]    = nx;
    nys[i]    = ny;
    scores[i] = nx * dirX + ny * dirY;
    best      = Math.max(best, nx * dirX + ny * dirY);
  }

  let sw  = 0;
  let sx  = 0;
  let sy  = 0;
  let snx = 0;
  let sny = 0;

  for (let i = 0; i < n; i++) {
    if (scores[i] === -Infinity) continue;

    const w = Math.exp(EDGE_WEIGHT * (scores[i]! - best));

    sw  += w;
    sx  += points[i]!.x * w;
    sy  += points[i]!.y * w;
    snx += nxs[i]! * w;
    sny += nys[i]! * w;
  }

  if (sw === 0) return { x: cx, y: cy, nx: dirX, ny: dirY, spread: 0 };

  const nl = Math.hypot(snx, sny) || 1;
  const x  = sx / sw;
  const y  = sy / sw;
  const nx = snx / nl;
  const ny = sny / nl;

  // Spread along the edge, weighted sharper so a faintly facing side doesn't stretch a curve's glint
  let sv  = 0;
  let svw = 0;

  for (let i = 0; i < n; i++) {
    if (scores[i] === -Infinity) continue;

    const along = (points[i]!.x - x) * -ny + (points[i]!.y - y) * nx;
    const w     = Math.exp(3 * EDGE_WEIGHT * (scores[i]! - best));

    sv  += w * along * along;
    svw += w;
  }

  return { x, y, nx, ny, spread: svw > 0 ? Math.sqrt(sv / svw) : 0 };
}

// Clockwise from the top-left: each straight side, then the quarter turn after it
function capsule (bounds: Bounds): { x: number; y: number }[] {
  const r   = Math.min(bounds.w, bounds.h) / 2;
  const cx  = bounds.x + bounds.w / 2;
  const cy  = bounds.y + bounds.h / 2;
  const hx  = Math.max(0, bounds.w / 2 - r);
  const hy  = Math.max(0, bounds.h / 2 - r);
  const out: { x: number; y: number }[] = [];
  const corners = [[hx, -hy], [hx, hy], [-hx, hy], [-hx, -hy]] as const;

  corners.forEach(([ox, oy], side) => {
    const start = (side - 1) * (Math.PI / 2);
    const [px, py] = corners[(side + 3) % 4]!;

    for (let i = 0; i < 8; i++) {
      const f = i / 8;

      out.push({ x: cx + px + (ox - px) * f + r * Math.cos(start), y: cy + py + (oy - py) * f + r * Math.sin(start) });
    }

    for (let i = 0; i < 8; i++) {
      const a = start + (i / 8) * (Math.PI / 2);

      out.push({ x: cx + ox + r * Math.cos(a), y: cy + oy + r * Math.sin(a) });
    }
  });

  return out;
}

function glow (ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, rx: number, ry: number, rgb: RGB, falloff: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(Math.max(0.5, rx), Math.max(0.5, ry));

  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);

  gradient.addColorStop(0, css(rgb));
  gradient.addColorStop(falloff, css(rgb.map((c) => c * 0.55) as unknown as RGB));
  gradient.addColorStop(1, 'rgba(0, 0, 0, 1)');

  ctx.fillStyle = gradient;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

// With no strong key, the ambient stands in as a sky light from the top
export function waterLights (lights: Incidence[], ambient: RGB | undefined): Incidence[] {
  const shown = lights.slice(0, 2);
  const level = ambient ? luma(ambient) : 0;
  const key   = shown[0] ? shown[0].intensity * (1 - 0.4 * shown[0].softness) : 0;

  if (!ambient || level < 0.05 || key >= level * 0.5) return shown;

  const peak = Math.max(ambient[0], ambient[1], ambient[2]);
  const sky: Incidence = {
    rgb:       ambient.map((c) => c / peak) as unknown as RGB,
    intensity: level * 0.6,
    softness:  0.5,
    dirX:      0,
    dirY:      -1,
    facing:    0.8,
    raking:    0.6,
  };

  return [sky, ...shown].slice(0, 2);
}

// Meniscus, transmission, and glint paint at full strength: lightScale and darkScale don't apply to them
export function paintWater (ctx: CanvasRenderingContext2D, bounds: Bounds, lights: Incidence[], material: Readonly<MaterialRecord>, extras: SurfaceExtras | undefined): void {
  const cx      = bounds.x + bounds.w / 2;
  const cy      = bounds.y + bounds.h / 2;
  const minSide = Math.min(bounds.w, bounds.h);
  const points  = extras?.points ?? [];
  const fill    = extras?.fill ?? [1, 1, 1];

  lights.forEach((light, index) => {
    const strength = light.intensity * (1 - 0.4 * light.softness) * (index === 0 ? 1 : 0.5);

    if (strength < 1e-3) return;

    const overhead = light.raking < 0.05;
    const lit      = overhead ? null : facingEdge(points, bounds, light.dirX, light.dirY);
    const far      = overhead ? null : facingEdge(points, bounds, -light.dirX, -light.dirY);

    if (material.meniscus > 0 && index === 0 && lit) {
      const depth = material.meniscus * 0.4 * (0.4 + 0.6 * light.raking);
      const band  = Math.max(2, minSide * 0.14);
      const edge  = ctx.createLinearGradient(lit.x, lit.y, lit.x - lit.nx * band, lit.y - lit.ny * band);

      edge.addColorStop(0, css([1 - depth, 1 - depth, 1 - depth]));
      edge.addColorStop(1, 'rgba(255, 255, 255, 1)');

      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = edge;
      cover(ctx, bounds);
    }

    ctx.globalCompositeOperation = 'screen';

    if (material.transmission > 0 && far) {
      const amount = Math.min(0.85, material.transmission * strength * (0.3 + 0.7 * light.raking) * 1.6);
      const tint   = light.rgb.map((c, k) => c * (0.45 + 0.55 * fill[k]!) * amount) as unknown as RGB;
      const inset  = minSide * 0.2;

      glow(ctx, far.x - far.nx * inset, far.y - far.ny * inset, Math.atan2(far.nx, -far.ny), minSide * 0.6, minSide * 0.22, tint, 0.4);
    }

    if (material.glint > 0) {
      const peak = Math.min(1, material.glint * (0.35 + 1.4 * strength));
      const hot  = light.rgb.map((c) => c * peak) as unknown as RGB;
      const size = Math.max(3, minSide * (0.55 - 0.35 * material.sharpness)) * (index === 0 ? 1 : 0.6);

      if (lit) {
        const inset  = Math.max(1.5, minSide * (0.08 + 0.3 * (1 - light.raking)));
        const x      = lit.x - lit.nx * inset;
        const y      = lit.y - lit.ny * inset;
        const angle  = Math.atan2(lit.nx, -lit.ny);
        // A flat facing stretch (a track's top) lengthens the glint
        const length = index === 0 ? Math.max(size, lit.spread * 0.8) : size;

        glow(ctx, x, y, angle, length, size * 0.38, hot, 0.3);
        glow(ctx, x, y, angle, length * 0.4, size * 0.16, hot, 0.5);
      } else {
        glow(ctx, cx, cy - minSide * 0.15, 0, size * 0.6, size * 0.6, hot, 0.3);
      }
    }
  });
}
