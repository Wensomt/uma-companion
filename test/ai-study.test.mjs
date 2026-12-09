import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { aiStudy } from '../src/ai-study.mjs';
import { roadmapOptions, observedDeck } from '../src/account-roadmap.mjs';

test('AI study validates local choices and persists evidence and owner controls across restart', async t => {
  const tmp = resolve('.uma-local', 'tests');
  await mkdir(tmp, { recursive: true });
  const directory = await mkdtemp(join(tmp, 'ai-study-'));
  let decisions = 0;
  const model = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const schema = body.response_format.schema;
    const output = Object.fromEntries(Object.entries(schema.properties).map(([field, rule]) => [field, rule.enum[0]]));
    if (schema.properties.option.enum.includes('T2')) { output.option = 'T2'; decisions++; }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }));
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  t.after(() => model.close());
  const course = { id: 1, name: 'Measured Track', surface: 'Turf', distance: 'Medium', meters: 2000 };
  const rules = { version: 'test-1', gameVersion: '1', asOf: '2026-12-05', events: {}, characters: {}, supports: {}, courses: { 1: course },
    skills: { 97: { name: 'Fixture Skill' }, 98: { name: 'Other Fixture Skill' } } };
  const research = {
    universe: () => ({ courses: [course], skills: [97, 98], engines: 'fixture' }),
    info: () => ({ cases: 8, seeds: 16 }),
    single: async (_rules, args) => ({ samples: 16, singles: args.ids.map(id =>
      ({ id, name: rules.skills[id].name, activation: [13], gain: 0.1 })) }),
  };
  let indexed = 0;
  const config = {
    model: { available: true, connect: async () => 'http://127.0.0.1:' + model.address().port },
    research, engine: { version: 'fixture', skillData: { 97: {}, 98: {} } }, catalog: () => rules,
    account: () => ({ runs: [] }), installation: () => null, onEvidence: () => { indexed++; },
    plan: () => ({ careers: 1, target: { focus: 'Team Trials', courseId: 1, style: 'Front Runner', surface: 'Turf', distance: 'Medium' },
      steps: [{ role: 'final', trainee: { name: 'Fixture Uma' }, parents: [], modes: { auto: { deck: { cards: [] } } } }] }),
  };
  const study = aiStudy(directory, config);
  study.control({ note: 'Front Runner' });
  await study.tick();
  assert.equal(decisions, 1);
  assert.equal(indexed, 1);
  assert.equal(study.status().studies, 1);
  assert.equal(study.status().activity.find(row => row.kind === 'decision').item.option, 'T2');
  assert.equal(study.findings('Fixture Skill', config.plan().target)[0].conclusion.type, 'test-on-veteran');
  study.control({ paused: true });
  study.close();
  const reopened = aiStudy(directory, config);
  t.after(() => reopened.close());
  await reopened.tick();
  assert.equal(reopened.status().status, 'paused');
  assert.equal(reopened.status().studies, 1);
  assert.equal(reopened.status().notes[0].text, 'Front Runner');
  assert.equal(reopened.advice().selected.trainee, 'Fixture Uma');
});

test('existing synergy records and activity migrate activations by skill identity', async () => {
  const tmp = resolve('.uma-local', 'tests');
  await mkdir(tmp, { recursive: true });
  const directory = await mkdtemp(join(tmp, 'ai-migration-'));
  const file = join(directory, 'ai-study.sqlite');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE study_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE study_log (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL);
    CREATE TABLE studies (key TEXT PRIMARY KEY, at TEXT NOT NULL, build TEXT NOT NULL, data TEXT NOT NULL);`);
  const entry = { build: '1', engine: 'test', kind: 'pair', ids: [900021, 200062], courseId: 1, course: 'Nakayama',
    style: 'End Closer', field: 'reference-wet', skills: ['Other Skill', 'Kyoto Racecourse ○'],
    short: { skills: ['Other Skill', 'Kyoto Racecourse ○'], activated: [0, 1] },
    result: { samples: 16, skills: ['Kyoto Racecourse ○', 'Other Skill'], a: { gain: 0 }, b: { gain: 0.1 },
      both: { gain: 0.1, activation: [0, 1] } } };
  db.prepare('INSERT INTO studies VALUES(?,?,?,?)').run('example', '2026-12-05', '1', JSON.stringify(entry));
  db.prepare('INSERT INTO study_log(at,kind,item) VALUES(?,?,?)').run('2026-12-05', 'finding', JSON.stringify(entry));
  db.close();
  const study = aiStudy(directory, { model: { available: false }, research: { info: () => ({}) }, engine: { skillData: {} },
    account: () => ({ runs: [] }), installation: () => null, catalog: () => ({ gameVersion: '1' }) });
  const expected = [{ id: 200062, name: 'Kyoto Racecourse ○', activated: 0, gain: 0 },
    { id: 900021, name: 'Other Skill', activated: 1, gain: 0.1 }];
  assert.deepEqual(study.status().activity[0].item.short.outcomes, expected);
  assert.deepEqual(study.findings('Kyoto Racecourse ○', {})[0].outcomes, expected);
  study.close();
  const saved = new DatabaseSync(file, { readOnly: true });
  assert.deepEqual(JSON.parse(saved.prepare('SELECT data FROM studies').get().data).short.outcomes, expected);
  assert.equal(saved.prepare("SELECT value FROM study_state WHERE key='skillOutcomeSchema'").get().value, '1');
  saved.close();
});

test('Qwen reviews and persists a legal account project even with no race simulator', async t => {
  const tmp = resolve('.uma-local', 'tests');
  await mkdir(tmp, { recursive: true });
  const directory = await mkdtemp(join(tmp, 'roadmap-'));
  const model = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const schema = JSON.parse(raw).response_format.schema;
    const response = Object.fromEntries(Object.entries(schema.properties).map(([field, rule]) => [field, rule.enum[0]]));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(response) } }] }));
  });
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve));
  t.after(() => model.close());
  const course = { id: 1, name: 'Test Track', surface: 'Turf', distance: 'Medium', meters: 2000 };
  const rules = { version: 'test-roadmap', gameVersion: '1', asOf: '2026-12-05', characters: {}, skills: {}, supports: {}, courses: { 1: course },
    events: { 90: { id: 90, name: 'Confirmed cup', start: '2026-12-18', courseId: 1 } }, future: {
      cm: [{ id: 91, name: 'Tentative cup', estimatedStart: '2027-01-05', race: course }],
    } };
  const account = { runs: [], imports: {}, characters: [], supports: [] };
  const current = { target: { focus: 'Team Trials', courseId: 1, style: 'Front Runner', surface: 'Turf', distance: 'Medium', purpose: 'account' },
    steps: [{ role: 'final', trainee: { name: 'Fixture Uma' }, parents: [], modes: { auto: { deck: { cards: [] } } } }],
    status: 'final', careers: 1 };
  const options = roadmapOptions(current, account, rules);
  assert.deepEqual(options.options.map(row => row.id), ['cm-90']);
  assert.equal(options.watch[0].name, 'Tentative cup');
  const config = {
    model: { available: true, connect: async () => 'http://127.0.0.1:' + model.address().port },
    catalog: () => rules, account: () => account, installation: () => null, plan: () => current,
    accountPlan: { account: () => account, project: async goal => {
      assert.equal(goal.input.eventId, 90);
      return { status: 'final', first: 'Fixture Uma', careers: 1, steps: [] };
    } },
  };
  const study = aiStudy(directory, config);
  await study.tick();
  assert.equal(study.status().roadmap.entries[0].result.first, 'Fixture Uma');
  assert.equal(study.status().roadmap.pending, 0);
  assert.ok(study.status().activity.some(row => row.kind === 'roadmap'));
  study.close();
  const reopened = aiStudy(directory, config);
  assert.equal(reopened.roadmap().entries[0].goal.name, 'Confirmed cup');
  reopened.close();
  const ids = [1, 2, 3, 4, 5, 6];
  const result = observedDeck({ runs: [{ selection: 'owned', scenarioId: 5, rating: 20000, historicalSupports: ids },
    { selection: 'unverified', scenarioId: 5, rating: 99000, historicalSupports: ids }] }, 5, ids);
  assert.deepEqual(result, { comparable: 1, matching: 1, modeKnown: false, levelsKnown: false, median: 20000 });
});
