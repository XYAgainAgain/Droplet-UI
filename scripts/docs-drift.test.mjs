import assert from 'node:assert/strict';
import test from 'node:test';

import { SHADOWING_FAILS, documentationWarningsFailBuild } from './docs-drift.mjs';

test('passes with zero documentation warnings', () => {
  assert.equal(documentationWarningsFailBuild(0), false);
});

test('fails at one documentation warning', () => {
  assert.equal(documentationWarningsFailBuild(1), true);
});

test('exports SHADOWING_FAILS as a boolean', () => {
  assert.equal(typeof SHADOWING_FAILS, 'boolean');
});
