import { registerPreset } from './index.js';

// gel is the baseline, so its overlay is empty; override because built-in names are reserved
registerPreset('feel', 'gel', {}, { override: true });

// Knob bundles to fork from; 0.5 on a dial means "as gel"
registerPreset('feel', 'solid', { knobs: { softness: 0.29, bounce: 0.212, viscosity: 0.3, spread: 0.2, depth: 0.2 } }, { override: true });
registerPreset('feel', 'liquid', { pokeWave: 1.0082, idleRipple: 0.1613, knobs: { softness: 0.694, bounce: 0.385, viscosity: 0.3, spread: 0.75, depth: 0.4 } }, { override: true });
registerPreset('feel', 'goo', { knobs: { softness: 0.764, bounce: 0.091, viscosity: 0.85, spread: 0.55, depth: 0.3 } }, { override: true });
registerPreset('feel', 'plasma', { pokeWave: 1.216, idleRipple: 0.142, idleSpin: 0.75, idleFlare: 0.2533, knobs: { softness: 0.79, bounce: 0.5, viscosity: 0.15, spread: 0.85, depth: 0.7 } }, { override: true });
registerPreset('feel', 'gas', { pokeWave: 0.6021, idleRipple: 0.2611, idleSpin: 0.25, idleDrift: 0.05, knobs: { softness: 0.997, bounce: 0.123, viscosity: 0.4, spread: 0.9, depth: 0.9 } }, { override: true });
