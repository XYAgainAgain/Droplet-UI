// custom-elements-manifest.config.mjs imports src/registry/tags.ts; on a Node without type stripping the
// analyzer drops that config with only a log line, so a manifest missing Jelly UI's aliases fails here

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
