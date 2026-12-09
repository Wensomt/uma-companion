import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogFor, emptyCatalog } from '../src/catalog.mjs';
import { catalogUpdater } from '../src/catalog-refresh.mjs';

test('catalog refresh handles a new Steam build without manual input and retains the last catalog on a failure', async () => {
  let version = '100';
  let time = Date.UTC(2026, 11, 5);
  let data;
  let calls = 0;
  let online = true;
  const raw = { runs: [], characters: [], supports: [] };
  const updater = catalogUpdater({
    account: () => raw, today: () => '2026-12-05', stamp: () => time,
    installation: async () => ({ build: version, stamp: version }),
    current: () => ({ data, parsed: data ? catalogFor(data) : emptyCatalog() }),
    save: async latest => { data = latest; },
    fetchPublic: async (asOf, build) => {
      calls++;
      if (!online) throw new Error('Public catalog offline');
      return { schema: 1, region: 'Global', version: 'test-' + build, asOf, characters: build === '100' ? [] : [{ id: 100101 }] };
    },
  });
  await updater.refresh();
  await updater.refresh();
  assert.equal(calls, 1);
  assert.equal(data.gameVersion, '100');
  version = '101';
  online = false;
  await updater.refresh();
  assert.equal(updater.state().status, 'cached');
  assert.equal(data.gameVersion, '100');
  await updater.refresh();
  assert.equal(calls, 2);
  online = true;
  time += 6 * 60_000;
  await updater.refresh();
  assert.equal(data.gameVersion, '101');
  assert.equal(data.characters[0].id, 100101);
  assert.equal(updater.state().status, 'ok');
});
