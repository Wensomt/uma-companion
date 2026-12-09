import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { basename, isAbsolute } from 'node:path';
import { distanceClass } from './catalog.mjs';
import { scenarioNames } from './scenario.mjs';
import { withMasterContent } from './master-content.mjs';
import { withMasterTraining } from './master-supports.mjs';

const grades = { 100: 'G1', 200: 'G2', 300: 'G3' };
const normalizedName = name => name.toLowerCase().replace(/\s+/g, ' ').trim();

function parentingRules(db, tables) {
  const initial = tables.has('succession_initial_factor') ? db.prepare(`
    SELECT factor_type AS type, value_1 AS lower, value_2 AS upper, add_point AS points
    FROM succession_initial_factor ORDER BY factor_type, value_1, value_2
  `).all() : [];
  const blue = [0, 1].map(side => [0, ...[1, 2, 3].map(stars =>
    initial.find(row => row.type === 1 && row.lower === stars && row.upper === side)?.points)]);
  const pink = initial.filter(row => row.type === 2);
  const tiers = tables.has('succession_relation_rank') ? db.prepare(`
    SELECT relation_rank AS rank, rank_value_min AS lower, rank_value_max AS upper
    FROM succession_relation_rank ORDER BY rank_value_min
  `).all() : [];
  const ssMin = tables.has('single_mode_rank') ?
    db.prepare('SELECT min_value AS minimum FROM single_mode_rank WHERE id = 17').get()?.minimum ?? null : null;
  return { blue: blue.flat().every(Number.isInteger) ? blue : null, pink, tiers, ssMin };
}

function careerRoutes(db, tables, catalog, programs) {
  const required = ['single_mode_scenario', 'single_mode_route', 'single_mode_route_race', 'single_mode_scenario_group'];
  if (!required.every(table => tables.has(table))) return { scenarios: catalog.scenarios, scenarioObjectives: catalog.scenarioObjectives };
  const releases = db.prepare(`
    SELECT id, start_date AS starts, chara_program_change_flag AS customProgram
    FROM single_mode_scenario WHERE start_date > 0 ORDER BY id
  `).all();
  const catalogNames = new Map((catalog.scenarios ?? []).map(row => [row.id, row.name]));
  const scenarios = releases.flatMap(row => {
    const name = scenarioNames[row.id] ?? catalogNames.get(row.id);
    const release = new Date(row.starts * 1000).toISOString().slice(0, 10);
    return name && release <= catalog.asOf ? [{ id: row.id, name, release, sharedCharacterGoals: row.customProgram === 0 }] : [];
  });
  const routes = db.prepare(`
    SELECT scenario_id AS scenario, chara_id AS chara, race_set_id AS raceSet, condition_set_id AS condition
    FROM single_mode_route WHERE chara_id > 0 ORDER BY priority DESC, id
  `).all();
  const goals = db.prepare(`
    SELECT r.race_set_id AS raceSet, g.scenario_id AS scenario, r.turn, r.condition_type AS condition, r.condition_id AS program
    FROM single_mode_route_race r
    JOIN single_mode_scenario_group g ON g.group_id = r.scenario_group_id
    WHERE r.turn > 0 ORDER BY r.race_set_id, r.turn, r.sort_id
  `).all();
  const bySet = new Map();
  for (const goal of goals) {
    const key = goal.raceSet + ':' + goal.scenario;
    if (!bySet.has(key)) bySet.set(key, []);
    bySet.get(key).push(goal);
  }
  const scenarioObjectives = {};
  const variants = catalog.characters ?? [];
  for (const scenario of scenarios.filter(row => row.sharedCharacterGoals)) {
    const entries = {};
    for (const variant of variants) {
      const characterRoutes = routes.filter(row => row.chara === variant.charaId &&
        (row.scenario === scenario.id || row.scenario === 0));
      const route = characterRoutes.find(row => row.scenario === scenario.id && row.condition === 0) ??
        characterRoutes.find(row => row.scenario === 0 && row.condition === 0);
      if (!route || characterRoutes.some(row => row.condition !== 0)) continue;
      const rows = bySet.get(route.raceSet + ':' + scenario.id) ?? [];
      const mandatory = {};
      const mandatoryPrograms = {};
      let debutTurn;
      for (const row of rows) {
        const race = row.condition === 1 ? programs.get(row.program) : null;
        if (race) mandatoryPrograms[row.turn] = { required: race.fansRequired, win: race.fansWin };
        if (!debutTurn && row.turn <= 18 && race) {
          debutTurn = row.turn;
          mandatory[row.turn] = 0;
          continue;
        }
        mandatory[row.turn] = Object.hasOwn(mandatory, row.turn) ? 0 : row.turn <= 72 ? race?.raceId ?? 0 : 0;
      }
      if (debutTurn && rows.length) entries[variant.id] = { debutTurn, mandatory, mandatoryPrograms, source: 'master.mdb' };
    }
    if (Object.keys(entries).length) scenarioObjectives[scenario.id] = entries;
  }
  return { scenarios, scenarioObjectives };
}

export function attachMaster(catalog, path, gameVersion = null, owned = {}) {
  if (!isAbsolute(path) || basename(path).toLowerCase() !== 'master.mdb' || /^(\\\\|\/\/)/.test(path)) {
    throw new Error('Choose a local Steam master.mdb path.');
  }
  const db = new DatabaseSync(path, { readOnly: true, enableDoubleQuotedStringLiterals: false });
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(row => row.name));
    catalog = withMasterTraining(db, tables, withMasterContent(db, tables, catalog, owned));
    const records = db.prepare(`
      SELECT i.id AS instance, r.id AS race, r.grade, r.[group] AS raceGroup, r.course_set AS course, r.start_date AS starts,
        c.distance AS meters, c.ground, n.text AS name
      FROM race_instance i
        JOIN race r ON r.id = i.race_id
        LEFT JOIN race_course_set c ON c.id = r.course_set
        LEFT JOIN text_data n ON n.category = 28 AND n.[index] = i.id
      ORDER BY i.id
    `).all();
    const programs = db.prepare(tables.has('single_mode_fan_count') ? `
      SELECT p.id, p.race_instance_id AS instance, p.need_fan_count AS fans, f.fan_count AS win
      FROM single_mode_program p LEFT JOIN single_mode_fan_count f ON p.fan_set_id=f.fan_set_id AND f.[order]=1` :
      'SELECT id, race_instance_id AS instance, need_fan_count AS fans FROM single_mode_program').all();
    const awards = db.prepare(`
      SELECT a.id, a.condition, a.win_saddle_type AS type, a.race_instance_id_1 AS first,
        a.race_instance_id_2, a.race_instance_id_3, a.race_instance_id_4, a.race_instance_id_5,
        a.race_instance_id_6, a.race_instance_id_7, a.race_instance_id_8, t.text AS name
      FROM single_mode_wins_saddle a
        LEFT JOIN text_data t ON t.category = 111 AND t.[index] = a.id
      ORDER BY a.id
    `).all();
    const races = new Map((catalog.races ?? []).map(row => [row.id, row]));
    const canonical = new Map();
    for (const race of races.values()) {
      if (race.grade === 'G1' && !canonical.has(normalizedName(race.name))) canonical.set(normalizedName(race.name), race.id);
    }
    const instanceToRace = new Map();
    for (const row of records) {
      const cached = races.get(row.race);
      const name = cached?.name ?? row.name;
      const key = name && row.grade === 100 ? normalizedName(name) : null;
      const alias = canonical.get(key);
      const rating = row.raceGroup === 1 || alias ? grades[row.grade] ?? 'Other' : 'Other';
      const raceId = alias ?? row.race;
      if (!races.has(raceId)) {
        races.set(raceId, {
          id: raceId, name: name ?? ('Race #' + raceId), grade: rating, courseId: row.course,
          meters: row.meters, distance: row.meters ? distanceClass(row.meters) : null,
          surface: ({ 1: 'Turf', 2: 'Dirt' })[row.ground] ?? null,
          release: row.starts > 0 ? new Date(row.starts * 1000).toISOString().slice(0, 10) : null,
        });
      }
      if (key && rating === 'G1') canonical.set(key, raceId);
      instanceToRace.set(row.instance, raceId);
    }
    const verifiedPrograms = new Map((catalog.programs ?? []).map(row => [row.id, row]));
    for (const program of programs) {
      const raceId = instanceToRace.get(program.instance);
      if (!raceId) continue;
      const reference = verifiedPrograms.get(program.id);
      verifiedPrograms.set(program.id, { ...reference, id: program.id, raceId, fansRequired: program.fans, fansWin: program.win ?? null,
        extraCareer: reference?.extraCareer ?? true, source: 'master.mdb' });
    }
    const saddles = awards.map(row => {
      const listed = [row.first, ...Array.from({ length: 7 }, (_, i) => row['race_instance_id_' + (i + 2)])].filter(Boolean);
      const known = new Set(listed.map(instance => instanceToRace.get(instance)));
      const raceId = row.condition === 0 && known.size === 1 ? [...known][0] ?? null : null;
      return { id: row.id, name: row.name ?? null, raceId, scope: raceId ? 'single' : 'aggregate' };
    });
    const points = Object.fromEntries(db.prepare('SELECT relation_type, relation_point FROM succession_relation').all()
      .map(row => [row.relation_type, row.relation_point]));
    const encodedFactors = Object.fromEntries(db.prepare(`
      SELECT factor_id AS encoded, factor_group_id AS id, rarity AS stars, grade
      FROM succession_factor WHERE rarity BETWEEN 1 AND 3
    `).all().map(row => [row.encoded, { id: row.id, stars: row.stars, grade: row.grade }]));
    const members = {};
    for (const row of db.prepare('SELECT chara_id, relation_type FROM succession_relation_member').all()) {
      (members[row.chara_id] ??= []).push(row.relation_type);
    }
    const parenting = parentingRules(db, tables);
    const career = careerRoutes(db, tables, catalog, verifiedPrograms);
    const labels = ['characters', 'supports', 'skills'].map(key =>
      (catalog[key] ?? []).map(row => [row.id, row.name, row.variant, row.iconId]));
    const training = [catalog.training, (catalog.supports ?? []).map(card => [card.id, card.effects, card.unique, card.members, card.hintRewards]),
      (catalog.characters ?? []).map(card => [card.id, card.growth])];
    const hash = createHash('sha256').update(JSON.stringify([programs, awards, points, members, parenting, career, labels, training])).digest('hex').slice(0, 10);
    return {
      ...catalog, master: { fingerprint: hash, programs: programs.length, saddles: awards.length },
      gameVersion: gameVersion || catalog.gameVersion,
      version: catalog.version.split('+master-')[0] + '+master-' + hash,
      races: [...races.values()], programs: [...verifiedPrograms.values()], saddles, encodedFactors, relations: { points, members },
      ...career, parenting,
    };
  } finally { db.close(); }
}
