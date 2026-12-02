// Jelly UI 1.1.0's values, which jelly-* tags keep forever; never retune them here

// Jelly UI accepted these and never read them
export const JELLY_INERT: Readonly<{
  /** @deprecated No effect */ outsideHeldDentAmount: number;
  /** @deprecated No effect */ outsideHeldSideBulgeAmount: number;
  /** @deprecated No effect */ outsideHeldDepthAmount: number;
  /** @deprecated No effect */ depthImpulse: number;
  /** @deprecated No effect */ depthBulgeImpulse: number;
  /** @deprecated No effect */ zRotateImpulse: number;
  /** @deprecated No effect */ outsideDentImpulse: number;
  /** @deprecated No effect */ outsideSideBulgeImpulse: number;
  /** @deprecated No effect */ outsideOppositeBulgeImpulse: number;
  /** @deprecated No effect */ outsideHoldForce: number;
  /** @deprecated No effect */ outsideHoldDepthForce: number;
}> = Object.freeze({
  outsideHeldDentAmount:       7.2,
  outsideHeldSideBulgeAmount:  1.7,
  outsideHeldDepthAmount:      9.4,
  depthImpulse:                420,
  depthBulgeImpulse:           130,
  zRotateImpulse:              0.14,
  outsideDentImpulse:          255,
  outsideSideBulgeImpulse:     54,
  outsideOppositeBulgeImpulse: 74,
  outsideHoldForce:            20,
  outsideHoldDepthForce:       52,
});

export const JELLY_CONFIG = Object.freeze({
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
  normalBlendPasses:           3,
  curveTension:                0.68,
  axisDepth:                   34,
  axisSpring:                  48,
  axisDamping:                 11,
  depthSpring:                 76,
  depthDamping:                14,
  depthCoupling:               150,
  maxDepthIn:                  -26,
  maxDepthOut:                 16,
  zRotateSpring:               42,
  zRotateDamping:              12,
  membraneSpring:              96,
  membraneDamping:             17,
  waveCoupling:                145,
  pressure:                    620,
  volumeCorrection:            0.1,
  rippleWidth:                 8,
  maxDent:                     8,
  maxBulge:                    24,
  perspective:                 390,
  samples:                     240,
  ...JELLY_INERT,
});

// The slider thumb's record
export const JELLY_THUMB_CONFIG = Object.freeze({
  membraneSpring:          82,
  membraneDamping:         14,
  waveCoupling:            170,
  pressure:                700,
  volumeCorrection:        0.14,
  insideLocalBulgeImpulse: 330,
  rippleWidth:             10,
});
