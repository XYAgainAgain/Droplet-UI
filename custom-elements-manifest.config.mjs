import { readFileSync } from 'node:fs';

import { LEGACY_TAGS, TAGS } from './src/registry/tags.ts';
import { expandAttributeSets } from './scripts/attribute-sets.mjs';

const legacyOf = new Map(Object.entries(LEGACY_TAGS).map(([key, legacy]) => [TAGS[key], legacy]));

// Records each Jelly UI tag as metadata, so tools see one component with an alias, not two; newer tags get none
const legacyAliases = {
  name: 'droplet-legacy-aliases',
  packageLinkPhase ({ customElementsManifest }) {
    for (const module of customElementsManifest.modules) {
      for (const declaration of module.declarations ?? []) {
        if (declaration.customElement && legacyOf.has(declaration.tagName)) {
          declaration.legacyTagName = legacyOf.get(declaration.tagName);
        }
      }
    }
  },
};

export default {
  globs: ['src/components/**/*.ts', 'src/element/**/*.ts'],
  exclude: ['src/**/*.test.ts'],
  outdir: '.',
  litelement: false,
  dev: false,
  plugins: [legacyAliases],
  // Mirrors the analyzer's default module creation (cli.js, 0.11), on source with every @attrset expanded
  overrideModuleCreation ({ ts, globs }) {
    return globs.map((glob) => ts.createSourceFile(glob, expandAttributeSets(readFileSync(glob, 'utf8'), glob), ts.ScriptTarget.ES2015, true));
  },
};
