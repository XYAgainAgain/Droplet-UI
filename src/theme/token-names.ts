import { LIGHT_TOKENS } from './tokens.js';
import type { TokenMap } from './tokens.js';

// Suffixes after --droplet-color- (colors, unthemed) or --droplet- (rings)
export const THEME_TOKENS = {
  // Both themes set these on :root
  colors:  Object.keys(LIGHT_TOKENS),
  // Colors off :root; readers fall back to these literals
  unthemed: { 'background-highlight': 'oklch(0.9 0.18 100)', 'foreground-on-highlight': 'oklch(0.2 0 0)' } as Readonly<TokenMap>,
  // Linked to --jelly-* on :root and registered for subtree overrides
  rings:    ['ring-width', 'ring-gap', 'ring-color'] as const,
};

