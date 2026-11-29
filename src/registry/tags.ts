// The only place tag names are spelled; each legacy tag is the canonical one renamed

export const TAG_PREFIX = 'droplet';

export const LEGACY_PREFIX = 'jelly';

export const LOG_PREFIX = `[${TAG_PREFIX}]`;

export const TAGS = {
  accordion:   `${TAG_PREFIX}-accordion`,
  alert:       `${TAG_PREFIX}-alert`,
  badge:       `${TAG_PREFIX}-badge`,
  breadcrumbs: `${TAG_PREFIX}-breadcrumbs`,
  button:      `${TAG_PREFIX}-button`,
  card:        `${TAG_PREFIX}-card`,
  checkbox:    `${TAG_PREFIX}-checkbox`,
  chip:        `${TAG_PREFIX}-chip`,
  collapsible: `${TAG_PREFIX}-collapsible`,
  dialog:      `${TAG_PREFIX}-dialog`,
  divider:     `${TAG_PREFIX}-divider`,
  drawer:      `${TAG_PREFIX}-drawer`,
  iconButton:  `${TAG_PREFIX}-icon-button`,
  input:       `${TAG_PREFIX}-input`,
  kbd:         `${TAG_PREFIX}-kbd`,
  label:       `${TAG_PREFIX}-label`,
  menu:        `${TAG_PREFIX}-menu`,
  menuItem:    `${TAG_PREFIX}-menu-item`,
  option:      `${TAG_PREFIX}-option`,
  otp:         `${TAG_PREFIX}-otp`,
  pagination:  `${TAG_PREFIX}-pagination`,
  popover:     `${TAG_PREFIX}-popover`,
  progress:    `${TAG_PREFIX}-progress`,
  radio:       `${TAG_PREFIX}-radio`,
  radioGroup:  `${TAG_PREFIX}-radio-group`,
  range:       `${TAG_PREFIX}-range`,
  resizable:   `${TAG_PREFIX}-resizable`,
  segment:     `${TAG_PREFIX}-segment`,
  segmented:   `${TAG_PREFIX}-segmented`,
  select:      `${TAG_PREFIX}-select`,
  skeleton:    `${TAG_PREFIX}-skeleton`,
  slider:      `${TAG_PREFIX}-slider`,
  snippet:     `${TAG_PREFIX}-snippet`,
  spinner:     `${TAG_PREFIX}-spinner`,
  switch:      `${TAG_PREFIX}-switch`,
  tabPanel:    `${TAG_PREFIX}-tab-panel`,
  tabs:        `${TAG_PREFIX}-tabs`,
  textarea:    `${TAG_PREFIX}-textarea`,
  theme:       `${TAG_PREFIX}-theme`,
  toaster:     `${TAG_PREFIX}-toaster`,
  tooltip:     `${TAG_PREFIX}-tooltip`,
} as const;

export type TagName = (typeof TAGS)[keyof typeof TAGS];

export type TagKey = keyof typeof TAGS;

// Jelly UI 1.1.0's elements, each with a jelly-* twin forever (src/compat); a newer element is canonical only
const LEGACY_KEYS = [
  'accordion', 'alert', 'badge', 'breadcrumbs', 'button', 'card', 'checkbox', 'chip', 'collapsible', 'dialog',
  'divider', 'drawer', 'iconButton', 'input', 'kbd', 'label', 'menu', 'menuItem', 'option', 'otp',
  'pagination', 'popover', 'progress', 'radio', 'radioGroup', 'range', 'resizable', 'segment', 'segmented', 'select',
  'skeleton', 'slider', 'spinner', 'switch', 'tabPanel', 'tabs', 'textarea', 'theme', 'toaster', 'tooltip',
] as const satisfies readonly TagKey[];

export type LegacyTagKey = (typeof LEGACY_KEYS)[number];

export const LEGACY_TAGS = Object.freeze(Object.fromEntries(
  LEGACY_KEYS.map((key) => [key, LEGACY_PREFIX + TAGS[key].slice(TAG_PREFIX.length)]),
)) as { readonly [K in LegacyTagKey]: string };

export function hasLegacyTag (key: TagKey): key is LegacyTagKey {
  return Object.hasOwn(LEGACY_TAGS, key);
}

// Library children may be authored under either name, so lookups match both
export function anyTag (key: TagKey): string {
  return hasLegacyTag(key) ? `${TAGS[key]}, ${LEGACY_TAGS[key]}` : TAGS[key];
}

const LIBRARY_TAGS: ReadonlySet<string> = new Set([...Object.values(TAGS), ...Object.values(LEGACY_TAGS)]);

export function isLibraryTag (localName: string): boolean {
  return LIBRARY_TAGS.has(localName);
}
