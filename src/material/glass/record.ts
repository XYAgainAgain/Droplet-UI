export type GlassInk = 'light' | 'dark';

export interface GlassRecord {
  strength: number;
  bezel: number;
  ior: number;
  dispersion: number;
  blur: number;
  blurEdge: number;
  tint: number;
  body: number;
  fill: number;
  fresnel: number;
  fresnelRange: number;
  fresnelHardness: number;
  glare: number;
  glareRange: number;
  glareHardness: number;
  glareConvergence: number;
  glareOpposite: number;
  glareAngle: number;
  ink: GlassInk;
}

export type GlassField = Exclude<keyof GlassRecord, 'ink'>;

// strength (the refraction's throw), bezel (the band's thickness), and blur in CSS px; glareAngle in degrees clockwise
// from up; fill is the adaptive fill's floor
export const GLASS_BOUNDS: Readonly<Record<GlassField, readonly [min: number, max: number]>> = Object.freeze({
  strength:         Object.freeze([0, 300]) as readonly [number, number],
  bezel:            Object.freeze([0, 160]) as readonly [number, number],
  ior:              Object.freeze([1, 4]) as readonly [number, number],
  dispersion:       Object.freeze([0, 50]) as readonly [number, number],
  blur:             Object.freeze([0, 40]) as readonly [number, number],
  blurEdge:         Object.freeze([0, 1]) as readonly [number, number],
  tint:             Object.freeze([0, 1]) as readonly [number, number],
  body:             Object.freeze([0, 1]) as readonly [number, number],
  fill:             Object.freeze([0, 1]) as readonly [number, number],
  fresnel:          Object.freeze([0, 1]) as readonly [number, number],
  fresnelRange:     Object.freeze([1, 100]) as readonly [number, number],
  fresnelHardness:  Object.freeze([0, 1]) as readonly [number, number],
  glare:            Object.freeze([0, 2]) as readonly [number, number],
  glareRange:       Object.freeze([1, 100]) as readonly [number, number],
  glareHardness:    Object.freeze([0, 1]) as readonly [number, number],
  glareConvergence: Object.freeze([0, 1]) as readonly [number, number],
  glareOpposite:    Object.freeze([0, 1]) as readonly [number, number],
  glareAngle:       Object.freeze([-180, 180]) as readonly [number, number],
});

// completeGlass() writes in this order, so JSON.stringify compares two records reliably
export const GLASS_FIELDS = Object.freeze(Object.keys(GLASS_BOUNDS) as GlassField[]);

export const GLASS_INKS: readonly GlassInk[] = Object.freeze(['light', 'dark']);

// Liquid Glass Studio's defaults (Controls.tsx) at the reference height in shader/glsl.ts: refDistance 0.05 × 1414.21
const LIGHT = { fresnel: 0.2, fresnelRange: 30, fresnelHardness: 0.2, glareRange: 30, glareHardness: 0.2, glareConvergence: 0.5, glareOpposite: 0.8, glareAngle: 0 };

export const CLEAR: Readonly<GlassRecord> = Object.freeze({
  strength: 70.71, bezel: 20, ior: 1.4, dispersion: 7, blur: 0, blurEdge: 1, tint: 0, body: 0, fill: 0,
  ...LIGHT, glare: 0.9, ink: 'light',
});

export const TINTED: Readonly<GlassRecord> = Object.freeze({
  strength: 110, bezel: 70, ior: 1.5, dispersion: 4, blur: 8, blurEdge: 1, tint: 0.15, body: 0.1, fill: 0.1,
  ...LIGHT, glare: 0.6, ink: 'light',
});

export const FROSTED: Readonly<GlassRecord> = Object.freeze({
  strength: 70.71, bezel: 20, ior: 1.4, dispersion: 4, blur: 7, blurEdge: 1, tint: 0, body: 0, fill: 0,
  ...LIGHT, glare: 0.75, ink: 'dark',
});

export const SEAGLASS: Readonly<GlassRecord> = Object.freeze({
  strength: 60, bezel: 44, ior: 1.5, dispersion: 3.5, blur: 5, blurEdge: 1, tint: 0.15, body: 0.05, fill: 0.1,
  ...LIGHT, glare: 0.6, ink: 'dark',
});

/* A partial custom block takes the rest from Clear */
export function completeGlass (glass: Readonly<Partial<GlassRecord>>): GlassRecord {
  const out = {} as Record<GlassField, number>;

  for (const field of GLASS_FIELDS) out[field] = glass[field] ?? CLEAR[field];

  return { ...out, ink: glass.ink ?? CLEAR.ink };
}

export function isGlassField (key: string): key is GlassField {
  return Object.hasOwn(GLASS_BOUNDS, key);
}

export function clampGlass (field: GlassField, value: number): number {
  const [min, max] = GLASS_BOUNDS[field];

  return Math.min(max, Math.max(min, value));
}
