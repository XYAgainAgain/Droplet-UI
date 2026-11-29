// tsc and the module build copy class docs verbatim, so published .d.ts and .js files need their @attrset tags replaced too

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expandAttributeSets } from './attribute-sets.mjs';
import { nameAttributeSets }   from './attribute-sets.mjs';

const DIST = fileURLToPath(new URL('../dist', import.meta.url));

// Replaced in full before any write, so a bad tag leaves dist/ untouched
const pending = [];
let declarations = 0;

for (const entry of readdirSync(DIST, { recursive: true, withFileTypes: true })) {
  const declaration = entry.name.endsWith('.d.ts');

  if (!entry.isFile() || !(declaration || entry.name.endsWith('.js'))) {
    continue;
  }

  const path   = join(entry.parentPath, entry.name);
  const source = readFileSync(path, 'utf8');
  const output = (declaration ? expandAttributeSets : nameAttributeSets)(source, relative(DIST, path));

  if (output !== source) {
    pending.push([path, output]);
    declarations += declaration ? 1 : 0;
  }
}

for (const [path, output] of pending) {
  writeFileSync(path, output);
}

console.log(`✓ Expanded @attrset tags in ${declarations} declaration files and named them in ${pending.length - declarations} modules.`);
