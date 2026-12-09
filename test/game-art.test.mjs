import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { readArtReport } from '../src/game-art.mjs';
import { publicArt, publicArtUrl } from '../src/public-art.mjs';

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

test('public GameTora images are fetched by exact variant, cached, revalidated and available offline', async () => {
  const root = resolve('.uma-local', 'tests');
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(join(root, 'art-'));
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAAAAgABJRU5ErkJggg==', 'base64');
  let time = 0;
  const called = [];
  const loader = await publicArt(directory, async (url, options) => {
    called.push([url, options.headers]);
    if (time > 2000) throw new Error('Offline');
    if (time > 0) return new Response(null, { status: 304, headers: { 'cache-control': 'max-age=1' } });
    return new Response(pixel, { headers: { 'content-type': 'image/png', 'cache-control': 'max-age=1', etag: 'sample' } });
  }, () => time);
  try {
    const key = 'trainee-102002';
    assert.equal(publicArtUrl(key), 'https://media.gametora.com/umamusume/characters/portrait/trainee/256/102002.png');
    assert.equal(publicArtUrl('../skill-10011'), null);
    assert.deepEqual(await Promise.all([loader.get(key), loader.get(key)]), [pixel, pixel]);
    assert.equal(called.length, 1);
    time = 1100;
    assert.deepEqual(await loader.get(key), pixel);
    assert.equal(called[1][1]['If-None-Match'], 'sample');
    time = 3000;
    assert.deepEqual(await loader.get(key), pixel);
    assert.equal(called.length, 3);
  } finally { loader.close(); }
});
