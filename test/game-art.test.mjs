import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readArtReport } from '../src/game-art.mjs';

test('art diagnostics distinguish missing bundles from files a standard decoder rejects', () => {
  const missing = { requested: 1, mapped: 1, onDisk: 0, images: 0, errors: {} };
  const lz4 = { ...missing, onDisk: 1, errors: { 'lz4-block': 2 } };
  const report = (manifest, coverage, keys = []) => readArtReport(JSON.stringify({ manifest, coverage, keys }));
  const coverage = { trainee: missing, support: missing, skill: missing };
  assert.equal(report(null, coverage).status, 'manifest-missing');
  assert.equal(report('abc', coverage).status, 'assets-missing');
  assert.equal(report('abc', { ...coverage, skill: lz4 }).status, 'not-readable');
  const partial = report('abc', { ...coverage, skill: { ...lz4, images: 1 } }, ['skill-10011', '../unrelated']);
  assert.equal(partial.status, 'partial');
  assert.deepEqual(partial.keys, ['skill-10011']);
});
