import { createHash } from 'node:crypto';
import { APTITUDES, STATS, grade, id, integer } from './catalog.mjs';
import { SuccessionCharaPosition as P, exportArrayFields } from './umadump-contract.mjs';

export const TRAINED = 'trained_chara_data.json';
export const SUPPORT = 'support_card_data.json';
export const CHARACTERS = 'card_data.json';
export const EXPORTS = [TRAINED, SUPPORT, CHARACTERS];
const wrappers = {
  [TRAINED]: [...exportArrayFields[TRAINED], 'trained_chara_data'],
  [SUPPORT]: [...exportArrayFields[SUPPORT], 'support_card_data'],
  [CHARACTERS]: [...exportArrayFields[CHARACTERS], 'card_data'],
};
const statKeys = ['speed', 'stamina', 'power', 'guts', 'wiz'];
const aptitudeKeys = [
  'ground_turf', 'ground_dirt', 'distance_short', 'distance_mile', 'distance_middle', 'distance_long',
  'running_style_nige', 'running_style_senko', 'running_style_sashi', 'running_style_oikomi',
];
const positions = [P.FIRST_1, P.FIRST_2, P.SECOND_1_1, P.SECOND_1_2, P.SECOND_2_1, P.SECOND_2_2];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const safeVersion = value => typeof value === 'string' && /^[a-zA-Z0-9._-]{1,60}$/.test(value) ? value : null;
const unique = values => [...new Set(values)].sort((a, b) => a - b);

export function parseExport(name, input) {
  if (!wrappers[name]) throw new Error('Unknown import file.');
  const value = typeof input === 'string' ? JSON.parse(input.replace(/^\uFEFF/, '')) : input;
  const body = value?.data ?? value;
  const rows = Array.isArray(body) ? body : wrappers[name].map(key => body?.[key]).find(Array.isArray);
  if (!rows) throw new Error('Unexpected structure: ' + name);
  const valid = rows.filter(row => object(row) && id(row[name === SUPPORT ? 'support_card_id' : 'card_id']));
  if (rows.length && !valid.length) throw new Error('No valid rows: ' + name);
  return { rows: valid, skipped: rows.length - valid.length, version: safeVersion(value?.game_version ?? body?.game_version) };
}

function factors(row) {
  return (Array.isArray(row.factor_info_array) ? row.factor_info_array : []).flatMap(item => {
    const factorId = id(item?.factor_id);
    const stars = integer(item?.level ?? item?.factor_lv);
    if (!factorId) return [];
    if (stars >= 1 && stars <= 3) return [{ id: factorId, stars }];
    const encodedStars = factorId % 100;
    if (stars === 0 && factorId >= 100) return [{
      id: Math.floor(factorId / 100), stars: encodedStars >= 1 && encodedStars <= 3 ? encodedStars : null, encodedId: factorId,
    }];
    return [];
  });
}

function identity(row) {
  const cardId = id(row.card_id);
  return {
    cardId,
    charaId: id(row.chara_id) ?? (cardId >= 100000 && cardId <= 999999 ? Math.floor(cardId / 100) : null),
    rating: integer(row.rank_score),
    rank: integer(row.rank),
    rarity: integer(row.rarity),
    factors: factors(row),
    factorsKnown: Array.isArray(row.factor_info_array),
    saddles: unique((Array.isArray(row.win_saddle_id_array) ? row.win_saddle_id_array : []).map(id).filter(Boolean)),
    saddlesKnown: Array.isArray(row.win_saddle_id_array),
  };
}

function veteran(row) {
  const clean = identity(row);
  const slots = {};
  const duplicated = new Set();
  for (const entry of Array.isArray(row.succession_chara_array) ? row.succession_chara_array : []) {
    const position = integer(entry?.position_id);
    if (!positions.includes(position) || !id(entry?.card_id)) continue;
    if (slots[position]) duplicated.add(position);
    slots[position] = identity(entry);
  }
  for (const position of duplicated) delete slots[position];
  const stats = Object.fromEntries(STATS.map((name, i) => [name, integer(row[statKeys[i]])]));
  const aptitudes = Object.fromEntries(APTITUDES.map((name, i) => [name, grade(row['proper_' + aptitudeKeys[i]])]));
  const skills = (Array.isArray(row.skill_array) ? row.skill_array : []).flatMap(entry => {
    const skillId = id(entry?.skill_id ?? entry);
    return skillId ? [{ id: skillId, level: integer(entry?.level) }] : [];
  });
  const history = (Array.isArray(row.race_result_list) ? row.race_result_list : []).flatMap(entry => {
    const program = id(entry?.program_id);
    const placement = id(entry?.result_rank);
    return program && placement ? [{ program, placement, turn: integer(entry.turn) }] : [];
  });
  const run = {
    ...clean, stats, aptitudes, skills, history, slots, scenarioId: id(row.scenario_id), skillsKnown: Array.isArray(row.skill_array),
    selection: [1, 2].includes(integer(row.use_type)) ? 'unverified' : 'owned',
    historyKnown: Array.isArray(row.race_result_list) && history.length === row.race_result_list.length,
    invalidSlots: [...duplicated],
    historicalSupports: unique((Array.isArray(row.support_card_list) ? row.support_card_list : [])
      .map(entry => id(entry?.support_card_id)).filter(Boolean)),
  };
  const sourceId = id(row.trained_chara_id);
  const created = typeof row.create_time === 'string' || integer(row.create_time) ? row.create_time : row.register_time;
  const key = sourceId ? digest([row.viewer_id ?? null, sourceId, run.cardId]) :
    digest([created ?? null, run.cardId, stats, aptitudes, clean.rating, slots, skills, clean.factors]);
  return { ...run, key };
}

function support(row) {
  return {
    id: id(row.support_card_id),
    level: id(row.extra_data?.level ?? row.level ?? row.support_card_level),
    maxLevel: id(row.extra_data?.max_level ?? row.max_level),
    limitBreak: integer(row.limit_break_count),
    exp: integer(row.exp),
  };
}

export const emptyAccount = () => ({ runs: [], supports: null, characters: null, imports: {}, gameVersion: null, issues: {} });

export function mergeImport(account, name, input, at = new Date().toISOString(), completeRoster = false) {
  const { rows, skipped, version } = parseExport(name, input);
  const importInfo = { at, skipped, version, rows: rows.length };
  const updated = {
    ...account,
    imports: { ...account.imports, [name]: importInfo },
    gameVersion: version ?? account.gameVersion,
    issues: { ...account.issues },
  };
  delete updated.issues[name];
  if (name === TRAINED) {
    const runs = new Map(account.runs.map(run => [run.key, run]));
    const snapshot = completeRoster && skipped === 0;
    const present = new Set();
    for (const row of rows) {
      const current = veteran(row);
      const past = runs.get(current.key);
      present.add(current.key);
      if (past) {
        current.presence = past.presence;
        current.stats = Object.fromEntries(STATS.map(stat => [stat, current.stats[stat] ?? past.stats[stat]]));
        current.aptitudes = Object.fromEntries(APTITUDES.map(apt => [apt, current.aptitudes[apt] ?? past.aptitudes[apt]]));
        current.rating ??= past.rating;
        if (!current.skillsKnown && past.skills.length) {
          current.skills = past.skills;
          current.skillsKnown = past.skillsKnown;
        }
        current.slots = { ...past.slots, ...current.slots };
        for (const position of current.invalidSlots) delete current.slots[position];
        if (!current.historyKnown && past.historyKnown) {
          current.history = past.history;
          current.historyKnown = true;
        }
        if (!current.factorsKnown && past.factorsKnown) {
          current.factors = past.factors;
          current.factorsKnown = true;
        }
        if (!current.saddlesKnown && past.saddlesKnown) {
          current.saddles = past.saddles;
          current.saddlesKnown = true;
        }
      }
      runs.set(current.key, current);
    }
    updated.runs = [...runs.values()].map(run => snapshot ? { ...run, presence: present.has(run.key) ? 'current' : 'historical' } : run);
  } else if (name === SUPPORT) {
    // A degraded snapshot cannot revoke ownership from the last successful snapshot.
    const previous = skipped ? (account.supports ?? []) : [];
    updated.supports = [...new Map([...previous, ...rows.map(support)].map(card => [card.id, card])).values()];
  } else {
    const previous = skipped ? (account.characters ?? []) : [];
    const owned = rows.map(row => ({ id: id(row.card_id), rarity: id(row.rarity), potential: integer(row.talent_level) }));
    updated.characters = [...new Map([...previous, ...owned].map(card => [card.id, card])).values()];
  }
  return updated;
}

export function decodeAccount(account, catalog) {
  const warnings = new Set();
  const lookup = (table, key, kind) => {
    const data = table[key];
    if (key && !data) warnings.add(kind + ' #' + key);
    return data;
  };
  const raceEvidence = (node) => {
    const wins = new Set();
    const unknownPrograms = new Set();
    const unknownSaddles = new Set();
    const addWin = raceId => {
      const race = lookup(catalog.races, raceId, 'Race');
      if (race?.grade === 'G1') wins.add(raceId);
      return Boolean(race);
    };
    for (const result of node.history ?? []) {
      if (result.placement !== 1) continue;
      const program = lookup(catalog.programs, result.program, 'Race program');
      if (!program || !addWin(program.raceId)) unknownPrograms.add(result.program);
    }
    for (const saddleId of node.saddles) {
      const saddle = lookup(catalog.saddles, saddleId, 'Win saddle');
      if (!saddle || (saddle.scope !== 'aggregate' && !addWin(saddle.raceId))) unknownSaddles.add(saddleId);
    }
    const completeHistory = node.historyKnown && (node.history?.length > 0 || !node.saddles.length) && !unknownPrograms.size;
    const completeSaddles = node.saddlesKnown && node.saddles.length > 0 && !unknownSaddles.size;
    return {
      wins: [...wins].sort((a, b) => a - b),
      status: completeHistory || completeSaddles ? 'known' : wins.size ? 'partial' : 'missing',
      unknownPrograms: [...unknownPrograms], unknownSaddles: [...unknownSaddles],
    };
  };
  function decode(node) {
    const data = lookup(catalog.characters, node.cardId, 'Trainee card');
    return {
      ...node,
      charaId: data?.charaId ?? node.charaId,
      name: data?.name ?? ('Uma #' + node.cardId),
      variant: data?.variant ?? null,
      raceEvidence: raceEvidence(node),
      sparks: node.factors.map(factor => {
        const verified = catalog.encodedFactors?.[factor.encodedId];
        const factorId = verified?.id ?? factor.id;
        const stars = verified?.stars ?? factor.stars;
        return {
          kind: 'unknown', name: 'Factor #' + factorId,
          ...lookup(catalog.factors, factorId, 'Factor'),
          id: factorId, stars, encodedId: factor.encodedId, factorGrade: verified?.grade ?? null,
        };
      }),
    };
  }
  const signature = node => JSON.stringify([node.cardId, node.saddles, node.factors.map(f => f.id + ':' + f.stars).sort()]);
  const witnessed = new Map();
  for (const run of account.runs) {
    if (run.saddles.length && run.factors.length && run.history.length) {
      const key = signature(run);
      if (!witnessed.has(key)) witnessed.set(key, run);
      else witnessed.set(key, null);
    }
  }
  const decodeAncestor = ancestor => {
    const match = witnessed.get(signature(ancestor));
    if (!match) return { ...decode(ancestor), key: digest(signature(ancestor)) };
    return { ...decode({ ...ancestor, history: match.history, historyKnown: match.historyKnown }), rating: match.rating, key: match.key };
  };
  const decodeParent = ancestor => {
    const node = decodeAncestor(ancestor);
    const match = witnessed.get(signature(ancestor));
    return match ? { ...node, branch: [P.FIRST_1, P.FIRST_2].map(position =>
      match.slots[position] ? decodeAncestor(match.slots[position]) : null) } : node;
  };
  const runs = account.runs.map(run => ({
    ...decode(run),
    presence: run.presence ?? 'unknown',
    branch: [P.FIRST_1, P.FIRST_2].map(position => run.slots[position] ? decodeParent(run.slots[position]) : null),
    ancestry: positions.map(position => run.slots[position] ? decodeAncestor(run.slots[position]) : null),
    skills: run.skills.map(skill => ({ ...skill, name: lookup(catalog.skills, skill.id, 'Skill')?.name ?? ('Skill #' + skill.id) })),
  }));
  const supports = account.supports?.map(card => {
    const data = lookup(catalog.supports, card.id, 'Support card');
    let derived = null;
    if (card.level === null && card.exp !== null && data?.rarity && catalog.levels && card.limitBreak !== null) {
      const cap = card.maxLevel ?? ({ 1: 20, 2: 25, 3: 30 })[data.rarity] + 5 * card.limitBreak;
      const matched = catalog.levels.filter(row => row.rarity === data.rarity && row.total_exp <= card.exp && row.level <= cap);
      if (matched.length) derived = Math.max(...matched.map(row => row.level));
    }
    return { ...card, level: card.level ?? derived, levelSource: card.level !== null ? 'export' : derived ? 'exp' : 'missing',
      name: data?.name ?? ('Support #' + card.id) };
  }) ?? null;
  const characters = account.characters?.map(card => ({
    ...card, name: lookup(catalog.characters, card.id, 'Trainee card')?.name ?? ('Uma #' + card.id),
  })) ?? null;
  return { ...account, runs, supports, characters, warnings: [...warnings].sort() };
}
