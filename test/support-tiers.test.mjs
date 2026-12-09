import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogFor } from '../src/catalog.mjs';
import { supportTierQuestion, supportTiers } from '../src/support-tiers.mjs';

const effects = [[8, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16]];
const card = (id, type, events) => ({ id, name: `Card ${id}`, type, events, rarity: 3, effects, release: '2021-02-24' });
const skills = [
  { id: 101, name: 'Medium hint', fit: { style: ['Front Runner'], distance: ['Medium'], value: 1 } },
  { id: 102, name: 'Sprint hint', fit: { distance: ['Sprint'], value: 1 } },
  { id: 103, name: 'Debuff hint', debuff: true, fit: { value: 1 } },
];
const base = { schema: 1, version: 'test', asOf: '2026-12-09', skills };
const global = catalogFor({ ...base, region: 'Global', supports: [card(1, 'Wit', [101]), card(2, 'Wit', [102]), card(3, 'Speed', [101])],
  japan: { ...base, region: 'JP', supports: [card(1, 'Wit', [101]), card(4, 'Wit', [103]),
    { ...card(5, 'Wit', [101]), release: '2027-01-15' }] } });
const account = { supports: [{ id: 1, level: 30, limitBreak: 0 }, { id: 2, level: 30, limitBreak: 0 }, { id: 3, level: 50, limitBreak: 4 }] };
const target = { type: 'Wit', style: 'Front Runner', distance: 'Medium', surface: 'Turf' };

test('support tiers compare one type at actual account levels and keep released JP cards separate', () => {
  const owned = supportTiers(account, global, { ...target, scope: 'owned' });
  assert.deepEqual(owned.rows.map(row => [row.id, row.level]), [[1, 30], [2, 30]]);
  assert.deepEqual(supportTiers(account, global, { ...target, distance: 'Sprint' }).rows.map(row => row.id), [2, 1]);
  const japan = supportTiers(account, global, { ...target, scope: 'jp', role: 'debuffer' });
  assert.equal(japan.region, 'JP');
  assert.deepEqual(japan.rows.map(row => [row.id, row.level, row.onGlobal]), [[4, 50, false], [1, 50, true]]);
  assert.deepEqual(supportTiers(account, global, { ...target, scope: 'jp-only' }).rows.map(row => row.id), [4]);
  assert.deepEqual(Object.keys(global.supports), ['1', '2', '3']);
});

test('the explanation query selects a structured tier list', () => {
  const input = supportTierQuestion('Tier lista Wit JP pod Front Runner Medium');
  assert.deepEqual(input, { scope: 'jp', type: 'Wit', role: 'racer', style: 'Front Runner', distance: 'Medium', surface: 'Turf' });
  assert.equal(supportTierQuestion('Jaki parent do Medium?'), null);
});
