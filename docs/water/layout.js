// The uniform block both shader languages read: U[UNIFORM_VEC4S] vec4 rows, packed by pack.js

export const WAVE_COUNT = 12;
export const SWELL_COUNT = 3;
// The curtains' lens blurs the shortest waves away at any depth it reaches, so they sum only the longest
export const CURTAIN_WAVES = 8;
// Short waves past WAVE_COUNT that only the window's normal sees
export const DETAIL_COUNT = 4;
export const SAND_WAVES = 40;
export const MOTE_LAYERS = 3;

export const WAVE_BASE = 18;
export const CLOCK_BASE = WAVE_BASE + WAVE_COUNT + DETAIL_COUNT;
export const MOTE_BASE = CLOCK_BASE + 3;
export const SCENE_BASE = MOTE_BASE + MOTE_LAYERS;
export const SCENE_ROWS = 23;
export const UNIFORM_VEC4S = SCENE_BASE + SCENE_ROWS;

// Float offsets of the rows the backends and the poke read
export const SUN_AIR_AT = (SCENE_BASE + 2) * 4;
export const CURTAIN_AT = (SCENE_BASE + 14) * 4;
export const BLEND_AT = (SCENE_BASE + 16) * 4;
export const FLOOR_AT = (SCENE_BASE + 17) * 4;
export const MAP_SIZE_AT = (SCENE_BASE + 19) * 4 + 3;
export const GRID_AT = (SCENE_BASE + 22) * 4 + 2;
export const ENCODE_AT = (SCENE_BASE + 22) * 4 + 3;

export const seabedShown = (data) => data[FLOOR_AT] > 0;

/* Two triangles per cell of an n × n grid over (n + 1)² vertices, row by row */
export function gridIndices (n) {
  const out = new Uint32Array(6 * n * n);
  for (let y = 0, k = 0; y < n; y++) {
    for (let x = 0; x < n; x++, k += 6) {
      const a = y * (n + 1) + x, c = a + n + 1;
      out.set([a, a + 1, c, a + 1, c + 1, c], k);
    }
  }
  return out;
}

// Haze sheets, m from the camera
export const HAZE = [3.5, 8, 17];
