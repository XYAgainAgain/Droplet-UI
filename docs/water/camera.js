import { FLOOR_AT, SUN_AIR_AT } from './layout.js';
import { sstep } from './math.js';

// m under the surface at depth 0; pitch up in degrees at depth 0 and once deep
const CAM_DEPTH = 2.5;
const CAM_PITCH = [50, 6];
const CAM_PITCH_SPAN = 0.35;
// m of water the camera sinks by scroll depth 1
export const SCROLL_METERS = 12;
export const TAN_HALF_Y = Math.tan(30 * Math.PI / 180);

/* Pitch (radians) and camera depth (m) at scroll depth d */
export function cameraAt (d) {
  const k = sstep(0, CAM_PITCH_SPAN, d);
  return { pitch: (CAM_PITCH[0] + (CAM_PITCH[1] - CAM_PITCH[0]) * k) * Math.PI / 180, depth: CAM_DEPTH + d * SCROLL_METERS };
}

/* The view ray through screen uv (0–1, y up) */
export function viewRay (d, aspect, u, v) {
  const { pitch, depth } = cameraAt(d);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const x = (u * 2 - 1) * aspect * TAN_HALF_Y, y = (v * 2 - 1) * TAN_HALF_Y;
  const r = [x, cp - sp * y, sp + cp * y];
  const n = Math.hypot(...r);
  return { dir: r.map((c) => c / n), depth };
}

/* The surface point (m) a poke at screen uv rings, given that frame's packed uniforms */
export function pokeAt (data, d, aspect, u, v) {
  const { dir, depth } = viewRay(d, aspect, u, v);
  // On the sand, the ring lands where the surface sends the sun to that spot, so it plays over its caustics
  const floor = data[FLOOR_AT] > 0 ? viewRay(d, aspect, u, v - data[FLOOR_AT + 1]).dir : null;
  if (floor?.[2] < -1e-4) {
    const t = data[FLOOR_AT + 2] / -floor[2];
    const lean = -0.75 * data[FLOOR_AT + 3] / Math.sqrt(1 - 0.5625 * (1 - data[SUN_AIR_AT + 2] ** 2));
    return [floor[0] * t - lean * data[SUN_AIR_AT], floor[1] * t - lean * data[SUN_AIR_AT + 1]];
  }
  // Below the visible surface, the ring lands straight above the point, 4 m along its ray
  const t = dir[2] > 0.08 ? depth / dir[2] : 4;
  return [dir[0] * t, dir[1] * t];
}
