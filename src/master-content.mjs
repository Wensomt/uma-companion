import { APTITUDES, grade } from './catalog.mjs';
import { modeledFit } from './gametora.mjs';

const aptitudeKeys = [
  'ground_turf', 'ground_dirt', 'distance_short', 'distance_mile', 'distance_middle', 'distance_long',
  'running_style_nige', 'running_style_senko', 'running_style_sashi', 'running_style_oikomi',
];
const supportTypes = { 101: 'Speed', 102: 'Power', 103: 'Guts', 105: 'Stamina', 106: 'Wit' };
const indexing = rows => new Map((rows ?? []).map(row => [row.id, row]));
const strip = name => name?.trim().replace(/^\[|\]$/g, '') || null;

export function withMasterContent(db, tables, catalog, owned = {}) {
  if (!['card_data', 'card_rarity_data', 'support_card_data', 'skill_data', 'text_data'].every(table => tables.has(table))) return catalog;
  const text = db.prepare('SELECT category, [index] AS id, text FROM text_data WHERE category IN (4,5,6,47,48,75,76)');
  const names = new Map(text.all().map(row => [row.category + ':' + row.id, row.text]));
  const label = (category, id) => names.get(category + ':' + id);
  const characters = indexing(catalog.characters);
  const supports = indexing(catalog.supports);
  const skills = indexing(catalog.skills);
  const factors = indexing(catalog.factors);
  const ownedCards = new Set([...(owned.runs ?? []).map(row => row.cardId), ...(owned.characters ?? []).map(row => row.id)]);
  const ownedSupports = new Set((owned.supports ?? []).map(row => row.id));
  const ownedSkills = new Set((owned.runs ?? []).flatMap(row => (row.skills ?? []).map(skill => skill.id)));
  if (tables.has('single_mode_hint_gain')) for (const row of db.prepare(`
    SELECT support_card_id AS card, hint_value_1 AS skill FROM single_mode_hint_gain
    WHERE hint_gain_type=0 AND condition_set_id=0 AND group_id=0
  `).all()) {
    if (supports.has(row.card) || ownedSupports.has(row.card)) ownedSkills.add(row.skill);
  }

  const selectedGrades = aptitudeKeys.map(key => 'r.proper_' + key).join(',');
  const cardUniques = tables.has('skill_set') ? new Map(db.prepare(`SELECT c.card_id, s.skill_id1 AS uniqueSkill
    FROM card_rarity_data c JOIN skill_set s ON s.id=c.skill_set AND c.rarity=3
    JOIN skill_data d ON d.id=s.skill_id1 AND d.rarity=5`).all().map(row => [row.card_id, row.uniqueSkill])) : new Map();
  for (const row of db.prepare(`SELECT c.id, c.chara_id, c.default_rarity, r.race_dress_id, ${selectedGrades}
    FROM card_data c JOIN card_rarity_data r ON r.card_id=c.id AND r.rarity=c.default_rarity`).all()) {
    const previous = characters.get(row.id);
    if (!previous && !ownedCards.has(row.id)) continue;
    const variant = strip(label(5, row.id));
    const name = label(6, row.chara_id);
    if (!name || !variant) continue;
    const uniqueId = cardUniques.get(row.id) ?? previous?.uniqueId;
    characters.set(row.id, { id: row.id, rarity: row.default_rarity, innate: [], ...previous, charaId: row.chara_id, uniqueId,
      name, variant, dressId: row.race_dress_id, labelSource: 'Steam Global master.mdb', aptitudeSource: 'Steam Global master.mdb',
      aptitudes: Object.fromEntries(APTITUDES.map((key, index) => [key, grade(row['proper_' + aptitudeKeys[index]])])) });
  }
  for (const row of db.prepare('SELECT id, chara_id, rarity, command_id, support_card_type FROM support_card_data').all()) {
    const previous = supports.get(row.id);
    if (!previous && !ownedSupports.has(row.id)) continue;
    const name = label(75, row.id);
    if (!name) continue;
    supports.set(row.id, { id: row.id, charaId: row.chara_id, rarity: row.rarity,
      type: supportTypes[row.command_id] ?? ({ 2: 'Friend', 3: 'Group' })[row.support_card_type] ?? 'Unknown',
      release: null, hints: [], events: [], ...previous, name, labelSource: 'Steam Global master.mdb' });
  }
  const rows = db.prepare(`SELECT id, icon_id, unique_skill_id_1, condition_1, condition_2,
    precondition_1, precondition_2, ability_type_1_1, ability_type_1_2, ability_type_1_3, ability_type_2_1,
    ability_type_2_2, ability_type_2_3, float_ability_value_1_1, float_ability_time_1 FROM skill_data`).all();
  const ids = new Set([...characters.values()].map(card => card.uniqueId).filter(Boolean));
  const links = new Map(rows.filter(row => row.id >= 900000 && row.id < 1000000 && ids.has(row.unique_skill_id_1))
    .map(row => [row.unique_skill_id_1, row.id]));
  for (const row of rows) {
    const previous = skills.get(row.id);
    const isInherited = links.get(row.unique_skill_id_1) === row.id;
    const original = isInherited ? skills.get(row.unique_skill_id_1) : null;
    if (!previous && !ids.has(row.id) && !ownedSkills.has(row.id) && !isInherited) continue;
    const name = label(47, row.id) ?? (isInherited && label(47, row.unique_skill_id_1));
    if (!name) continue;
    const fit = modeledFit({ condition_groups: [1, 2].filter(group => row['condition_' + group]).map(group => ({
      condition: row['condition_' + group], precondition: row['precondition_' + group],
      effects: [1, 2, 3].map(effect => ({ type: row['ability_type_' + group + '_' + effect] })),
    })) });
    skills.set(row.id, { id: row.id, condition: [row.condition_1, row.condition_2].filter(Boolean).join(' @ '),
      ...(isInherited ? { sp: original?.inheritedSP, inheritedFrom: row.unique_skill_id_1 } : {}),
      ...previous, fit: previous?.fit ?? original?.inheritedFit ?? fit,
      inheritedId: links.get(row.id) ?? previous?.inheritedId, name, description: label(48, row.id), iconId: row.icon_id,
      primaryEffect: { type: row.ability_type_1_1, amount: row.float_ability_value_1_1, duration: row.float_ability_time_1 },
      labelSource: 'Steam Global master.mdb' });
  }
  if (tables.has('succession_factor')) {
    const green = new Set(db.prepare('SELECT DISTINCT factor_group_id AS id FROM succession_factor WHERE factor_type=3').all().map(row => row.id));
    for (const card of characters.values()) {
      const unique = skills.get(card.uniqueId);
      if (!green.has(card.id) || !unique) continue;
      factors.set(card.id, { id: card.id, kind: 'green', name: unique.name, skillId: unique.id });
    }
  }
  return { ...catalog, characters: [...characters.values()], supports: [...supports.values()], skills: [...skills.values()], factors: [...factors.values()] };
}
