import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { demoAccount, demoCatalog, demoVeterans, demoSupports } from '../fixtures/demo.mjs';
import { catalogFor } from '../src/catalog.mjs';
import { chooseDeck, makeAgenda, selectAgenda } from '../src/career.mjs';
import { explain } from '../src/explain.mjs';
import { CHARACTERS, decodeAccount, emptyAccount, mergeImport, SUPPORT, TRAINED } from '../src/import.mjs';
import { comparePair, inheritance, roleScores } from '../src/lineage.mjs';
import { applyDecision, decisionKey, normalizeTarget, recommend } from '../src/planner.mjs';
import { localStore } from '../src/storage.mjs';
import { localPortraits } from '../src/portraits.mjs';
import { simulate } from '../src/simulation.mjs';
import { attachMaster } from '../src/master.mjs';
import { accountOpportunity } from '../src/account-plan.mjs';
import { chooseScenario } from '../src/scenario.mjs';
import { announcedGlobalEvents, futureContent } from '../src/foresight.mjs';
import { createApp } from '../server.mjs';
import { withMasterTraining } from '../src/master-supports.mjs';
import { manualTraining, startingUniqueStats, supportFacts } from '../src/support-mechanics.mjs';

const book = catalogFor(demoCatalog);
const account = decodeAccount(demoAccount(), book);
const trainee = book.characters[900101];
const target = normalizeTarget({ traineeId: trainee.id, courseId: 1, prioritySkillId: 210 }, book);
const tmp = resolve('.uma-local', 'tests');
const directory = async () => { await mkdir(tmp, { recursive: true }); return mkdtemp(join(tmp, 'run-')); };

test('account choice applies the selected route with its own agenda and deck only in matching context', () => {
  const step = (id, skill) => ({ trainee: { id }, parents: [{ key: 'p' + id }],
    modes: { auto: { deck: { cards: [{ id, level: 20 }] }, agenda: { scenario: { id }, race: skill } } } });
  const final = step(1, 'final race');
  const rebuild = step(2, 'parent race');
  const plan = { target: { purpose: 'account', traineeId: 1 }, revision: 'v1', status: 'final', careers: 1, steps: [final],
    routes: [{ id: 'branch', status: 'rebuild-parent', careers: 2, steps: [rebuild, final] }] };
  const advice = { selected: { id: 'branch' }, context: decisionKey(plan) };
  assert.equal(applyDecision(plan, advice).steps[0], rebuild);
  assert.equal(applyDecision(plan, advice).selection.source, 'model');
  assert.equal(applyDecision(plan, advice, 'next').steps[0], final);
  assert.equal(applyDecision({ ...plan, revision: 'v2' }, advice).steps[0], final);
});

test('full live roster removal records history while partial imports preserve current runs', async () => {
  const store = await localStore(await directory(), '');
  const a = { ...demoVeterans[0], viewer_id: 123 };
  const b = { ...demoVeterans[1], viewer_id: 123 };
  await store.live({ [TRAINED]: { viewerId: 123, data: [a, b] } });
  assert.deepEqual(store.read().runs.map(row => row.presence), ['current', 'current']);
  await store.live({ [TRAINED]: { viewerId: 123, data: [a], complete: false } });
  assert.deepEqual(store.read().runs.map(row => row.presence), ['current', 'current']);
  await store.live({ [TRAINED]: { viewerId: 123, data: [a] } });
  assert.deepEqual(store.read().runs.map(row => row.presence), ['current', 'historical']);
});

test('only an authorized account request can close the local host', async () => {
  const app = await createApp({ directory: await directory(), port: 0, initialFolder: '' });
  try {
    const closed = new Promise(resolve => app.server.once('close', resolve));
    const { token } = await fetch(app.url + '/api/state').then(response => response.json());
    const post = (body, key = token) => fetch(app.url + '/api/shutdown', { method: 'POST',
      headers: { Origin: app.url, 'X-Uma-Token': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal((await post({}, 'wrong')).status, 403);
    assert.equal((await post({ demo: true })).status, 409);
    assert.equal((await post({})).status, 200);
    await closed;
    assert.equal(app.server.listening, false);
  } finally { if (app.server.listening) app.shutdown(); }
});

test('live snapshots deduplicate, keep absent collections and reject a different account', async () => {
  const dir = await directory();
  const store = await localStore(dir, '');
  const viewerId = 123;
  await store.live({ [SUPPORT]: { viewerId, data: [{ support_card_id: 32001, level: 30 }] } });
  const snapshot = { [CHARACTERS]: { viewerId, game_version: '12345', data: [{ card_id: 910101 }] } };
  const initial = await store.live(snapshot);
  assert.ok(initial.at);
  assert.equal((await store.live(snapshot)).at, null);
  assert.equal(store.read().supports.length, 1);
  assert.equal(store.read().gameVersion, '12345');
  const expanded = { [CHARACTERS]: { ...snapshot[CHARACTERS], data: [{ card_id: 910101 }, { card_id: 910102 }] } };
  assert.ok((await store.live(expanded)).at);
  await assert.rejects(() => store.live({
    [SUPPORT]: { viewerId, data: [] },
    [CHARACTERS]: { viewerId: 456, data: [] },
  }), /another account/);
  assert.equal(store.read().imports[CHARACTERS].source, 'live');
  assert.equal(store.read().characters.length, 2);
  assert.equal(store.read().supports.length, 1);
});

test('local portraits keep separate outfits and accept only raster image media', async () => {
  const portraits = localPortraits(await directory());
  const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAAAAgAB5Sf83AAAAABJRU5ErkJggg==';
  await portraits.save(910101, pixel);
  assert.deepEqual(await portraits.ids(), [910101]);
  assert.equal((await portraits.get(910101)).type, 'image/png');
  assert.equal(await portraits.get(910102), null);
  await assert.rejects(() => portraits.save('../portrait', pixel), /Choose a PNG/);
  await assert.rejects(() => portraits.save(910101, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64')), /Choose a PNG/);
});

test('a direct inherited unique uses its own measured skill and repeated hints do not add a second purchase', () => {
  const [left, right] = account.runs.filter(run => run.charaId !== trainee.charaId);
  const id = 100201;
  const inheritedId = 900201;
  const mechanics = { ...book, skills: { ...book.skills,
    [id]: { id, name: 'Angling and Scheming', inheritedId, fit: { value: 8 } },
    [inheritedId]: { id: inheritedId, name: 'Angling and Scheming', fit: { value: 0.6 } } },
  skillEvidence: { ['1/' + target.style + '/' + inheritedId]: { samples: 16, gain: 0.09, activation: [8] } } };
  const green = { kind: 'green', name: 'Angling and Scheming', stars: 3, skillId: id };
  const a = { ...left, sparks: [green], branch: [null, null] };
  const b = { ...right, sparks: [], branch: [null, null] };
  const direct = comparePair(trainee, a, b, target, mechanics);
  assert.equal(direct.skillRows[0].testedId, inheritedId);
  assert.equal(direct.skillRows[0].fit.evidence, 'simulated-inherited');
  const duplicate = comparePair(trainee, a, { ...b, branch: [{ ...left, sparks: [green] }, null] }, target, mechanics);
  assert.equal(duplicate.breakdown.green, direct.breakdown.green);
});

test('umadump contract decodes encoded factors, levels, ancestry, and preserves distinct runs', () => {
  const fresh = mergeImport(demoAccount(), TRAINED, demoVeterans);
  assert.equal(fresh.runs.length, demoVeterans.length);
  const list = decodeAccount(fresh, book).runs;
  assert.equal(list.filter(run => run.name === 'Maruzensky').length, 2);
  assert.deepEqual(list[0].sparks.map(spark => spark.kind), ['blue', 'pink', 'green', 'whiteSkill', 'whiteRace']);
  assert.deepEqual(list[0].sparks.map(spark => spark.stars), [3, 3, 2, 1, 2]);
  assert.equal(list[0].ancestry.length, 6);
  assert.equal(list[0].stats.Wit, 770);
  assert.equal(list[0].aptitudes.Sprint, 'A');
  assert.ok(!JSON.stringify(fresh).includes('trained_chara_id'));
  const tree = inheritance(trainee, [list[0], null, list[0].branch[0], null, null, null]);
  assert.equal(tree.blue.Speed, 21);
  assert.equal(tree.blue.Stamina, 9);
});

test('incomplete import and unknown IDs keep previous evidence distinct from a confirmed zero', () => {
  let state = mergeImport(emptyAccount(), TRAINED, [demoVeterans[0], {}]);
  assert.equal(state.imports[TRAINED].skipped, 1);
  assert.equal(state.supports, null);
  assert.throws(() => mergeImport(state, SUPPORT, { unexpected: [] }), /Unexpected/);
  const partial = { trained_chara_id: 201, card_id: 900201, speed: 1160 };
  state = mergeImport(state, TRAINED, [partial]);
  assert.equal(state.runs[0].historyKnown, true);
  assert.equal(state.runs[0].history.length, 4);
  assert.equal(state.runs[0].factors.length, 5);
  state = mergeImport(state, TRAINED, [{ trained_chara_id: 9, card_id: 900601,
    factor_info_array: [{ factor_id: 999003, level: 0 }], race_result_list: [{ program_id: 9999, result_rank: 1 }] }]);
  const decoded = decodeAccount(state, book);
  assert.ok(decoded.warnings.includes('Factor #9990'));
  assert.ok(decoded.warnings.includes('Race program #9999'));
  assert.equal(decoded.runs.at(-1).raceEvidence.status, 'missing');
});

test('alternate outfit conflicts as parent, while the trainee may occupy a grandparent slot', () => {
  const [left, , right, , , , alternate] = account.runs;
  assert.ok(comparePair(trainee, alternate, left, target, book).errors.includes('trainee-parent'));
  const branch = { ...left, branch: [alternate, left.branch[1]] };
  assert.deepEqual(comparePair(trainee, branch, right, target, book).errors, []);
  const same = comparePair(trainee, account.runs[1], left, target, book);
  assert.ok(same.errors.includes('duplicate-parents'));
});

test('repeated G1 is counted once per relationship and a white race spark is independent', () => {
  const [left, alternate, right] = account.runs;
  assert.deepEqual(left.raceEvidence.wins, [901, 905]);
  assert.deepEqual(alternate.raceEvidence.wins, [903]);
  assert.equal(alternate.sparks.find(spark => spark.kind === 'whiteRace').raceId, 901);
  const first = comparePair(trainee, left, right, target, book);
  const next = comparePair(trainee, alternate, right, target, book);
  assert.deepEqual(first.relation.g1[0].races, [901, 905]);
  assert.deepEqual(next.relation.g1[0].races, [903]);
  assert.ok(first.relation.g1Points > next.relation.g1Points);
  assert.ok(first.breakdown.white < next.breakdown.white);
  assert.equal(first.relation.basePoints, next.relation.basePoints);
});

test('Independent Training blocks same character and historically borrowed cards, allows one confirmed rental', () => {
  const owned = account.supports.slice(0, 5);
  const borrow = { id: 9909, level: 50, limitBreak: 4 };
  const deck = chooseDeck(trainee, owned, borrow, book, target, 'auto', 4);
  const manual = chooseDeck(trainee, owned, borrow, book, target, 'manual', 4);
  assert.equal(deck.cards.length, 6);
  assert.equal(deck.cards.filter(card => card.borrowed).length, 1);
  assert.ok(deck.cards.every(card => card.borrowed || owned.some(mine => mine.id === card.id)));
  assert.ok(!deck.cards.some(card => card.id === 9908 || card.id === 9907 || card.id === 9910));
  assert.notEqual(deck.score, manual.score);
  const block = chooseDeck(trainee, [...owned, { id: 9907, level: 50, limitBreak: 4 }], null, book, target, 'auto', 0);
  assert.equal(block.cards.length, 5);
  assert.ok(!block.cards.some(card => card.id === 9907));
});

test('Independent Training prioritizes stat sticks and searches one Global rental at its legal cap', () => {
  const data = structuredClone(demoCatalog);
  const levels = (type, effect) => [type, ...Array(11).fill(effect)];
  const urara = { id: 30019, name: "[Urara's Day Off!] Haru Urara", charaId: 9007, rarity: 3, type: 'Guts',
    effects: [levels(8, 15), levels(12, 35), levels(15, 5), levels(30, 1)],
    unique: { level: 40, effects: [{ type: 1, value: 10 }, { type: 15, value: 5 }] } };
  const rental = { id: 9991, name: 'Rental', charaId: 9911, rarity: 2, type: 'Speed',
    effects: [levels(9, 60), levels(10, 60), levels(11, 60)] };
  data.supports.push(urara, rental, { ...rental, id: 9992, charaId: 9912, release: '2099-01-01', effects: [levels(9, 300)] });
  const catalog = catalogFor(data);
  const owned = [...account.supports, { id: urara.id, level: 50, limitBreak: 4 }];
  const auto = chooseDeck(trainee, owned, 'auto', catalog, target, 'auto', 3);
  const manual = chooseDeck(trainee, owned, 'auto', catalog, target, 'manual', 3);
  const statStick = auto.cards.find(card => card.id === urara.id);
  assert.equal(statStick.initialStats, 35);
  assert.equal(statStick.raceBonus, 10);
  assert.equal(statStick.skillPointBonus, 1);
  assert.deepEqual(auto.cards.filter(card => card.borrowed).map(({ id, level, rentalAssumed }) => [id, level, rentalAssumed]), [[9991, 45, true]]);
  assert.notDeepEqual(auto.cards.map(card => card.id), manual.cards.map(card => card.id));
  const ownTrainee = chooseDeck(catalog.characters[900701], owned, 'auto', catalog, target, 'auto', 3);
  assert.ok(!ownTrainee.cards.some(card => card.id === urara.id));
});

test('Steam card tables use linked effect IDs and decode stat hint rewards, unique unlock and interpolation', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE support_card_data(id,effect_table_id,unique_effect_id);
      CREATE TABLE support_card_effect_table(id,type,init,limit_lv5,limit_lv10,limit_lv15,limit_lv20,
        limit_lv25,limit_lv30,limit_lv35,limit_lv40,limit_lv45,limit_lv50);
      CREATE TABLE support_card_unique_effect(id,lv,type_0,value_0,type_1,value_1,idle_mode_sub_rate);
      CREATE TABLE support_card_group(support_card_id,chara_id);
      CREATE TABLE single_mode_hint_gain(id,support_card_id,hint_group,hint_gain_type,hint_value_1,hint_value_2,group_id,condition_set_id);
      CREATE TABLE single_mode_training_effect(scenario_id,command_id,target_type,effect_value,result_state,sub_id);
      INSERT INTO support_card_data VALUES(9901,71,81), (9999,71,81);
      INSERT INTO support_card_effect_table VALUES (71,8,0,-1,-1,-1,-1,-1,12,-1,-1,-1,20);
      INSERT INTO support_card_unique_effect VALUES(81,40,15,5,0,0,30);
      INSERT INTO support_card_group VALUES(9901,9001);
      INSERT INTO single_mode_hint_gain VALUES (1,9901,1,1,1,3,0,0), (2,9901,2,0,210,1,0,0), (3,9901,3,0,211,1,0,7);
      INSERT INTO single_mode_training_effect VALUES(5,101,1,10,2,1),(5,101,1,99,1,1);
    `);
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name));
    const catalog = catalogFor(withMasterTraining(db, tables, demoCatalog));
    const card = catalog.supports[9901];
    assert.equal(catalog.training.source, 'Steam Global master.mdb');
    assert.equal(catalog.training.facility[5].Speed.Speed, 10);
    assert.equal(catalog.supports[9999], undefined);
    assert.deepEqual(card.hints, [210]);
    assert.deepEqual(supportFacts(card, 35).hintStats, [{ name: 'Speed', value: 3 }]);
    assert.equal(supportFacts(card, 35).effects[0].value, 14);
    assert.equal(supportFacts(card, 39).unique.active, false);
    assert.equal(supportFacts(card, 40).effects.find(row => row.id === 15).value, 5);
    const deck = chooseDeck(trainee, account.supports, 'auto', catalog, target, 'auto', 3);
    assert.ok(!deck.cards.some(entry => entry.id === card.id));
  } finally { db.close(); }
});

test('Manual support outcome uses friendship, growth and bond-conditional effects in the specified turn', () => {
  const card = { type: 'Speed', effects: [[1, 25], [5, 1], [8, 10]], unique: {
    level: 30, effects: [{ type: 101, value: 100, value_1: 8, value_2: 10 }] } };
  const trainee = { growth: { Speed: 20 } };
  const base = { Speed: 10, Power: 3, SP: 5, Energy: -19 };
  const result = bond => manualTraining(trainee, base, [card], { facility: 'Speed', participants: [{ card, level: 50, bond }] }).gains;
  assert.deepEqual(result(0), { Speed: 13, Power: 4, SP: 5 });
  assert.deepEqual(result(100), { Speed: 18, Power: 6, SP: 7 });
  assert.equal(startingUniqueStats([{ value: 10, value_1: 2 }], ['Speed', 'Speed', 'Wit', 'Group']), 40);
});

test('scenario schedule avoids mandatory conflicts and duplicate G1; Dirt opens additional targets', () => {
  const dirtTrainee = book.characters[900301];
  const routes = inheritance(dirtTrainee, [account.runs[5]]);
  const auto = makeAgenda(dirtTrainee, routes, book, target, 'auto', [903, 904, 907]);
  assert.equal(new Set(auto.races.map(race => race.turn)).size, auto.races.length);
  assert.equal(new Set(auto.optional.map(({ race }) => race.id)).size, auto.optional.length);
  assert.equal(auto.races.find(row => row.turn === 40)?.mandatory, true);
  const poorDirt = { ...dirtTrainee, aptitudes: { ...dirtTrainee.aptitudes, Dirt: 'C' } };
  const lifted = makeAgenda(poorDirt, inheritance(poorDirt, [account.runs[5]]), book, target, 'auto', [903, 904, 907]);
  assert.ok(lifted.opened.some(row => row.race.surface === 'Dirt'));
  assert.equal(makeAgenda(poorDirt, inheritance(poorDirt, []), book, target, 'auto').optional.filter(row => row.race.surface === 'Dirt').length, 0);
});

test('demo recommends using existing donors before the Sprint trainee and treats future sparks as goals', () => {
  const plan = recommend(account, { ...target, borrowId: 'none' }, book);
  const sprint = plan.coverage.find(row => row.distance === 'Sprint' && row.surface === 'Turf');
  assert.equal(sprint.deployable, 0);
  assert.notEqual(plan.status, 'final');
  assert.equal(plan.steps[0].parents.length, 2);
  assert.equal(plan.steps.at(-1).role, 'final');
  assert.equal(plan.steps.at(-1).projected, true);
  assert.ok(plan.steps[0].fallsAway.length);
  assert.ok(plan.steps[0].modes.auto.deck.cards.every(card => !card.borrowed));
  const donor = roleScores(account.runs[5], target, book);
  assert.ok(donor.donor > donor.parent);
});

test('a former or projected Dirt donor can feed the next generation without occupying final Inspiration', () => {
  const data = structuredClone(demoCatalog);
  data.characters.find(row => row.id === 900101).aptitudes.Dirt = 'A';
  const oguri = data.characters.find(row => row.id === 900401);
  Object.assign(oguri.aptitudes, { Dirt: 'C', Sprint: 'A' });
  data.characters.find(row => row.id === 900701).aptitudes.Sprint = 'G';
  const rules = catalogFor(data);
  const imported = decodeAccount(demoAccount(), rules);
  const wash = node => node ? { ...node, sparks: node.sparks.filter(factor => !['Dirt', 'Sprint'].includes(factor.target)),
    raceEvidence: { wins: [], status: 'known' } } : null;
  const constrained = {
    ...imported,
    characters: imported.characters.filter(row => [900101, 900401, 900701].includes(row.id)),
    runs: imported.runs.filter(run => ![9001, 9007].includes(run.charaId)).map(run => ({ ...wash(run), branch: run.branch.map(wash) })),
  };
  const plan = recommend(constrained, { traineeId: 900101, surface: 'Dirt', distance: 'Sprint' }, rules);
  assert.equal(plan.status, 'grandparent');
  assert.equal(plan.steps[0].keep.pink, 'Dirt');
  assert.equal(plan.steps[1].inherited.aptitudes.Dirt, 'B');
  assert.equal(plan.steps[0].unlocked.length, 3);
  assert.equal(plan.alternative.careers, 2);
  assert.equal(plan.projectedPair.slots.length, 6);
  const expired = plan.steps[0].parents.find(run => !plan.projectedPair.slots.some(slot => slot?.key === run.key));
  assert.ok(expired);
  assert.ok(plan.steps[0].fallsAway.some(run => run.name === expired.name));
});

test('a selected target can compare a GGP route that actually opens the GP roll with shorter routes', () => {
  const data = structuredClone(demoCatalog);
  for (const variant of data.characters) Object.assign(variant.aptitudes, { Sprint: 'A', Mile: 'A', Dirt: 'G' });
  for (const [id, grade] of [[900201, 'C'], [900301, 'B'], [900401, 'A'], [900701, 'A']]) {
    data.characters.find(row => row.id === id).aptitudes.Dirt = grade;
  }
  const catalog = catalogFor(data);
  const imported = decodeAccount(demoAccount(), catalog);
  const runs = [900201, 900501, 900401].map(id => ({ ...imported.runs.find(run => run.cardId === id),
    branch: [null, null], sparks: id === 900201 ? [{ ...catalog.factors[31], stars: 3 }] : [],
    raceEvidence: { status: 'known', wins: [903, 904, 907] } }));
  const owned = imported.characters.filter(row => ![900102, 900601].includes(row.id));
  const plan = recommend({ ...imported, characters: owned, runs },
    { traineeId: 900101, purpose: 'target', distance: 'Sprint', parentingFocus: 'affinity', borrowId: 'none' }, catalog);
  assert.ok(plan.routes.some(row => row.id === 'branch' && row.careers === 2));
  const foundation = plan.routes.find(row => row.id === 'foundation');
  assert.ok(foundation.gain > 0);
  assert.deepEqual(foundation.steps.map(step => step.role), ['great-grandparent', 'grandparent', 'rebuild-parent', 'final']);
  assert.deepEqual(foundation.steps[0].unlocksAptitude, { name: 'Dirt', old: 'B', next: 'A' });
  const projectedGGP = foundation.steps[1].parents.find(run => run.projected);
  assert.ok(projectedGGP);
  assert.ok(!foundation.projectedPair.slots.some(run => run?.key === projectedGGP.key));
  assert.equal(applyDecision(plan, null, 'foundation').steps[0].keep.pink, 'Dirt');
});

test('a selected target with a ready pair still loads when there is no rebuild route', () => {
  const isolated = { ...account, characters: account.characters.filter(card => card.id === 900101) };
  const plan = recommend(isolated, { purpose: 'target', traineeId: 900101, distance: 'Mile', borrowId: 'none' }, book);
  assert.equal(plan.status, 'final');
  assert.equal(plan.routes.length, 0);
  assert.equal(applyDecision(plan, null).steps[0].trainee.id, 900101);
});

test('Parent Farming builds the selected trainee directly with a keep condition and no final target', () => {
  const plan = recommend(account, { purpose: 'parent', traineeId: 900301, sparkTarget: 'Dirt', minimumStars: 2 }, book);
  assert.equal(plan.status, 'parent-farming');
  assert.equal(plan.steps.length, 1);
  assert.equal(plan.steps[0].trainee.name, 'Taiki Shuttle');
  assert.equal(plan.steps[0].keep.pink, 'Dirt');
  assert.equal(plan.steps[0].keep.stars, 2);
  assert.ok(plan.sparkEligibleAtStart);
});

test('Parent Farming can select an owned trainee and name distinct final beneficiaries', () => {
  const plan = recommend(account, { purpose: 'parent', distance: 'Sprint' }, book);
  assert.equal(plan.status, 'parent-farming');
  assert.equal(plan.farm.automatic, true);
  assert.equal(plan.steps.length, 1);
  assert.ok(plan.sparkEligibleAtStart);
  assert.ok(plan.farm.beneficiaries.some(row => row.trainee.id === 900101));
  assert.ok(plan.farm.beneficiaries.every(row => row.trainee.charaId !== plan.trainee.charaId));
});

test('Parenting scenario compares SS and shared G1 and respects a manually selected scenario', () => {
  const data = structuredClone(demoCatalog);
  data.scenarios = [data.scenario, { id: 5, name: 'Grandmasters: Legacies Immortal' }, { id: 4, name: 'Trackblazer' }];
  data.scenarioObjectives = { 5: { [900301]: { debutTurn: 12, mandatory: { 70: 906 } } } };
  const catalog = catalogFor(data);
  const racer = catalog.characters[900301];
  const tree = inheritance(racer, []);
  const setup = priority => selectAgenda(racer, tree, account, { ...target, ...priority }, catalog, 'auto', 'parent', [905], [905]);
  const ss = setup({ parentingFocus: 'ss' });
  assert.equal(ss.scenario.scenario.id, 5);
  assert.equal(ss.agenda.prioritizeSS, true);
  assert.equal(ss.scenario.comparisons.find(row => row.id === 4).supported, false);
  const overlap = setup({ parentingFocus: 'affinity' });
  assert.equal(overlap.scenario.scenario.id, 1);
  assert.equal(overlap.agenda.races.find(row => row.race?.id === 905).expectedWin, 100);
  assert.equal(setup({ parentingFocus: 'affinity', scenarioId: 5 }).scenario.scenario.id, 5);
});

test('scenario choice weighs observed SS+ and uses verified goals only', () => {
  const data = structuredClone(demoCatalog);
  data.scenarios = [data.scenario, { id: 5, name: 'Grandmasters: Legacies Immortal' }, { id: 4, name: 'Trackblazer' }];
  data.scenarioObjectives = { 5: data.objectives };
  data.parenting = { ssMin: 17500 };
  const book = catalogFor(data);
  const observed = { ...account, runs: [
    ...Array.from({ length: 10 }, (_, i) => ({ ...account.runs[0], scenarioId: 1, rating: 10000 + i })),
    ...Array.from({ length: 10 }, (_, i) => ({ ...account.runs[0], scenarioId: 5, rating: 18000 + i })),
    ...Array.from({ length: 10 }, (_, i) => ({ ...account.runs[0], scenarioId: 4, rating: 28000 + i })),
  ] };
  const choice = chooseScenario(observed, book.characters[900301], {}, book);
  assert.equal(choice.scenario.id, 5);
  assert.equal(choice.rows.find(row => row.id === 5).account.reached, 10);
  assert.equal(choice.minSS, 17500);
  assert.equal(choice.modeKnown, false);
  assert.equal(chooseScenario(observed, book.characters[900301], { scenarioId: 1 }, book).scenario.id, 1);
});

test('account-wide recommendation uses a confirmed competition or proposes a Team Trials priority', () => {
  const fixture = structuredClone(demoCatalog);
  fixture.events[0].start = '2026-12-11';
  fixture.events[0].end = null;
  const rules = catalogFor(fixture);
  const selected = accountOpportunity(account, Object.values(rules.characters), rules, 'Front Runner', '2026-12-05');
  assert.equal(selected.choice.eventId, 1);
  assert.equal(selected.choice.distance, 'Sprint');
  assert.equal(selected.team.length, 5);
  const later = accountOpportunity(account, Object.values(rules.characters), rules, 'Front Runner', '2026-12-26');
  assert.equal(later.choice.focus, 'Team Trials');
  assert.ok(later.choice.traineeId);
  const picks = later.team.flatMap(row => row.lineup.map(run => run.charaId));
  assert.equal(new Set(picks).size, picks.length);
});

test('JP projections stay out of automatic decisions and the confirmed Pisces course is Nakayama 2000m', () => {
  const row = { id: 24, name_en: 'Aries Cup', display_start: 1799286735 };
  const forecast = futureContent({
    'events/champions-meeting': [{ id: 24, name_en: 'Aries Cup', start: 1680000000,
      race: { course_set: 10811, ground: 1, distance: 3200 } }],
    'en/foresight/timeline': { future_cm: [row] },
  }, '2026-12-05');
  assert.equal(forecast.cm[0].status, 'projection');
  assert.equal(forecast.cm[0].race.distance, 'Long');
  assert.equal(announcedGlobalEvents()[0].courseId, 10504);
  assert.equal(announcedGlobalEvents()[0].startAt, '2026-12-18T22:00:00Z');
});

test('read-only master data maps nominal race identity and excludes a graded scenario final', async () => {
  const path = join(await directory(), 'master.mdb');
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE race (id INTEGER, [group] INTEGER, grade INTEGER, course_set INTEGER, start_date INTEGER);
    INSERT INTO race VALUES (901,1,100,1,0),(902,7,100,1,0),(991,7,100,1,0);
    CREATE TABLE race_instance (id INTEGER,race_id INTEGER);
    INSERT INTO race_instance VALUES(91,901),(92,902),(99,991);
    CREATE TABLE race_course_set (id INTEGER,distance INTEGER,ground INTEGER);
    INSERT INTO race_course_set VALUES(1,1200,1);
    CREATE TABLE text_data (category INTEGER,[index] INTEGER,text TEXT);
    INSERT INTO text_data VALUES(28,91,'Sprinters Stakes'),(28,92,'Takamatsunomiya Kinen'),(28,99,'URA Finale Finals');
    CREATE TABLE single_mode_program (id INTEGER,race_instance_id INTEGER,need_fan_count INTEGER);
    INSERT INTO single_mode_program VALUES(201,91,1000),(991,99,0);
    CREATE TABLE single_mode_wins_saddle (id INTEGER, condition INTEGER,win_saddle_type INTEGER,
      race_instance_id_1 INTEGER,race_instance_id_2 INTEGER,race_instance_id_3 INTEGER,race_instance_id_4 INTEGER,
      race_instance_id_5 INTEGER,race_instance_id_6 INTEGER,race_instance_id_7 INTEGER,race_instance_id_8 INTEGER);
    INSERT INTO single_mode_wins_saddle VALUES(1,0,1,91,0,0,0,0,0,0,0),(2,0,0,91,92,0,0,0,0,0,0);
    CREATE TABLE succession_relation (relation_type INTEGER,relation_point INTEGER);
    CREATE TABLE succession_relation_member (chara_id INTEGER,relation_type INTEGER);
    CREATE TABLE succession_factor (factor_id INTEGER,factor_group_id INTEGER,rarity INTEGER,grade INTEGER);
    INSERT INTO succession_factor VALUES(103,1,3,1);
  `);
  db.close();
  const rules = catalogFor(attachMaster(demoCatalog, path, 'test'));
  assert.equal(rules.races[991].grade, 'Other');
  assert.equal(rules.programs[201].fansRequired, 1000);
  assert.equal(rules.saddles[2].scope, 'aggregate');
  assert.equal(rules.encodedFactors[103].stars, 3);
  assert.equal(rules.gameVersion, 'test');
});

test('folder ingestion persists rows and rejects a different account without leaking provenance fields', async () => {
  const base = await directory();
  const source = join(base, 'exports');
  await mkdir(source);
  const store = await localStore(base);
  await writeFile(join(source, TRAINED), JSON.stringify(demoVeterans.map(row => ({ ...row, viewer_id: 4444441234, memo: 'private' }))));
  await writeFile(join(source, SUPPORT), JSON.stringify(demoSupports.map(row => ({ ...row, viewer_id: 4444448888 }))));
  await store.setFolder(source, false);
  const original = store.read();
  assert.equal(original.runs.length, 7);
  assert.equal(original.supports, null);
  assert.equal(original.issues[SUPPORT], 'different-account');
  const text = await readFile(join(base, 'account.json'), 'utf8');
  assert.doesNotMatch(text, /4444441234|4444448888|private|viewer_id/);
  await writeFile(join(source, TRAINED), '[');
  await store.refresh();
  assert.equal(store.read().runs.length, 7);
  assert.equal(store.read().issues[TRAINED], 'invalid-json');
});

test('the local app serves UI, import, roster, planner, comparison and explanations through the normal HTTP entry points', async t => {
  const base = await directory();
  const app = await createApp({ directory: base, port: 0, initialFolder: '' });
  t.after(() => new Promise(resolve => app.server.close(resolve)));
  const page = await fetch(app.url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Uma Companion/);
  const initial = await fetch(app.url + '/api/state?demo=1').then(res => res.json());
  assert.equal(initial.runs.length, 7);
  const post = (name, body) => fetch(app.url + '/api/' + name, {
    method: 'POST', headers: { Origin: app.url, 'Content-Type': 'application/json', 'X-Uma-Token': initial.token },
    body: JSON.stringify(body),
  });
  const p = await post('plan', { demo: true, target }).then(res => res.json());
  assert.equal(p.status, 'parent');
  const compared = await post('pairs', { demo: true, target,
    a: [initial.runs[0].key, initial.runs[2].key], b: [initial.runs[1].key, initial.runs[2].key] }).then(res => res.json());
  assert.ok(compared.a.relation.g1Points > compared.b.relation.g1Points);
  const evaluation = await post('veteran', { demo: true, target, key: initial.runs[0].key }).then(res => res.json());
  assert.equal(evaluation.stats[0].observed, 1160);
  const explanations = await post('explain', { demo: true, target, question: 'Dlaczego G1?', language: 'pl' }).then(res => res.json());
  assert.equal(explanations.mode, 'engine');
  assert.ok(explanations.sources.length >= 1);
  const invalid = await post('import', { files: { [TRAINED]: demoVeterans } });
  assert.equal(invalid.status, 200);
  const actual = await fetch(app.url + '/api/state').then(res => res.json());
  assert.equal(actual.runs.length, 7);
  assert.equal(actual.cards, null);
  const denial = await fetch(app.url + '/api/refresh', { method: 'POST' });
  assert.equal(denial.status, 403);
});

test('GlobalSim A/B adapter sends identical seeds and compares paired results', async () => {
  const runner = { speed: 1100, stamina: 600, power: 800, guts: 550, wisdom: 800,
    strategy: 'Nige', distanceAptitude: 'A', surfaceAptitude: 'A', strategyAptitude: 'A' };
  const race = { courseId: 1, groundCondition: 'Good', weather: 'Sunny', season: 'Spring', horses: [runner, runner] };
  const output = await simulate(resolve('test-worker.exe'), {
    race, runner: 0, skillA: 210, skillB: 211, seed: 10, count: 10,
  }, book, async (file, jobs) => {
    assert.deepEqual(jobs[0].seeds, jobs[1].seeds);
    assert.equal(jobs[0].horses[0].skills[0].skillId, '210');
    assert.equal(jobs[1].horses[0].skills[0].skillId, '211');
    return jobs.flatMap((job, i) => job.seeds.map(() => ({
      results: [{ finishOrder: i, finishTimeRaw: 64 + i }],
      skillEvents: [{ horseIndex: 0, skillId: job.horses[0].skills[0].skillId, t: 12 }],
    })));
  });
  assert.equal(output.paired, 10);
  assert.equal(output.betterA, 10);
  assert.equal(output.A.wins, 10);
  assert.deepEqual(output.B.results[0].activationTimes, [12]);
  assert.equal(output.meanDelta, -1);
});

test('missing local LLM falls back to computed findings', async () => {
  const result = await explain(recommend(account, target, book), 'Can I improve affinity?', 'en', true, 'http://127.0.0.1:1');
  assert.equal(result.mode, 'engine');
  assert.equal(result.modelError, true);
  assert.ok(result.facts.steps?.length);
});

test('model can select an answer topic while verified labels and SS counts stay under engine control', async t => {
  const fixture = structuredClone(demoCatalog);
  fixture.parenting = { ssMin: 17500 };
  const rules = catalogFor(fixture);
  const observed = { ...account, runs: account.runs.map(run => ({ ...run, scenarioId: 1 })) };
  const plan = recommend(observed, target, rules);
  const server = createServer(async (req, res) => {
    let wire = '';
    for await (const chunk of req) wire += chunk;
    const body = JSON.parse(wire);
    if (body.response_format?.type !== 'json_schema' || wire.includes('15410')) {
      res.writeHead(400).end();
      return;
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: '{"topic":"plan","answer":"SS = 99999"}' } }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const result = await explain(plan, 'Czy URA Finale pomaga w osiągnięciu SS?', 'pl', true,
    'http://127.0.0.1:' + server.address().port, observed, rules);
  assert.equal(result.mode, 'model');
  assert.equal(result.topic, 'scenario');
  assert.match(result.answer, /Próg SS to 17\s500/);
  assert.doesNotMatch(result.answer, /99999/);
});
