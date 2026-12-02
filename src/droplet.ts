// Registers every component under its droplet-* tag and Jelly UI alias; import ./register to pick some

import { defineAll } from './register.js';
import { defineCompat } from './compat/index.js';

export * from './core/index.js';
export * from './utilities/index.js';
export * from './anchor/index.js';
export * from './theme/index.js';

export { DropletElement } from './element/index.js';
export type { PainterFrame } from './element/index.js';
export { dropletToast } from './components/toast/index.js';

export { registerPreset, getPreset, listPresets, PresetError } from './presets/index.js';
export { resolveConfig, parseQuality, SAFETY_BOUNDS } from './resolve/index.js';
export type { Quality, Resolved, Source, ResolveInputs } from './resolve/index.js';
export { installScopeBridge, readScopedAxis, onScopeChange, AXES } from './cascade/index.js';
export type { Axis } from './cascade/index.js';

export {
  canvasPointToViewport,
  getLights,
  LIGHT_CHANGE_EVENT,
  MAX_LIGHTS_PER_CONTROL,
  MAX_LIGHTS_PER_SCOPE,
  setLights,
} from './light/index.js';
export type { DropletLight, Light, LightColor, LightKind, LightOptions, LightRegion } from './light/index.js';
export { RENDERING_CHANGE_EVENT } from './material/glass/tier.js';
export type { RenderingChangeDetail, RenderingReason } from './material/glass/tier.js';
export type { RenderingTier } from './element/glass.js';
export { materialRecord } from './material/index.js';
export type { MaterialRecord } from './material/index.js';

export { ICONS }        from './icons/index.js';
export { dropletIcon }  from './icons/index.js';
export type { IconName, IconOptions } from './icons/index.js';

// Permanent Jelly UI names, so a package swap breaks no existing import
export { DropletBody as JellyBody } from './core/index.js';
export { DropletElement as JellyElement } from './element/index.js';
export type { DropletBodyOptions as JellyBodyOptions, DropletComponent as JellyComponent, DropletConfig as JellyConfig } from './core/index.js';
export { dropletToast as jellyToast } from './components/toast/index.js';
export { dropletIcon as jellyIcon } from './icons/index.js';

export * from './register.js';
export * from './compat/index.js';

// Warn and skip, never throw, so a foreign tag can't break the page
defineAll({ strict: false });
defineCompat();
