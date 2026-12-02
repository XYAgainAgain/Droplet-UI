export type GlassInk = 'light' | 'dark';

export interface GlassRecord {
  strength: number;
  bezel: number;
  blur: number;
  tint: number;
  body: number;
  through: number;
  glow: number;
  fill: number;
  rim: number;
  spec: number;
  ior: number;
  dispersion: number;
  ink: GlassInk;
}

export type GlassField = Exclude<keyof GlassRecord, 'ink'>;

// strength, bezel, and blur in CSS px; fill is the adaptive fill's floor. Wide enough for a knob at 1 to move both presets.
export const GLASS_BOUNDS: Readonly<Record<GlassField, readonly [min: number, max: number]>> = Object.freeze({
  strength:   Object.freeze([0, 200]) as readonly [number, number],
  bezel:      Object.freeze([0, 160]) as readonly [number, number],
  blur:       Object.freeze([0, 40]) as readonly [number, number],
  tint:       Object.freeze([0, 1]) as readonly [number, number],
  body:       Object.freeze([0, 1]) as readonly [number, number],
  through:    Object.freeze([0, 3]) as readonly [number, number],
  glow:       Object.freeze([0, 2]) as readonly [number, number],
  fill:       Object.freeze([0, 1]) as readonly [number, number],
  rim:        Object.freeze([0, 2]) as readonly [number, number],
  spec:       Object.freeze([0, 2]) as readonly [number, number],
  ior:        Object.freeze([1, 2]) as readonly [number, number],
  dispersion: Object.freeze([0, 0.2]) as readonly [number, number],
});

// completeGlass() writes in this order, so JSON.stringify compares two records reliably
export const GLASS_FIELDS = Object.freeze(Object.keys(GLASS_BOUNDS) as GlassField[]);

export const GLASS_INKS: readonly GlassInk[] = Object.freeze(['light', 'dark']);

export const SMOKED: Readonly<GlassRecord> = Object.freeze({
  strength: 110, bezel: 70, blur: 8, tint: 0.5, body: 0.1, through: 1.25, glow: 1, fill: 0.1, rim: 1, spec: 1, ior: 1.5, dispersion: 0.06, ink: 'light',
});

export const LAGOON: Readonly<GlassRecord> = Object.freeze({
  strength: 60, bezel: 44, blur: 5, tint: 0.5, body: 0.05, through: 1, glow: 0.6, fill: 0.1, rim: 1, spec: 1, ior: 1.5, dispersion: 0.05, ink: 'dark',
});

/* A partial custom block takes the rest from Smoked */
export function completeGlass (glass: Readonly<Partial<GlassRecord>>): GlassRecord {
  const out = {} as Record<GlassField, number>;

  for (const field of GLASS_FIELDS) out[field] = glass[field] ?? SMOKED[field];

  return { ...out, ink: glass.ink ?? SMOKED.ink };
}

export function isGlassField (key: string): key is GlassField {
  return Object.hasOwn(GLASS_BOUNDS, key);
}

export function clampGlass (field: GlassField, value: number): number {
  const [min, max] = GLASS_BOUNDS[field];

  return Math.min(max, Math.max(min, value));
}
