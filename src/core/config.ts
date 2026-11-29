// "Index units" count ring samples, so they span the same share of any shape; pixel values are absolute px

export const DEFAULT_CONFIG = {
  clickDepthSpring:            115,
  clickDepthDamping:           18,

  insidePressSpring:           92,
  insidePressDamping:          15,

  insideLocalBulgeImpulse:     390,
  insideLocalHoldBulgeForce:   48,

  pressSpring:                 76,
  pressDamping:                13,
  holdPressAmount:             0,

  heldCurveSpring:             135,
  heldCurveDamping:            22,
  insideHeldBulgeAmount:       10.8,
  insideHeldHaloAmount:        2.65,
  insideHeldDepthAmount:       0,

  insidePointInfluenceWidth:   38,
  insidePointHaloWidth:        70,
  insidePointEdgeBoost:        0.44,

  outsideHeldDentAmount:       7.2,
  outsideHeldSideBulgeAmount:  1.7,
  outsideHeldDepthAmount:      9.4,

  normalBlendPasses:           3,
  curveTension:                0.68,

  axisDepth:                   34,
  axisSpring:                  48,
  axisDamping:                 11,

  depthImpulse:                420,
  depthBulgeImpulse:           130,
  depthSpring:                 76,
  depthDamping:                14,
  depthCoupling:               150,

  maxDepthIn:                  -26,
  maxDepthOut:                 16,

  zRotateSpring:               42,
  zRotateDamping:              12,
  zRotateImpulse:              0.14,

  membraneSpring:              96,
  membraneDamping:             17,
  waveCoupling:                145,
  pressure:                    620,
  volumeCorrection:            0.1,

  outsideDentImpulse:          255,
  outsideSideBulgeImpulse:     54,
  outsideOppositeBulgeImpulse: 74,
  rippleWidth:                 8,

  outsideHoldForce:            20,
  outsideHoldDepthForce:       52,

  maxDent:                     8,
  maxBulge:                    24,

  perspective:                 390,

  // Off at 0 (jelly-* tags): CSS px of full-press recess, and the share of full tilt toward the pointer
  pressSink:                   0,
  pressTilt:                   0,

  samples:                     240,

  // Rim wave: px/s on a rim ≥ WAVE_FULL_RIM (body.ts), amplitude kept per half lap, front px before size scaling
  waveSpeed:                   3880,
  waveDecay:                   0.372,
  waveWidth:                   17,
  // Off at 0: press wave, resting ripple gain, flare strength, drift in rev/s; idleSpin is rev/s with no drift
  pokeWave:                    0,
  idleRipple:                  0,
  idleFlare:                   0,
  idleDrift:                   0,
  idleSpin:                    0.49,
  // A flare's rise in s (0 lands at once) and the range, in s, its gaps are drawn from
  idleFlareRise:               0,
  idleFlareGapMin:             5,
  idleFlareGapMax:             12,
  // s between the drift's heading changes, drawn from the range
  idleDriftTurnMin:            4,
  idleDriftTurnMax:            10,

  // Time scale on everything the body does; the body applies it, so it's cheap to change live
  tempo:                       1,
  // Applied by the resolver after every layer: one damping ratio for every spring pair (0: as set), push size, reach
  ring:                        0,
  pressSize:                   1,
  reach:                       1,
};

export type DropletConfig = typeof DEFAULT_CONFIG;
