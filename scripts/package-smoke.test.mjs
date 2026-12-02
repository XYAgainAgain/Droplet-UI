import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { ATTRIBUTE_SETS } from './attribute-sets.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Ignored in every checkout, and nothing else writes here
const WORK = join(ROOT, 'node_modules', '.cache', 'droplet-package-smoke');
const APP = join(WORK, 'app');
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

// npm's own CLI script when npm launched the run; otherwise the shell, with every argument quoted
const npm = (args, cwd) => process.env.npm_execpath?.endsWith('.js')
  ? execFileSync(process.execPath, [process.env.npm_execpath, ...args], { cwd, encoding: 'utf8' })
  : execFileSync(['npm', ...args.map((arg) => JSON.stringify(arg))].join(' '), { cwd, encoding: 'utf8', shell: true });

before(() => {
  rmSync(WORK, { recursive: true, force: true });
  mkdirSync(APP, { recursive: true });
  const tarball = npm(['pack', '--pack-destination', WORK, '--silent'], ROOT).trim().split('\n').at(-1);
  writeFileSync(join(APP, 'package.json'), JSON.stringify({ name: 'smoke-app', private: true, type: 'module' }));
  npm(['install', join(WORK, tarball), '--no-audit', '--no-fund', '--offline', '--silent'], APP);
});

after(() => rmSync(WORK, { recursive: true, force: true }));

const ENTRIES = [
  'droplet-ui', 'droplet-ui/core', 'droplet-ui/register', 'droplet-ui/compat', 'droplet-ui/backdrop',
  'droplet-ui/button', 'droplet-ui/select', 'droplet-ui/tabs', 'droplet-ui/snippet',
];

test('every documented entry point evaluates in plain Node and registers nothing', () => {
  const script = `
    const results = {};
    for (const entry of ${JSON.stringify(ENTRIES)}) {
      const mod = await import(entry);
      results[entry] = Object.keys(mod).length;
    }
    const root = await import('droplet-ui');
    results.defineAll = root.defineAll();
    const button = (await import('droplet-ui/button')).DropletButton;
    results.sameClass = (await import('droplet-ui/register')).DropletButton === button;
    results.legacyPathSameClass = [root, await import('droplet-ui/dist/jelly.js'), await import('droplet-ui/dist/droplet.js')].every((mod) => mod.DropletButton === button);
    const backdropBundle = await import('droplet-ui/dist/droplet-backdrop.js');
    results.backdropBundle = backdropBundle.DropletButton === button && backdropBundle.registerBackdrop === (await import('droplet-ui/backdrop')).registerBackdrop;
    results.compatExtends = (await import('droplet-ui/compat')).JellyButton.prototype instanceof root.DropletButton;
    results.experimentalGone = await import('droplet-ui/experimental').then(() => false, (error) => error.code === 'ERR_MODULE_NOT_FOUND');
    console.log(JSON.stringify(results));
  `;
  const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: APP, encoding: 'utf8' }));
  for (const entry of ENTRIES) assert.ok(out[entry] > 0, `${entry} exports something`);
  assert.deepEqual(out.defineAll, { defined: [], alreadyDefined: [], collisions: [] });
  assert.equal(out.sameClass, true, 'two entries share one class, not two copies');
  assert.equal(out.legacyPathSameClass, true, "Jelly UI's dist/jelly.js import joins the root's module graph");
  assert.equal(out.backdropBundle, true, "a bundler's dist/droplet-backdrop.js joins the root and backdrop graph");
  assert.equal(out.compatExtends, true);
  assert.equal(out.experimentalGone, true, 'droplet-ui/experimental resolves to no file');
});

test('the single-file bundle and its Jelly UI path ship beside the module tree, with every attribute set expanded and no web font', () => {
  const dist = join(APP, 'node_modules', 'droplet-ui', 'dist');
  assert.ok(readFileSync(join(dist, 'droplet.js'), 'utf8').length > 10000);
  assert.ok(readFileSync(join(dist, 'droplet-backdrop.js'), 'utf8').includes('#version 300 es'), 'the backdrop bundle ships with its shaders');
  assert.equal(readFileSync(join(dist, 'droplet-backdrop.d.ts'), 'utf8').trim(), "export * from './esm/droplet-backdrop.js';");
  assert.equal(readFileSync(join(dist, 'jelly.js'), 'utf8').trim(), "export * from './droplet.js';");
  assert.equal(PKG.exports['./dist/*'], './dist/*');

  for (const file of ['droplet.d.ts', 'esm/components/card/index.d.ts']) {
    const types = readFileSync(join(dist, file), 'utf8');
    assert.ok(types.includes(` * ${ATTRIBUTE_SETS.physics.at(-1)}`), `${file} carries the physics set`);
    assert.ok(!types.includes('@attrset'), `${file} has no @attrset tag left`);
  }

  const module = readFileSync(join(dist, 'esm/components/card/index.js'), 'utf8');
  assert.ok(module.includes('Shared attributes: `feel`'), 'the card module names the physics set');
  assert.ok(!module.includes('@attrset'), 'the card module has no @attrset tag left');

  const packed = readdirSync(join(APP, 'node_modules', 'droplet-ui'), { recursive: true });
  assert.deepEqual(packed.filter((file) => file.endsWith('.woff2')), [], 'the docs font stays out of the tarball');
});

test('a strict TypeScript consumer type-checks against the published declarations', () => {
  writeFileSync(join(APP, 'consumer.ts'), `
    import { DropletElement, JellyElement, defineAll, type DropletConfig } from 'droplet-ui';
    import { DropletBody } from 'droplet-ui/core';
    import { defineButton, TAGS } from 'droplet-ui/register';
    import { JellyButton, defineCompat } from 'droplet-ui/compat';
    import { DropletSelect } from 'droplet-ui/select';
    import { DropletSnippet, defineSnippet } from 'droplet-ui/snippet';
    import { registerBackdrop, type BackdropFrame } from 'droplet-ui/backdrop';
    import { DropletButton, registerBackdrop as bundled, type BackdropHandle } from 'droplet-ui/dist/droplet-backdrop.js';
    const same: typeof registerBackdrop = bundled;
    const render = (frame: BackdropFrame, handle: BackdropHandle | null): number => frame.lenses.length + (handle ? 1 : 0);
    const config: Partial<DropletConfig> = { pressure: 1 };
    const tag: string = TAGS.button;
    const snippetTag: 'droplet-snippet' = TAGS.snippet;
    const copied = (el: DropletSnippet): Promise<boolean> => el.copy();
    export const pieces = [DropletElement, JellyElement, defineAll, DropletBody, defineButton, JellyButton, defineCompat, DropletSelect, DropletSnippet, defineSnippet, copied, config, tag, snippetTag, DropletButton, same, render];
  `);
  writeFileSync(join(APP, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, noEmit: true, target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2022', 'DOM', 'DOM.Iterable'], skipLibCheck: false },
    files: ['consumer.ts'],
  }));
  execFileSync(process.execPath, [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', APP], { cwd: APP, encoding: 'utf8' });
});

// Every JellyElement member in Jelly UI 1.1.0's jelly.d.ts, so a rename that drops one fails here
const JELLY_1_1_MEMBERS = [
  'body', 'built', 'dpr', 'cssW', 'cssH', 'config', 'canvas', 'ctx', 'resizeObserver', 'attributeObserver', 'focusVisible',
  'frameDt', 'colorEasing', 'eased', 'probe', 'hostFocusTarget', 'hostFocusHandler', 'pressPointerId', 'keyboardActive',
  'onThemeChange', 'onMotionChange', 'onWindowResize', 'styles', 'content', 'shape', 'fill', 'onBuilt', 'onShape', 'frame',
  'connectedCallback', 'disconnectedCallback', 'reducedMotion', 'build', 'observeResize', 'jellyBox', 'applyShape',
  'reshapeMembrane', 'clearCanvas', 'paintBody', 'defaultFrame', 'surfaceBorder', 'focusRing', 'ringColor', 'easeColor',
  'rgbaTuple', 'rgbTriple', 'colorString', 'mixColor', 'resolveColor', 'trackFocus', 'useHostFocusTarget',
  'syncHostFocusTarget', 'requestFrame', 'toLocal', 'pressAt', 'moveAt', 'releaseBody', 'centerPulse', 'centerPop', 'wirePress',
];

test('a strict TypeScript subclass still reaches every Jelly UI 1.1.0 JellyElement member', () => {
  writeFileSync(join(APP, 'legacy.ts'), `
    import { JellyElement } from 'droplet-ui';
    export class Legacy extends JellyElement {
      override jellyBox (): ReturnType<JellyElement['jellyBox']> {
        return { ...super.jellyBox(), offsetX: 0 };
      }

      touch (): unknown[] {
        this.probe = undefined;
        return [JellyElement.PAD, ${JELLY_1_1_MEMBERS.map((name) => `this.${name}`).join(', ')}];
      }
    }
  `);
  writeFileSync(join(APP, 'tsconfig.legacy.json'), JSON.stringify({
    compilerOptions: { strict: true, noEmit: true, target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', lib: ['ES2022', 'DOM', 'DOM.Iterable'], skipLibCheck: false },
    files: ['legacy.ts'],
  }));
  execFileSync(process.execPath, [join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', join(APP, 'tsconfig.legacy.json')], { cwd: APP, encoding: 'utf8' });
});

test('a non-Vite bundler (esbuild) bundles the package without its Vite-only imports', async () => {
  const esbuild = await import(pathToFileURL(join(ROOT, 'node_modules', 'esbuild', 'lib', 'main.js')).href);
  writeFileSync(join(APP, 'entry.js'), "import 'droplet-ui';\nimport { DropletButton } from 'droplet-ui/button';\nconsole.log(DropletButton.name);\n");
  writeFileSync(join(APP, 'button-only.js'), "import { DropletButton } from 'droplet-ui/button';\nconsole.log(DropletButton.name);\n");
  const bundle = async (entry, minify) => {
    const result = await esbuild.build({ entryPoints: [join(APP, entry)], bundle: true, minify, write: false, format: 'esm', absWorkingDir: APP, logLevel: 'silent' });
    assert.equal(result.errors.length, 0);
    return result.outputFiles[0].text;
  };
  const readable = await bundle('entry.js', false);
  assert.match(readable, /registerPreset\("feel", "gel"/, 'the built-in gel preset survives bundling');
  assert.match(readable, /defineAll\(\{ strict: false \}\);\s*defineCompat\(\);/, 'the root still registers');
  assert.ok((await bundle('button-only.js', true)).length < (await bundle('entry.js', true)).length / 2, 'a component subpath pulls in less than the whole library');
});
