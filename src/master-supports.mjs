import { STATS } from './catalog.mjs';

const source = 'Steam Global master.mdb';
const levels = Array.from({ length: 10 }, (_, i) => 'limit_lv' + (i + 1) * 5);
const commands = { 101: 'Speed', 105: 'Stamina', 102: 'Power', 103: 'Guts', 106: 'Wit' };
const outcomes = { ...Object.fromEntries(STATS.map((name, i) => [i + 1, name])), 30: 'SP', 10: 'Energy' };

function grouped(rows, key, convert) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row[key])) groups.set(row[key], []);
    groups.get(row[key]).push(convert(row));
  }
  return groups;
}

export function withMasterTraining(db, tables, catalog) {
  if (!['support_card_data', 'support_card_effect_table', 'support_card_unique_effect'].every(table => tables.has(table))) return catalog;
  const columns = new Set(db.prepare("SELECT name FROM pragma_table_info('support_card_data')").all().map(row => row.name));
  if (!['effect_table_id', 'unique_effect_id'].every(name => columns.has(name))) return catalog;
  const cards = new Map(db.prepare('SELECT id, effect_table_id, unique_effect_id FROM support_card_data').all().map(row => [row.id, row]));
  const effects = grouped(db.prepare('SELECT id, type, init, ' + levels.join(',') + ' FROM support_card_effect_table ORDER BY id, type').all(),
    'id', row => [row.type, row.init, ...levels.map(column => row[column])]);
  const uniques = new Map(db.prepare('SELECT * FROM support_card_unique_effect ORDER BY id').all().map(row => [row.id, {
    level: row.lv, idleModeSubRate: row.idle_mode_sub_rate ?? null,
    effects: [0, 1].filter(i => row['type_' + i] > 0).map(i => ({
      type: row['type_' + i], value: row['value_' + i],
      ...Object.fromEntries([1, 2, 3, 4].map(j => ['value_' + j, row['value_' + i + '_' + j]])),
    })),
  }]));
  const memberships = tables.has('support_card_group') ? grouped(
    db.prepare('SELECT support_card_id, chara_id FROM support_card_group WHERE chara_id > 0 ORDER BY support_card_id, chara_id').all(),
    'support_card_id', row => row.chara_id) : new Map();
  const hints = tables.has('single_mode_hint_gain') ? grouped(db.prepare(`
    SELECT support_card_id, hint_group, hint_gain_type, hint_value_1, hint_value_2, group_id, condition_set_id
    FROM single_mode_hint_gain ORDER BY support_card_id, hint_group, id
  `).all(), 'support_card_id', row => ({ kind: row.hint_gain_type === 0 ? 'skill' : row.hint_gain_type === 1 ? 'stat' : 'unknown',
    id: row.hint_value_1, amount: row.hint_value_2, group: row.hint_group, condition: row.condition_set_id, rule: row.group_id })) : null;
  const supports = (catalog.supports ?? []).map(card => {
    const row = cards.get(card.id);
    if (!row || !effects.has(row.effect_table_id)) return card;
    const rewards = hints?.get(card.id) ?? [];
    return { ...card, effects: effects.get(row.effect_table_id), unique: uniques.get(row.unique_effect_id) ?? null,
      members: memberships.get(card.id) ?? [], effectSource: source, ...(hints && { hintRewards: rewards,
        hints: [...new Set(rewards.filter(reward => reward.kind === 'skill' && !reward.condition && !reward.rule).map(reward => reward.id))] }) };
  });
  const facility = {};
  if (tables.has('single_mode_training_effect')) for (const row of db.prepare(`
    SELECT scenario_id, command_id, target_type, effect_value FROM single_mode_training_effect
    WHERE result_state=2 AND sub_id=1 AND command_id IN (101,105,102,103,106)
    ORDER BY scenario_id, command_id, target_type
  `).all()) {
    if (!Object.hasOwn(outcomes, row.target_type)) continue;
    const scenario = facility[row.scenario_id] ??= {};
    const stat = scenario[commands[row.command_id]] ??= {};
    stat[outcomes[row.target_type]] = row.effect_value;
  }
  const growthColumns = ['talent_speed', 'talent_stamina', 'talent_pow', 'talent_guts', 'talent_wiz'];
  const traits = tables.has('card_data') ? new Set(db.prepare("SELECT name FROM pragma_table_info('card_data')").all().map(row => row.name)) : new Set();
  const growth = growthColumns.every(column => traits.has(column)) ? new Map(
    db.prepare('SELECT id, ' + growthColumns.join(',') + ' FROM card_data').all().map(row =>
      [row.id, Object.fromEntries(STATS.map((stat, i) => [stat, row[growthColumns[i]]]))])) : new Map();
  const characters = (catalog.characters ?? []).map(card => growth.has(card.id) ? { ...card, growth: growth.get(card.id), growthSource: source } : card);
  const caps = tables.has('support_card_limit') ? Object.fromEntries(db.prepare('SELECT * FROM support_card_limit').all().map(row =>
    [row.rarity, [0, 1, 2, 3, 4].map(i => row['limit_' + i])])) : null;
  const levelsFromGame = tables.has('support_card_level') ? db.prepare('SELECT rarity, level, total_exp FROM support_card_level').all() : null;
  return { ...catalog, supports, characters, levels: levelsFromGame ?? catalog.levels,
    training: { source, facility, caps, supportCount: supports.filter(card => card.effectSource === source).length,
      hintSource: hints ? source : null } };
}
