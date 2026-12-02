// A Node without type stripping drops the analyzer config (it imports tags.ts) with only a log line, so missing Jelly UI aliases fail here
// Mirrors the alias test in docs-integrity.test.mjs, on source tags so it runs before a build

import { readFileSync } from 'node:fs';

const LEGACY_COUNT = 40;

const fail = (lines) => {
  for (const line of lines) console.error(line);
  process.exit(1);
};

let tags;

try {
  tags = await import('../src/registry/tags.ts');
} catch (error) {
  fail([
    `✗ Could not load src/registry/tags.ts: ${error.message}`,
    `  It needs Node 22.18+ or 23.6+ to strip types (this is Node ${process.versions.node}, type stripping: ${process.features?.typescript ?? 'off'}).`,
  ]);
}

const { TAGS, LEGACY_TAGS } = tags;
const legacyOf = new Map(Object.keys(TAGS).map((key) => [TAGS[key], LEGACY_TAGS[key]]));
const manifest = JSON.parse(readFileSync(new URL('../custom-elements.json', import.meta.url), 'utf8'));
const elements = manifest.modules
  .flatMap((module) => module.declarations ?? [])
  .filter((declaration) => declaration.customElement && declaration.tagName);

const names    = elements.map((element) => element.tagName);
const expected = new Set(Object.values(TAGS));
const errors   = [];

if (Object.keys(LEGACY_TAGS).length !== LEGACY_COUNT) {
  errors.push(`✗ The registry names ${Object.keys(LEGACY_TAGS).length} legacy tags, not ${LEGACY_COUNT}.`);
}

if (new Set(names).size !== names.length || names.length !== expected.size || names.some((name) => !expected.has(name))) {
  errors.push(`✗ custom-elements.json names [${names.join(', ')}], not each registry tag once.`);
}

for (const element of elements) {
  if (element.legacyTagName !== legacyOf.get(element.tagName)) {
    errors.push(`✗ ${element.tagName} has legacyTagName ${element.legacyTagName}, not ${legacyOf.get(element.tagName)}.`);
  }
}

if (errors.length > 0) fail(errors);
