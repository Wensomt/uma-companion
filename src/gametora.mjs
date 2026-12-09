import { createHash } from 'node:crypto';
import { APTITUDES, DISTANCES, STYLES, STATS, distanceClass, id } from './catalog.mjs';
import { scenarioNames } from './scenario.mjs';
import { announcedGlobalEvents, futureContent } from './foresight.mjs';

const root = 'https://gametora.com';
const keys = [
  'characters', 'character-cards', 'skills', 'factors', 'race_instances', 'races', 'support-cards', 'ura-objectives',
  'en/db-files/succession_relation', 'en/db-files/succession_relation_member', 'en/events/champions-meeting',
  'racetracks', 'scenarios', 'en/db-files/support_card_level', 'skill-names',
  'events/champions-meeting', 'en/foresight/predicted_releases', 'en/foresight/timeline',
];
const surface = terrain => terrain === 1 ? 'Turf' : 'Dirt';
const grade = value => ({ 100: 'G1', 200: 'G2', 300: 'G3' })[value] ?? 'Other';
const dates = date => Number.isFinite(date) ? new Date(date * 1000).toISOString().slice(0, 10) : null;
const typeNames = { speed: 'Speed', stamina: 'Stamina', power: 'Power', guts: 'Guts', intelligence: 'Wit', wisdom: 'Wit', wit: 'Wit', friend: 'Friend', group: 'Group' };
const values = (regex, data) => [...new Set([...data.matchAll(regex)].map(match => Number(match[1])))];

export function modeledFit(raw, inherited = false) {
  const groups = inherited ? raw.gene_version?.condition_groups ?? [] : raw.condition_groups ?? [];
  const conditions = groups.map(group => [group.precondition, group.condition].filter(Boolean).join('&')).join('@');
  if (!groups.length) return undefined;
  const regions = key => conditions.split('@').map(term => values(new RegExp(key + '==([1-4])', 'g'), term));
  const names = (key, options) => {
    const branches = regions(key);
    return branches.every(branch => branch.length) ? [...new Set(branches.flat())].map(i => options[i - 1]).filter(Boolean) : [];
  };
  const acceleration = groups.some(group => group.effects?.some(effect => effect.type === 31));
  const direct = groups.map(group => group.condition ?? '').join('@');
  let activation;
  if (acceleration && /is_finalcorner==1/.test(direct)) activation = 'finalCorner';
  else if (acceleration && /is_last_straight==1/.test(direct)) activation = 'finalStraight';
  else if (acceleration && /phase[=>]+2/.test(direct) && /corner!=0/.test(direct)) activation = 'lateCorner';
  else if (acceleration && /phase[=>]+2/.test(direct) && /corner==0/.test(direct)) activation = 'lateStraight';
  const style = names('running_style', STYLES);
  if (!style.length && /phase[=>]+2.*order==1/.test(direct)) style.push('Front Runner');
  return {
    style, surface: names('ground_type', ['Turf', 'Dirt']), distance: names('distance_type', DISTANCES), activation,
    value: /activate_count_start>=3/.test(conditions) ? 0.65 : inherited && !acceleration ? 0.55 : 1,
  };
}

function convertCourse(track, row) {
  const corners = row.corners ?? [];
  const straights = row.straights ?? [];
  const late = row.length * 2 / 3;
  const spans = {
    finalCorner: corners.at(-1), finalStraight: straights.at(-1),
    lateCorner: corners.find(part => part.end >= late),
    lateStraight: straights.find(part => part.end >= late),
  };
  return {
    id: row.id, name: (trackNames[track.id] ?? ('Track #' + track.id)) + ' · ' + row.length + 'm ' + surface(row.terrain),
    meters: row.length, trackId: track.id, surface: surface(row.terrain), distance: distanceClass(row.length),
    windows: Object.fromEntries(Object.entries(spans).flatMap(([name, part]) =>
      part ? [[name, [name.startsWith('late') ? Math.max(late, part.start) : part.start, part.end]]] : [])),
  };
}
const trackNames = {
  10001: 'Sapporo', 10002: 'Hakodate', 10003: 'Niigata', 10004: 'Fukushima', 10005: 'Nakayama',
  10006: 'Tokyo', 10007: 'Chukyo', 10008: 'Kyoto', 10009: 'Hanshin', 10010: 'Kokura',
  10101: 'Ohi', 10103: 'Kawasaki', 10104: 'Funabashi', 10105: 'Morioka',
};

export function supportEffect(card, type, level) {
  if (!Number.isFinite(level) || level < 1) return 0;
  const entries = card.effects?.find(row => row[0] === type)?.slice(1) ?? [];
  let lower;
  for (const [i, value] of entries.entries()) {
    if (!Number.isFinite(value) || value < 0) continue;
    const at = i * 5;
    if (at === level) return value;
    if (at > level) return lower ? lower.value + Math.floor((value - lower.value) * (level - lower.at) / (at - lower.at)) : 0;
    lower = { value, at };
  }
  return lower?.value ?? 0;
}

export function fixedSupportEffect(card, type, level) {
  const base = supportEffect(card, type, level);
  const unique = card.unique ?? (card.id === 30019 ? { level: 40, effects: [{ type: 1, value: 10 }, { type: 15, value: 5 }] } : null);
  const bonus = level >= unique?.level ? (unique.effects ?? []).filter(effect => effect.type === type && Number.isFinite(effect.value))
    .map(effect => effect.value) : [];
  return type === 1 ? bonus.reduce((total, value) => (1 + total / 100) * (100 + value) - 100, base) :
    bonus.reduce((total, value) => total + value, base);
}

function effectsByLevel(card, type) {
  return Object.fromEntries(Array.from({ length: 50 }, (_, i) => [i + 1, supportEffect(card, type, i + 1)]));
}

const supportName = row => [row.char_name ?? row.name_jp, row.title_en ?? row.title_ja].filter(Boolean).join(' ');
const skillFacts = row => ({ iconId: id(row.iconid), rarity: row.rarity, debuff: row.condition_groups?.some(group =>
  group.effects?.some(effect => effect.target === 18 && effect.value < 0)) ?? false });
const releasedBy = (date, cutoff) => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= cutoff;

function japanCatalog(raw, skills, courses, version, asOf) {
  const supportRows = raw['support-cards'].filter(row => releasedBy(row.release, asOf));
  const traineeRows = raw['character-cards'].filter(row => releasedBy(row.release, asOf));
  const ints = list => Array.isArray(list) ? list.flat(2).filter(Number.isInteger) : [];
  const sources = new Set([...supportRows.flatMap(row => [...(row.hints?.hint_skills ?? []), ...(row.event_skills ?? [])]),
    ...traineeRows.flatMap(row => [...ints(row.skills_innate), ...ints(row.skills_unique), ...ints(row.skills_awakening)])]);
  const globalNames = new Map(skills.map(row => [row.id, row.name]));
  const jpSkills = raw.skills.filter(row => sources.has(row.id)).map(row => ({ id: row.id,
    name: globalNames.get(row.id) ?? row.name_en ?? row.enname ?? row.jpname ?? `Skill #${row.id}`,
    ...skillFacts(row), fit: modeledFit(row), condition: row.condition_groups?.map(group => group.condition).join(' @ ') }));
  return { schema: 1, region: 'JP', version: 'gametora-jp-' + version, asOf, source: root + '/umamusume',
    characters: traineeRows.map(row => ({ id: row.card_id, charaId: row.char_id, name: row.name_en ?? row.name_jp ?? `Uma #${row.char_id}`,
      variant: (row.title_en_gl ?? row.title ?? '').replace(/^\[|\]$/g, ''), release: row.release, globalRelease: row.release_en ?? null })),
    supports: supportRows.map(row => ({ id: row.support_id, charaId: row.char_id, name: supportName(row),
      type: typeNames[row.type] ?? row.type, rarity: row.rarity, release: row.release, globalRelease: row.release_en ?? null,
      effects: row.effects, hints: row.hints?.hint_skills ?? [], events: row.event_skills ?? [] })),
    skills: jpSkills, courses,
    scenarios: (raw.scenarios ?? []).filter(row => releasedBy(dates(row.start_ja), asOf)).map(row => ({
      id: row.id, name: scenarioNames[row.id] ?? row.name_en_full ?? row.name_ja, release: dates(row.start_ja), globalRelease: dates(row.start_en),
    })),
  };
}

export function transformCatalog(raw, manifest, asOf, gameVersion = null, jpAsOf = asOf) {
  const names = new Map(raw.characters.map(row => [row.char_id, row]));
  const variants = raw['character-cards'].filter(row => row.release_en && row.release_en <= asOf);
  const characters = variants.map(row => ({
    id: row.card_id, charaId: row.char_id, name: names.get(row.char_id)?.name_en ?? row.name_en,
    variant: (row.title_en_gl ?? row.title).replace(/^\[|\]$/g, ''),
    rarity: row.rarity, aptitudeSource: 'Global catalog',
    aptitudes: Object.fromEntries(APTITUDES.map((name, i) => [name, row.aptitude[i]])),
    growth: Object.fromEntries(STATS.map((name, i) => [name, row.stat_bonus?.[i] ?? 0])),
    innate: row.skills_innate ?? [], uniqueId: row.skills_unique?.[0] ?? null, release: row.release_en,
  }));
  const released = new Set(characters.map(row => row.id));
  const localSkills = new Map(raw['skill-names'].map(row => [row.id, row]));
  const skills = raw.skills.flatMap(row => {
    const name = localSkills.get(row.id)?.name_en_global;
    if (!name) return [];
    return [{ id: row.id, name, sp: row.cost ?? null, fit: modeledFit(row, false),
      inheritedId: row.gene_version?.id ?? null, inheritedSP: row.gene_version?.cost ?? null,
      inheritedFit: modeledFit(row, true), condition: row.condition_groups?.map(group => group.condition).join(' @ '), ...skillFacts(row) }];
  });
  const validSkills = new Set(skills.map(row => row.id));
  const supportRows = raw['support-cards'].filter(row => row.release_en && row.release_en <= asOf);
  const supports = supportRows.map(row => ({
    id: row.support_id, charaId: row.char_id, name: supportName(row), effects: row.effects, unique: row.unique,
    type: typeNames[row.type] ?? row.type, rarity: row.rarity, release: row.release_en,
    hints: (row.hints?.hint_skills ?? []).filter(skill => validSkills.has(skill)),
    events: (row.event_skills ?? []).filter(skill => validSkills.has(skill)),
    raceBonusByLevel: effectsByLevel(row, 15), hintFrequencyByLevel: effectsByLevel(row, 18),
    trainingEffectByLevel: effectsByLevel(row, 8),
  }));
  const factors = Object.entries(raw.factors).flatMap(([category, entries]) => entries.flatMap(row => {
    const factorId = Number(row.id);
    const name = row.name_en_gl ?? row.name_en;
    const skillId = row.effects?.find(effect => effect.type === 41)?.value_1?.[0];
    if (category === 'blue') return [{ id: factorId, name, kind: 'blue', target: STATS[factorId - 1] }];
    if (category === 'pink') return [{ id: factorId, name, kind: 'pink', target: APTITUDES.find(key => name === key) }];
    if (category === 'other' && row.type === 3 && released.has(factorId)) return [{ id: factorId, name, kind: 'green',
      skillId: characters.find(character => character.id === factorId)?.uniqueId }];
    if (category === 'skill' && validSkills.has(skillId)) return [{ id: factorId, name, kind: 'whiteSkill', skillId }];
    if (category === 'race') return [{ id: factorId, name, kind: 'whiteRace', raceId: id(row.race_id) }];
    if (category === 'scenario' && name) return [{ id: factorId, name, kind: 'whiteScenario' }];
    return [];
  }));
  const raceRows = new Map();
  for (const race of raw.races) {
    if (!race.race_id || !race.name_en || ![1, 2].includes(race.terrain)) continue;
    if (!raceRows.has(race.race_id)) raceRows.set(race.race_id, {
      id: race.race_id, name: race.name_en, grade: race.group === 1 ? grade(race.grade) : 'Other', distance: distanceClass(race.distance),
      surface: surface(race.terrain), meters: race.distance, courseId: race.course_id,
    });
  }
  const raceIdByTurn = new Map();
  const programs = raw.race_instances.flatMap(row => {
    const raceId = row.details?.race_id;
    const rawId = String(row.id);
    if (!/^\d+(_\d+)?$/.test(rawId) || !raceRows.has(raceId)) return [];
    const turn = (row.year - 1) * 24 + (row.month - 1) * 2 + row.half;
    raceIdByTurn.set(raceId + ':' + turn, raceId);
    const programId = id(row.id) ?? (1_000_000 + Number(rawId.split('_')[0]) * 100 + Number(rawId.split('_')[1]));
    return [{ id: programId, raceId, turn: turn > 0 && turn <= 72 ? turn : null,
      extraCareer: row.details.group !== 1 || !row.details.list_ura?.includes(rawId) }];
  });
  const objectives = {};
  for (const row of raw['ura-objectives']) {
    const mandatory = {};
    let debutTurn = 12;
    for (const objective of row.objectives ?? []) {
      if (objective.races?.some(race => race.grade === 900)) {
        debutTurn = objective.turn;
        mandatory[objective.turn] = 0;
        continue;
      }
      if (objective.races?.length) {
        const race = objective.races[0];
        mandatory[objective.turn] = objective.races.length === 1 ?
          raceIdByTurn.get(race.id + ':' + objective.turn) ?? (raceRows.has(race.id) ? race.id : 0) : 0;
      } else if (objective.turn) mandatory[objective.turn] = 0;
    }
    objectives[row.obj_id] = { debutTurn, mandatory };
  }
  for (const row of variants) if (objectives[row.chara_id] && !objectives[row.card_id]) {
    objectives[row.card_id] = objectives[row.talent_group] ?? objectives[row.chara_id];
  }
  const members = {};
  for (const row of raw['en/db-files/succession_relation_member']) (members[row.chara_id] ??= []).push(row.relation_type);
  const relationPoints = Object.fromEntries(raw['en/db-files/succession_relation'].map(row => [row.relation_type, row.relation_point]));
  const tracks = raw.racetracks.flatMap(track => track.courses.map(course => convertCourse(track, course)));
  const eventRows = raw['en/events/champions-meeting'].map(row => ({
    id: row.id, name: row.name, start: dates(row.start), end: dates(row.end), courseId: row.race.course_set,
    ground: row.race.condition, weather: row.race.weather, status: 'global',
  }));
  const announced = announcedGlobalEvents().filter(event => !eventRows.some(row => row.id === event.id));
  const future = futureContent(raw, asOf);
  future.cm = future.cm.filter(event => ![...eventRows, ...announced].some(row => row.id === event.id));
  const scenario = raw.scenarios.find(scenario => scenario.id === 1 && dates(scenario.start_en) <= asOf);
  const scenarios = raw.scenarios.filter(row => row.start_en && dates(row.start_en) <= asOf).map(row => ({
    id: row.id, name: scenarioNames[row.id] ?? row.name_en_full ?? row.name_en, release: dates(row.start_en),
  }));
  const fingerprint = createHash('sha256').update(JSON.stringify(keys.map(key => manifest[key] ?? null))).digest('hex').slice(0, 12);
  return {
    schema: 1, region: 'Global', version: 'gametora-' + fingerprint, source: root, asOf, gameVersion,
    characters, supports, skills, factors, races: [...raceRows.values()], programs,
    saddles: [{ id: 10, raceId: 1023 }, { id: 14, raceId: 1012 }, { id: 147, raceId: 1012 }]
      .filter(saddle => raceRows.has(saddle.raceId)),
    courses: tracks, events: [...eventRows, ...announced], future, japan: japanCatalog(raw, skills, tracks, fingerprint, jpAsOf),
    relations: { points: relationPoints, members }, objectives,
    levels: raw['en/db-files/support_card_level'],
    scenario: scenario ? { id: scenario.id, name: scenario.name_en_full ?? scenario.name_en } : null, scenarios,
  };
}

export async function fetchCatalog(asOf, gameVersion, read = fetch) {
  const request = async path => {
    const response = await read(root + path, { signal: AbortSignal.timeout(20000), redirect: 'error' });
    if (!response.ok) throw new Error('Public catalog HTTP ' + response.status);
    return response.json();
  };
  const manifest = await request('/data/manifests/umamusume.json');
  const entries = await Promise.all(keys.map(async key => {
    if (key === 'skill-names') return [key, await request('/loc/umamusume/skills.json')];
    const hash = manifest[key];
    if (typeof hash !== 'string' || !/^[0-9a-f]{8}$/.test(hash)) throw new Error('Missing public table: ' + key);
    return [key, await request('/data/umamusume/' + key + '.' + hash + '.json')];
  }));
  const dateIn = timeZone => new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());
  const jpAsOf = asOf === dateIn('Europe/Warsaw') ? dateIn('Asia/Tokyo') : asOf;
  return transformCatalog(Object.fromEntries(entries), manifest, asOf, gameVersion, jpAsOf);
}

export const publicCatalogKeys = keys;
