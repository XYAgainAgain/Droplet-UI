// Apart from glsl.ts so the canvas sheen can read them without pulling the shader sources into the root bundle

/** CSS px of viewport height at which the Studio's look is reproduced; its merge radius and Fresnel and glare weights scale with its canvas height. */
export const REFERENCE_HEIGHT = 1150;

/** The Studio's `length(getNormal())` on a lone shape at the reference height and DPR 1; it weights the Fresnel and the glare. */
export const NORMAL_GAIN = (1000 * Math.SQRT2) / REFERENCE_HEIGHT;
