import { DatabaseSync } from 'node:sqlite';

const tables = ['chara_data', 'card_data', 'support_card_data', 'skill_data', 'skill_set', 'available_skill_set',
  'support_card_effect_table', 'support_card_unique_effect', 'single_mode_hint_gain', 'single_mode_training_effect',
  'idle_single_mode_training_cut', 'race_course_set', 'single_mode_program', 'single_mode_scenario', 'succession_factor', 'succession_relation', 'text_data'];

export function auditGameKnowledge(install, catalog, engine, account) {
  const counts = Object.fromEntries(['characters', 'supports', 'skills', 'courses', 'factors', 'programs']
    .map(key => [key, Object.keys(catalog[key] ?? {}).length]));
  const engineSkills = Object.keys(engine?.skillData ?? {});
  const matched = engineSkills.filter(id => catalog.skills[id]).length;
  const collections = { veterans: account.runs.length, supports: account.supports?.length ?? null, trainees: account.characters?.length ?? null };
  const result = { build: install?.build ?? catalog.gameVersion, catalog: catalog.version, counts, matched, engineSkills: engineSkills.length,
    collections, source: null, master: {}, tableCount: null, supportEffects: catalog.training?.supportCount ?? 0 };
  if (!install?.master) return result;
  let db;
  try {
    db = new DatabaseSync(install.master, { readOnly: true });
    const present = new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(row => row.name));
    result.tableCount = present.size;
    result.source = 'Steam Global master.mdb';
    result.master = Object.fromEntries(tables.filter(table => present.has(table))
      .map(table => [table, db.prepare('SELECT count(*) AS n FROM ' + table).get().n]));
    return result;
  } catch {
    return { ...result, source: null, master: {}, tableCount: null };
  } finally { db?.close(); }
}

export function installedSkillFacts(install, ids) {
  if (!install?.master || !ids.length) return new Map();
  let db;
  try {
    db = new DatabaseSync(install.master, { readOnly: true });
    const stmt = db.prepare(`SELECT s.condition_1 AS condition, s.precondition_1 AS prerequisite,
      s.ability_type_1_1 AS effectType, s.float_ability_value_1_1 AS amount, s.float_ability_time_1 AS duration,
      s.activate_lot AS witCheck, n.text AS description FROM skill_data s
      LEFT JOIN text_data n ON n.category=48 AND n.[index]=s.id WHERE s.id=?`);
    return new Map(ids.map(id => [id, stmt.get(id)]));
  } catch {
    return new Map();
  } finally { db?.close(); }
}

const topicQueries = {
  skills: `SELECT s.id, n.text AS name, s.condition_1 AS condition,
    s.ability_type_1_1 AS effectType, s.float_ability_value_1_1 AS amount, s.icon_id AS icon
    FROM skill_data s JOIN text_data n ON n.category=47 AND n.[index]=s.id ORDER BY s.id LIMIT 7 OFFSET ?`,
  supports: `SELECT s.id, n.text AS name, s.rarity, s.command_id AS command, s.skill_set_id AS skillSet
    FROM support_card_data s JOIN text_data n ON n.category=75 AND n.[index]=s.id ORDER BY s.id LIMIT 7 OFFSET ?`,
  trainees: `SELECT c.id, n.text AS name, c.chara_id AS character, r.race_dress_id AS dress,
    r.proper_distance_short AS sprint, r.proper_distance_mile AS mile, r.proper_distance_middle AS medium,
    r.proper_distance_long AS long FROM card_data c JOIN text_data n ON n.category=4 AND n.[index]=c.id
    JOIN card_rarity_data r ON r.card_id=c.id AND r.rarity=c.default_rarity ORDER BY c.id LIMIT 7 OFFSET ?`,
};

export function installedStudyPage(install, topic, offset) {
  if (!install?.master || !Object.hasOwn(topicQueries, topic)) return [];
  let db;
  try {
    db = new DatabaseSync(install.master, { readOnly: true });
    return db.prepare(topicQueries[topic]).all(Number.isInteger(offset) ? Math.max(0, offset) : 0);
  } catch {
    return [];
  } finally { db?.close(); }
}
