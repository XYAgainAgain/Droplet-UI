// Builds data.js: custom-elements.json is the source of truth for API members, the content files add curated prose, and drift fails the build

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { GROUP_ORDER, COMPONENTS } from '../docs/content/content.js';
import { SHADOWING_FAILS, documentationWarningsFailBuild } from './docs-drift.mjs';

const root         = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = resolve(root, 'custom-elements.json');
const outputPath   = resolve(root, 'docs/content/data.js');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

const elements = new Map();

for (const module of manifest.modules ?? []) {
  for (const declaration of module.declarations ?? []) {
    if (declaration.customElement && declaration.tagName) {
      elements.set(declaration.tagName, declaration);
    }
  }
}

// String-literal union aliases read better spelled out, so `ThemeMode` renders as its values
const literalUnions = new Map();

for (const file of readdirSync(resolve(root, 'src'), { recursive: true })) {
  if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;

  for (const [, name, body] of readFileSync(resolve(root, 'src', file), 'utf8').matchAll(/export type (\w+)\s*=\s*([^;]+);/g)) {
    if (/^\s*\|?\s*(['"][^'"]*['"]\s*\|?\s*)+$/.test(body)) {
      literalUnions.set(name, body.trim().replace(/^\|\s*/, '').replace(/\s+/g, ' '));
    }
  }
}

const expandAliases = (text) => text.replace(/\b[A-Z]\w*\b(\[\])?/g, (word, array) => {
  const union = literalUnions.get(array ? word.slice(0, -2) : word);
  return union ? (array ? `(${union})[]` : union) : word;
});

const warnings = [];
let shadowed   = 0;

// aria-* and role are host-forwarding implementation detail, not public API
const isInternalAttribute = (name) => name.startsWith('aria-') || name === 'role';

// Parts from the DropletElement base, documented without repeating the JSDoc
const BASE_PARTS = new Set(['droplet']);

// The canvas also answers to ::part(jelly), a legacy alias documented only on /migration/
const LEGACY_PARTS = new Set(['jelly']);

const normalizeSlot  = (name) => (name === '' ? '(default)' : name);
const isPublicMember = (member) => member.privacy !== 'private' && member.privacy !== 'protected';

function resolveDescription (tag, kind, name, manDesc, curatedDesc) {
  const manText     = manDesc?.trim() ?? '';
  const curatedText = curatedDesc?.trim() ?? '';

  // Any content description counts, so one standing in for missing JSDoc fails too
  if (curatedText) {
    if (SHADOWING_FAILS) {
      warnings.push(`${tag}: ${kind} "${name}" has a description in the content files; move it into the JSDoc`);
    } else {
      shadowed += 1;
    }
  }

  const description = curatedText ? curatedDesc : (manText ? manDesc : '');

  if (!description) {
    warnings.push(`${tag}: ${kind} "${name}" has no description in the source or the content files`);
  }

  return description;
}

function reconcile (tag, kind, manItems, contentItems, { includeType = false } = {}) {
  const key     = kind === 'slot' ? normalizeSlot : (name) => name;
  const content = new Map((contentItems ?? []).map((item) => [key(item.name), item]));
  const seen    = new Set();
  const merged  = [];

  for (const manItem of manItems ?? []) {
    if (kind === 'attribute' && isInternalAttribute(manItem.name)) {
      continue;
    }

    if (kind === 'part' && LEGACY_PARTS.has(manItem.name)) {
      continue;
    }

    const name = key(manItem.name);
    seen.add(name);

    const curated = content.get(name);
    const entry   = { name };

    if (includeType) {
      const type = (manItem.type?.text?.trim() ? manItem.type.text : undefined) ?? curated?.type;

      if (type !== undefined) {
        entry.type = type;
      }
    }

    const defaultValue = manItem.default ?? curated?.default;

    if (defaultValue !== undefined) {
      entry.default = defaultValue;
    }

    entry.description = resolveDescription(tag, kind, name, manItem.description, curated?.description);

    merged.push(entry);
  }

  // Documented but absent from the manifest is stale, except the inherited base parts
  for (const item of contentItems ?? []) {
    const name = key(item.name);

    if (seen.has(name)) {
      continue;
    }

    if (kind === 'part' && BASE_PARTS.has(name)) {
      merged.push(item);
      continue;
    }

    if (kind === 'attribute' && isInternalAttribute(name)) {
      continue;
    }

    warnings.push(`${tag}: ${kind} "${name}" is documented in the content files but not found in the source`);
  }

  return merged;
}

// CSS properties are content-authoritative, so @cssprop is optional; an undocumented one still warns
function reconcileCssProperties (tag, manProps, contentProps) {
  const documented = new Set((contentProps ?? []).map((prop) => prop.name));

  for (const manProp of manProps ?? []) {
    if (!documented.has(manProp.name)) {
      warnings.push(`${tag}: CSS property "${manProp.name}" is declared with @cssprop but not documented in the content files`);
    }
  }

  return contentProps ?? [];
}

function reconcileEvents (tag, manEvents, contentEvents) {
  const content = new Map((contentEvents ?? []).map((event) => [event.name, event]));
  const seen    = new Set();
  const merged  = [];

  for (const manEvent of manEvents ?? []) {
    seen.add(manEvent.name);

    const curated = content.get(manEvent.name);
    const entry   = {
      name:        manEvent.name,
      description: resolveDescription(tag, 'event', manEvent.name, manEvent.description, curated?.description),
    };

    const detail = (manEvent.type?.text?.trim() ? manEvent.type.text : undefined) ?? curated?.detail;

    if (detail !== undefined) {
      entry.detail = detail;
    }

    merged.push(entry);
  }

  for (const event of contentEvents ?? []) {
    if (!seen.has(event.name)) {
      warnings.push(`${tag}: event "${event.name}" is documented in the content files but not emitted by the source`);
    }
  }

  return merged;
}

function reconcileProperties (tag, manMembers, contentProps) {
  const fields = new Map(
    (manMembers ?? [])
      .filter((member) => member.kind === 'field' && isPublicMember(member))
      .map((member) => [member.name, member]),
  );
  const merged = [];

  for (const prop of contentProps ?? []) {
    const member = fields.get(prop.name);

    if (!member) {
      warnings.push(`${tag}: property "${prop.name}" is documented in the content files but not found in the source`);
      continue;
    }

    const entry = { name: prop.name };
    const type  = (member.type?.text?.trim() ? expandAliases(member.type.text) : undefined) ?? prop.type;

    if (type !== undefined) {
      entry.type = member.readonly ? `${type} (read-only)` : type;
    }

    entry.description = resolveDescription(tag, 'property', prop.name, member.description, prop.description);
    merged.push(entry);
  }

  return merged;
}

function formatParameter (param) {
  const prefix = param.rest ? '...' : '';
  const type   = param.type?.text ? `: ${expandAliases(param.type.text)}` : '';

  if (param.default !== undefined) {
    return `${prefix}${param.name}${type} = ${param.default}`;
  }

  return `${prefix}${param.name}${param.optional ? '?' : ''}${type}`;
}

function reconcileMethods (tag, manMembers, contentMethods) {
  const methods = new Map(
    (manMembers ?? [])
      .filter((member) => member.kind === 'method' && isPublicMember(member))
      .map((member) => [member.name, member]),
  );
  const merged = [];

  for (const method of contentMethods ?? []) {
    const raw        = method.signature ?? '';
    const parenIndex = raw.indexOf('(');
    const name       = (parenIndex === -1 ? raw : raw.slice(0, parenIndex)).trim();
    const member     = methods.get(name);

    if (!member) {
      warnings.push(`${tag}: method "${name}" is documented in the content files but not found in the source`);
      continue;
    }

    const params  = (member.parameters ?? []).map(formatParameter).join(', ');
    const returns = member.return?.type?.text ? `: ${expandAliases(member.return.type.text)}` : '';

    merged.push({
      signature:   `${member.name}(${params})${returns}`,
      description: resolveDescription(tag, 'method', name, member.description, method.description),
    });
  }

  return merged;
}

const built = [];

for (const component of COMPONENTS) {
  const element = elements.get(component.tag);

  if (!element) {
    warnings.push(`${component.tag}: documented in the content files but has no custom element in the manifest`);
    continue;
  }

  built.push({
    tag:           component.tag,
    group:         component.group,
    summary:       component.summary,
    description:   component.description,
    attributes:    reconcile(component.tag, 'attribute', element.attributes, component.attributes, { includeType: true }),
    events:        reconcileEvents(component.tag, element.events, component.events),
    properties:    reconcileProperties(component.tag, element.members, component.properties),
    methods:       reconcileMethods(component.tag, element.members, component.methods),
    slots:         reconcile(component.tag, 'slot', element.slots, component.slots),
    parts:         reconcile(component.tag, 'part', element.cssParts, component.parts),
    cssProperties: reconcileCssProperties(component.tag, element.cssProperties, component.cssProperties),
    keyboard:      component.keyboard ?? [],
    examples:      component.examples ?? [],
  });
}

for (const tag of elements.keys()) {
  if (!COMPONENTS.some((component) => component.tag === tag)) {
    warnings.push(`${tag}: exists in the source but is not documented in the content files`);
  }
}

const header = `/*
 * GENERATED FILE — do not edit by hand.
 *
 * Built by scripts/build-docs-data.mjs from custom-elements.json and the content files.
 * Edit the component JSDoc or docs/content/components/ and run \`npm run docs\`.
 */

export const GROUP_ORDER = ${JSON.stringify(GROUP_ORDER)};

export const COMPONENTS = ${JSON.stringify(built, null, 2)};
`;

if (shadowed > 0) {
  console.log(`ℹ ${shadowed} content descriptions still to move into the JSDoc`);
}

if (warnings.length) {
  console.warn(`\n⚠ ${warnings.length} documentation drift warning(s):`);
  for (const warning of warnings) {
    console.warn(`  - ${warning}`);
  }
  console.warn('');
}

if (documentationWarningsFailBuild(warnings.length)) {
  console.error('✗ Documentation build failed because API drift warnings require correction.');
  process.exitCode = 1;
} else {
  writeFileSync(outputPath, header);
  console.log(`✓ Wrote docs/content/data.js — ${built.length} components from the manifest.`);
}
