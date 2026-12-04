// Kept off the root import so pages without a backdrop never load it

export { sampleBackdrop, watchBackdrop } from './light/backdrop.js';
export type { BackdropOptions, BackdropWatch, PageLights, WatchBackdropOptions } from './light/backdrop.js';

export { lensesDrawn, registerBackdrop } from './material/glass/registry.js';
export type { BackdropApi, BackdropClip, BackdropFrame, BackdropHandle, BackdropLens, RegisterBackdropOptions } from './material/glass/registry.js';
export type { Outline } from './material/glass/outline.js';
export { setGlassRefraction } from './material/glass/css.js';
export { setGlassGuard } from './material/glass/guard.js';

export { createGlassPass } from './material/glass/pass-gl.js';
export type { GlassPass, GlassPassInput, GlassPassResult } from './material/glass/pass-gl.js';
export type { GlassLook } from './material/glass/outline.js';
export { GLSL_COMPOSITE, GLSL_LENS, GLSL_MEAN, GLSL_VERTEX } from './material/glass/shader/glsl.js';

export { createGlassPassGPU } from './material/glass/pass-gpu.js';
export type { GlassPassGPU, GlassPassGPUInput, GlassPassGPUOptions } from './material/glass/pass-gpu.js';
export { WGSL_COMPOSITE, WGSL_LENS, WGSL_MEAN, WGSL_VERTEX } from './material/glass/shader/wgsl.js';
