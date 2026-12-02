// sRGB hex (shallow, deep, sand: KELPII display values), degrees, swaySpeed rad/s; span, floorDepth, floorSee (half
// hidden), and floorBand (sand wavelength) in m; floorFocus is the sand waves' RMS focal depth over floorDepth
export const THEMES = {
  dark: {
    shallow: '#1a6675', deep: '#04161d', abyss: '#020a1e', span: 10, gain: 1.6, murk: 0,
    ray: '#a8ecff', glint: '#c4f1ff', mote: '#d4f3ff', sand: '#8a8068',
    fogLo: 0.8, fogHi: 1.2, fogContrast: 3.2, fogScale: 1.1,
    rayAmt: 0.38, srcHeight: 3,
    tilt: 14, swayAmp: 5, swaySpeed: 0.11,
    glintAmt: 0.35, moteAmt: 0.45, exposure: 1.35,
    causticAmt: 0.75, causticScale: 1.6, causticSpeed: 0.28, glowGain: 0.5,
    floorDepth: 22, floorSee: 6, floorBand: 2.4, floorFocus: 4.5, floorLit: 0.3, floorBeam: 0.7, floorNode: 0.08,
    windowGain: 0.45, curtainGain: 1.4, curtainPow: 1.4,
  },
  light: {
    shallow: '#6fd3d0', deep: '#1a9aa3', abyss: '#0a5a5e', span: 6, gain: 1.3, murk: 0,
    ray: '#fffbe8', glint: '#ffffff', mote: '#ffffff', sand: '#f8d394',
    fogLo: 0.9, fogHi: 1.1, fogContrast: 2.4, fogScale: 1.1,
    rayAmt: 0.55, srcHeight: 2.2,
    tilt: 18, swayAmp: 4, swaySpeed: 0.13,
    glintAmt: 0.35, moteAmt: 0.35, exposure: 0.85,
    causticAmt: 0.85, causticScale: 1.8, causticSpeed: 0.36, glowGain: 0.6,
    floorDepth: 6.5, floorSee: 14, floorBand: 1.4, floorFocus: 1.2, floorLit: 0.55, floorBeam: 0.4, floorNode: 0.12,
    windowGain: 0.3, curtainGain: 1.6, curtainPow: 1.6,
  },
};

// scale is of the screen, curtain the curtain target's of the canvas, blur the tent's stride in curtain texels, and
// grid and map the seabed caustics' surface cells and texels per side
export const QUALITY = {
  high: { scale: 0.5, steps: 64, curtain: 0.5, blur: 1, grid: 420, map: 1024 },
  low: { scale: 0.25, steps: 12, curtain: 1, blur: 1.25, grid: 200, map: 512 },
};

export const themeOf = (name) => (Object.hasOwn(THEMES, name) ? THEMES[name] : THEMES.dark);
export const qualityOf = (name) => (Object.hasOwn(QUALITY, name) ? QUALITY[name] : QUALITY.high);
