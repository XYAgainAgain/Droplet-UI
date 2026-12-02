import { test } from 'node:test';
import assert from 'node:assert/strict';

const EMPTY = { defined: [], alreadyDefined: [], collisions: [] };

test('the core entry evaluates in plain Node', async () => {
  assert.equal(typeof globalThis.document, 'undefined');
  const mod = await import('../dist/esm/core/index.js');
  assert.equal(typeof mod.DropletBody, 'function');
  assert.equal(typeof mod.traceSmoothPath, 'function');
});

test('the register entry evaluates in plain Node and defines nothing', async () => {
  assert.equal(typeof globalThis.customElements, 'undefined');
  const { defineAll } = await import('../dist/esm/register.js');
  assert.deepEqual(defineAll(), EMPTY);
});

test('the root entry and the single-file bundle evaluate in plain Node', async () => {
  for (const path of ['../dist/esm/droplet.js', '../dist/droplet.js', '../dist/esm/droplet-backdrop.js', '../dist/droplet-backdrop.js']) {
    const mod = await import(path);
    assert.equal(typeof mod.DropletElement, 'function', path);
    assert.equal(mod.JellyElement, mod.DropletElement, path);
    assert.deepEqual(mod.defineAll(), EMPTY, path);
    assert.deepEqual(mod.defineCompat(), EMPTY, path);
  }
});

test('the root entry carries scene light, where setting lights is a no-op in plain Node', async () => {
  const { setLights, getLights, materialRecord } = await import('../dist/esm/droplet.js');
  setLights([{ kind: 'ambient', intensity: 0.5 }]);
  assert.deepEqual(getLights(), []);
  assert.equal(materialRecord('gloss').specular > 0, true);
  assert.equal(materialRecord('matte').specular, 0);
});

test('the backdrop entry evaluates in plain Node and defines nothing', async () => {
  const mod = await import('../dist/esm/backdrop.js');
  assert.equal(typeof mod.sampleBackdrop, 'function');
  assert.equal(typeof mod.watchBackdrop, 'function');
  assert.equal(typeof globalThis.customElements, 'undefined');
});

test('the backdrop bundles carry the backdrop entry, and the root bundle carries no shader source', async () => {
  const { readFile } = await import('node:fs/promises');
  const backdrop = await import('../dist/esm/backdrop.js');
  for (const path of ['../dist/esm/droplet-backdrop.js', '../dist/droplet-backdrop.js']) {
    const mod = await import(path);
    for (const name of Object.keys(backdrop)) assert.equal(typeof mod[name], typeof backdrop[name], `${path} ${name}`);
    assert.equal(typeof mod.registerBackdrop, 'function', path);
  }
  const root = await readFile(new URL('../dist/droplet.js', import.meta.url), 'utf8');
  for (const marker of ['#version 300 es', '@fragment', 'createGlassPass']) {
    assert.ok(!root.includes(marker), `dist/droplet.js carries ${marker}`);
  }
});

test('the compat entry evaluates in plain Node and defines nothing', async () => {
  const { defineCompat, JellyButton } = await import('../dist/esm/compat/index.js');
  assert.equal(typeof JellyButton, 'function');
  assert.deepEqual(defineCompat(), EMPTY);
});

test('every component entry evaluates in plain Node', async () => {
  const { readdirSync } = await import('node:fs');
  const dirs = readdirSync(new URL('../src/components', import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory());
  assert.ok(dirs.length > 0);
  for (const dir of dirs) {
    const mod = await import(`../dist/esm/components/${dir.name}/index.js`);
    assert.ok(Object.keys(mod).length > 0, dir.name);
  }
});

test("dist/jelly.js stays Jelly UI's bundle path as a thin re-export of droplet.js", async () => {
  const { readFile } = await import('node:fs/promises');
  const stub = await readFile(new URL('../dist/jelly.js', import.meta.url), 'utf8');
  assert.equal(stub.trim(), "export * from './droplet.js';");
  const legacy = await import('../dist/jelly.js');
  const canonical = await import('../dist/droplet.js');
  assert.equal(legacy.DropletElement, canonical.DropletElement);
  assert.equal(legacy.JellyElement, canonical.DropletElement);
});
