// A Node without type stripping drops the analyzer config (it imports tags.ts) with only a log line, so missing Jelly UI aliases fail here

import { readFileSync } from 'node:fs';

const LEGACY_COUNT = 40;

const manifest = JSON.parse(readFileSync(new URL('../custom-elements.json', import.meta.url), 'utf8'));
const aliases  = manifest.modules
  .flatMap((module) => module.declarations ?? [])
  .filter((declaration) => declaration.customElement && declaration.legacyTagName);

if (aliases.length !== LEGACY_COUNT) {
  const stripping = process.features?.typescript ?? false;

  console.error(`✗ custom-elements.json names ${aliases.length} legacy tags, not ${LEGACY_COUNT}.`);
  console.error(`  The analyzer config imports src/registry/tags.ts, which needs Node 22.18+ or 23.6+ to strip types (this is Node ${process.versions.node}, type stripping: ${stripping || 'off'}).`);
  process.exit(1);
}
