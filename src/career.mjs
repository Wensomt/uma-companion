import { GRADES, STATS, available, round } from './catalog.mjs';
import { fixedSupportEffect } from './gametora.mjs';
import { inheritance, skillFit } from './lineage.mjs';
import { chooseScenario, objectivesFor, parentingScenarios } from './scenario.mjs';
import { deckTrainingEvidence, startingUnique, startingUniqueStats } from './support-mechanics.mjs';

const presets = {
  auto: { name: 'Independent Training', maxOptional: 5, minimumGrade: 'B', eventChance: 0.26, hintChance: 0.42, turnSP: 32, riskCost: 17 },
  manual: { name: 'Manual', maxOptional: 9, minimumGrade: 'C', eventChance: 0.54, hintChance: 0.36, turnSP: 39, riskCost: 11 },
};

export const supportLevelCap = (card, lb, catalog) => catalog?.training?.caps?.[card?.rarity]?.[lb] ??
  (({ 1: 20, 2: 25, 3: 30 })[card?.rarity] + 5 * lb);

function options(trainee, owned, borrow, catalog, target, mode, scenario) {
  const preset = presets[mode];
  const rentals = borrow === 'auto' ? Object.values(catalog.supports)
    .map(card => ({ id: card.id, level: supportLevelCap(card, 4, catalog), limitBreak: 4, rentalAssumed: true })) : borrow ? [borrow] : [];
  const cards = [...(owned ?? []).map(card => ({ ...card, borrowed: false })), ...rentals.map(card => ({ ...card, borrowed: true }))];
  const ownedById = new Map((owned ?? []).map(card => [card.id, card]));
  const scenarioRules = parentingScenarios[scenario?.id];
  return cards.flatMap(card => {
    const data = catalog.supports[card.id];
    if (!available(data, catalog) || !data.charaId || scenarioRules?.excluded?.includes(card.id)) return [];
    const identities = [data.charaId, ...(data.members ?? [])];
    if (identities.includes(trainee.charaId)) return [];
    const mine = ownedById.get(card.id);
    if (card.borrowed && (!Number.isInteger(card.level) || (mine && mine.level >= card.level && mine.limitBreak >= card.limitBreak))) return [];
    const ratio = card.level === null ? 0.3 : Math.min(1, card.level / (data.rarity === 3 ? 50 : data.rarity === 2 ? 45 : 40));
    const bond = (card.limitBreak ?? 0) * 0.07;
    const hints = (data.hints ?? []).filter(hint => available(catalog.skills[hint], catalog));
    const events = (data.events ?? []).filter(hint => available(catalog.skills[hint], catalog));
    const effect = code => fixedSupportEffect(data, code, card.level);
    const eventChance = preset.eventChance * (data.eventChainFactor ?? 1);
    const hintBonus = (data.effects ? effect(18) : data.hintFrequencyByLevel?.[card.level] ?? 0) / 100;
    const hintChance = Math.min(0.9, preset.hintChance * (0.6 + ratio * 0.4) * (1 + hintBonus) / Math.max(1, Math.sqrt(hints.length)));
    const fits = hint => skillFit(catalog.skills[hint], target, catalog.courses[target.courseId]).value;
    const sources = [...hints.map(skillId => ({ skillId, chance: round(hintChance), via: 'hint', fit: fits(skillId) })),
      ...events.map(skillId => ({ skillId, chance: round(eventChance * (mode === 'auto' &&
        [2, 4].includes(catalog.skills[skillId].rarity) ? .45 : 1)), via: 'event', fit: fits(skillId) }))];
    const raceBonus = data.effects ? effect(15) : data.raceBonusByLevel?.[card.level] ?? null;
    const fallback = (2 + 5.2 * ratio + bond) * (data.trainingFactor ?? 1);
    const initialStats = STATS.reduce((sum, _, i) => sum + effect(9 + i), 0);
    const statBonuses = STATS.reduce((sum, _, i) => sum + effect(3 + i), 0);
    const growthAdjusted = STATS.reduce((sum, stat, i) => sum + effect(3 + i) * (1 + (trainee.growth?.[stat] ?? 0) / 100), 0);
    const scenarioLink = scenarioRules?.linked?.[card.id] ?? 0;
    const training = !data.effects ? fallback : mode === 'auto' ?
      2 * ratio + initialStats * .19 + growthAdjusted * 2.8 + effect(8) * .61 + effect(1) * .16 +
      effect(2) * .06 + effect(14) * .075 + effect(19) * .019 + (raceBonus ?? 0) * (scenarioRules?.raceBonusWeight ?? .24) :
      2 * ratio + effect(8) * .46 + effect(1) * .21 + effect(19) * .063 + effect(14) * .09 + initialStats * .035 + growthAdjusted * 2.4;
    return [{ ...card, name: data.name, type: data.type, rarity: data.rarity, identities, sources,
      training: round(training + scenarioLink), raceBonus, initialStats: round(initialStats), statBonuses: round(statBonuses),
      skillPointBonus: effect(30), fanBonus: effect(16), scenarioLink: scenarioLink > 0, effectSource: data.effectSource ?? null,
      startingUnique: startingUnique(data, card.level) }];
  });
}

function deckValue(deck, target, mode, agendaLength) {
  const distribution = {};
  const access = {};
  let training = 0;
  for (const card of deck) {
    distribution[card.type] = (distribution[card.type] ?? 0) + 1;
    training += card.training;
    for (const source of card.sources) {
      if (!source.fit) continue;
      const current = access[source.skillId] ?? { chance: 0, fit: source.fit, sources: [] };
      current.chance = 1 - (1 - current.chance) * (1 - source.chance);
      current.sources.push({ card: card.name, via: source.via, chance: source.chance });
      access[source.skillId] = current;
    }
  }
  const template = { Speed: 3, Power: 1, Wit: 1, Stamina: 1 };
  if (['Sprint', 'Mile'].includes(target.distance)) {
    template.Power++;
    template.Stamina--;
  }
  const shape = mode === 'auto' ? STATS.reduce((sum, type) => sum + Math.min(distribution[type] ?? 0, 1), 0) :
    Object.entries(template).reduce((sum, [type, desired]) => sum + Math.min(distribution[type] ?? 0, desired), 0);
  const chanceValue = Object.entries(access).reduce((sum, [id, skill]) =>
    sum + skill.chance * skill.fit * (Number(id) === target.prioritySkillId ? 1.8 : 1), 0);
  const raceBonus = deck.reduce((total, card) => total + (card.raceBonus ?? 0), 0);
  const fanBonus = deck.reduce((total, card) => total + card.fanBonus, 0);
  const skillPointBonus = deck.reduce((total, card) => total + card.skillPointBonus, 0);
  const startingStatsBonus = startingUniqueStats(deck.flatMap(card => card.startingUnique), Object.keys(distribution)) * STATS.length;
  const score = training + shape * (mode === 'auto' ? .9 : 1.7) + chanceValue * (mode === 'auto' ? 3.2 : 11) + skillPointBonus * 2 +
    startingStatsBonus * (mode === 'auto' ? .19 : .035) + agendaLength * raceBonus * 0.012 - deck.filter(card => card.borrowed).length * 0.8;
  return { score: round(score), distribution, access, training: round(training), raceBonus, fanBonus, skillPointBonus };
}

export function chooseDeck(trainee, owned, borrow, catalog, target, mode, agendaLength, scenario = null) {
  const preset = presets[mode];
  const pool = options(trainee, owned, borrow, catalog, target, mode, scenario);
  // Keep the search reproducible, while retaining alternatives with different hint pools.
  const quickValue = card => card.training + card.skillPointBonus * 2 + agendaLength * (card.raceBonus ?? 0) * .012 +
    startingUniqueStats(card.startingUnique, STATS) * STATS.length * (mode === 'auto' ? .15 : .03) + card.sources.reduce((sum, source) =>
    sum + source.fit * source.chance * (source.skillId === target.prioritySkillId ? 14 : mode === 'auto' ? 2 : 5), 0);
  const types = [...new Set(pool.map(card => card.type))];
  const quick = new Map(pool.map(card => [card, quickValue(card)]));
  const sorted = pool.sort((a, b) => quick.get(b) - quick.get(a) || a.id - b.id);
  const entries = [...new Set([...types.flatMap(type => {
    const cards = sorted.filter(card => card.type === type);
    return [...cards.filter(card => !card.borrowed).slice(0, 7), ...cards.filter(card => card.borrowed).slice(0, 5),
      ...cards.filter(card => card.sources.some(source => source.skillId === target.prioritySkillId)).slice(0, 3)];
  }), ...sorted.filter(card => card.scenarioLink || (card.borrowed && !card.rentalAssumed))])]
    .sort((a, b) => a.id - b.id || Number(a.borrowed) - Number(b.borrowed));
  let frontier = [{ cards: [], value: deckValue([], target, mode, agendaLength), last: -1 }];
  for (let size = 0; size < 6; size++) {
    const next = [];
    for (const entry of frontier) {
      for (let i = entry.last + 1; i < entries.length; i++) {
        const card = entries[i];
        if (entry.cards.some(previous => (previous.borrowed && card.borrowed) ||
          previous.identities.some(identity => card.identities.includes(identity)))) continue;
        const cards = [...entry.cards, card];
        next.push({ cards, value: deckValue(cards, target, mode, agendaLength), last: i });
      }
    }
    if (!next.length) break;
    next.sort((a, b) => b.value.score - a.value.score || a.last - b.last);
    // Keep distinct candidate endings so early pruning cannot make a partial deck inevitable.
    const distinct = new Map();
    for (const entry of next) {
      const state = entry.last * 2 + Number(entry.cards.some(card => card.borrowed));
      if (!distinct.has(state)) distinct.set(state, entry);
    }
    frontier = [...new Set([...next.slice(0, 60), ...distinct.values()])];
  }
  const winner = frontier[0];
  const skills = Object.entries(winner.value.access).map(([id, source]) => ({
    id: Number(id), name: catalog.skills[id].name, sp: catalog.skills[id].sp ?? null, ...source, chance: round(source.chance),
  })).sort((a, b) => Number(b.id === target.prioritySkillId) - Number(a.id === target.prioritySkillId) ||
    b.chance * b.fit - a.chance * a.fit || a.name.localeCompare(b.name)).slice(0, 7);
  return {
    mode: preset.name, cards: winner.cards, ...winner.value, complete: winner.cards.length === 6,
    knownCollection: owned !== null, skills, assumed: true,
    mechanics: deckTrainingEvidence(trainee, winner.cards, scenario, catalog),
    trainingTurnsSpent: agendaLength, indicativeRaceSP: Math.round(agendaLength * preset.turnSP * (1 + winner.value.raceBonus / 100)),
    fixedSkillAccess: skills.find(skill => skill.id === target.prioritySkillId)?.chance ?? null,
  };
}

const calendarCache = new WeakMap();
function calendarRaces(catalog) {
  if (!calendarCache.has(catalog)) calendarCache.set(catalog, Object.values(catalog.programs).flatMap(program => {
    const race = catalog.races[program.raceId];
    return race?.grade === 'G1' && available(race, catalog) && available(program, catalog) && !program.extraCareer && program.turn ?
      [{ ...race, turn: program.turn, fansRequired: program.fansRequired ?? null, fansWin: program.fansWin ?? null }] : [];
  }));
  return calendarCache.get(catalog);
}

const chanceToWin = (race, grades, streak) => {
  if (!race?.distance || !race.surface) return null;
  const indexes = [race.distance, race.surface].map(key => GRADES.indexOf(grades[key]));
  if (indexes.some(index => index < 1)) return null;
  return Math.max(0, Math.min(100, 110 - indexes.reduce((sum, index) => sum + 10 * (7 - Math.min(7, index)), 0) -
    ([0, 0, 0, 10, 25, 35][streak] ?? 50)));
};

export function makeAgenda(trainee, tree, catalog, target, mode, sharedWins = [], choice = null, retainedWins = []) {
  const preset = presets[mode];
  const scenario = choice ? choice.scenario : catalog.scenario;
  const objective = objectivesFor(trainee, catalog, scenario);
  const agendaReady = Boolean(scenario && objective);
  const maximumRaces = choice?.prioritizeSS ? Math.min(preset.maxOptional, mode === 'auto' ? 3 : 4) : preset.maxOptional;
  const mandatory = new Map(Object.entries(objective?.mandatory ?? {}).map(([turn, raceId]) => [Number(turn), raceId]));
  const availableRaces = calendarRaces(catalog);
  const goals = [...mandatory].map(([turn, raceId]) => ({ turn, race: catalog.races[raceId] ?? null, mandatory: true,
    fanData: objective?.mandatoryPrograms?.[turn] }));
  const usedRaces = new Set(mandatory.values());
  const optional = [];
  const permitted = (race, aptitudes) => [race.distance, race.surface].every(key =>
    GRADES.indexOf(aptitudes[key]) >= GRADES.indexOf(preset.minimumGrade));
  const candidates = agendaReady ? availableRaces.filter(race =>
    race.turn > objective.debutTurn && !usedRaces.has(race.id) && !mandatory.has(race.turn) && permitted(race, tree.aptitudes)) : [];
  const value = race => (retainedWins.includes(race.id) ? 10 : 0) + (sharedWins.includes(race.id) ? 5 : 0) + (race.distance === target.distance ? 2 : 0) +
    (race.surface === target.surface ? 0.75 : 0) + (race.surface === 'Dirt' ? 0.25 : 0);
  candidates.sort((a, b) => value(b) - value(a) || a.turn - b.turn || a.id - b.id);
  const byTurn = new Set(mandatory.keys());
  for (const race of candidates) {
    if (optional.length >= maximumRaces) break;
    if (usedRaces.has(race.id) || byTurn.has(race.turn)) continue;
    if ((byTurn.has(race.turn - 1) && byTurn.has(race.turn - 2)) ||
        (byTurn.has(race.turn - 1) && byTurn.has(race.turn + 1)) ||
        (byTurn.has(race.turn + 1) && byTurn.has(race.turn + 2))) continue;
    usedRaces.add(race.id);
    byTurn.add(race.turn);
    optional.push({ turn: race.turn, race, mandatory: false });
  }
  const baseline = inheritance(trainee, [], catalog);
  const opened = optional.filter(({ race }) => !permitted(race, baseline.aptitudes));
  const blocked = goals.filter(row => row.race && !permitted(row.race, tree.aptitudes));
  const races = [...goals, ...optional].sort((a, b) => a.turn - b.turn);
  let streak = 0;
  let previous;
  if (mode === 'auto') for (const row of races) {
    streak = row.turn === previous + 1 ? streak + 1 : 1;
    row.expectedWin = chanceToWin(row.race, tree.aptitudes, streak);
    previous = row.turn;
  }
  return {
    available: agendaReady, scenario: agendaReady ? scenario : null, source: objective?.source ?? 'catalog',
    prioritizeSS: choice?.prioritizeSS ?? false,
    races, optional, opened, blocked,
    foregoneTrainingTurns: optional.length, riskIndex: optional.length * preset.riskCost,
    potentialSharedG1: optional.filter(({ race }) => sharedWins.includes(race.id)).map(({ race }) => race.id),
  };
}

function fanProjection(agenda, fanBonus) {
  let fans = 0;
  let incomplete = false;
  return agenda.races.map(row => {
    const required = row.fanData?.required ?? row.race?.fansRequired ?? null;
    const win = row.fanData?.win ?? row.race?.fansWin ?? null;
    const entry = { ...row, fanEstimate: required === null ? null : { required, knownWins: fans, incomplete } };
    if (win === null) incomplete = true;
    else fans += Math.floor(win * (1 + fanBonus / 100));
    return entry;
  });
}

export function selectAgenda(trainee, tree, account, target, catalog, mode, role, sharedWins, retainedWins = []) {
  const parenting = role !== 'final';
  const scenario = chooseScenario(account, trainee, target, catalog, parenting ? mode : null);
  const prioritizeSS = parenting && target.parentingFocus !== 'affinity' && scenario.reason !== 'calendar';
  const build = choice => makeAgenda(trainee, tree, catalog, target, mode, sharedWins, { ...choice, prioritizeSS }, retainedWins);
  const agenda = build(scenario);
  if (!parenting || target.parentingFocus !== 'affinity' || scenario.reason === 'selected') return { agenda, scenario };
  const desired = new Set([...sharedWins, ...retainedWins]);
  const value = candidate => candidate.races.filter(row => row.race && desired.has(row.race.id) && !candidate.blocked.includes(row)).length * 6 -
    candidate.optional.length - candidate.blocked.length * 10;
  const alternatives = scenario.rows.filter(row => row.id !== scenario.scenario?.id && objectivesFor(trainee, catalog, row)).map(row => {
    const choice = { ...scenario, scenario: row, reason: 'affinity' };
    return { agenda: build(choice), scenario: choice };
  }).sort((a, b) => value(b.agenda) - value(a.agenda));
  return alternatives[0] && value(alternatives[0].agenda) > value(agenda) ? alternatives[0] : { agenda, scenario };
}

export function careerSetup(trainee, pair, account, target, catalog, borrow, role, retainedWins = []) {
  const wins = [...new Set(pair.slots.slice(0, 2).flatMap(run => run.raceEvidence.wins))];
  return Object.fromEntries(Object.keys(presets).map(mode => {
    const { agenda, scenario } = selectAgenda(trainee, pair.inherited, account, target, catalog, mode, role, wins, retainedWins);
    const deck = chooseDeck(trainee, account.supports, borrow, catalog, target, mode, agenda.optional.length, agenda.scenario);
    agenda.races = fanProjection(agenda, deck.fanBonus);
    const purchase = [...pair.inherited.startHints.flatMap(spark => {
      const skill = catalog.skills[spark.skillId];
      const evaluated = pair.skillRows?.find(row => row.slot === spark.slot && row.skillId === spark.skillId);
      const inherited = catalog.skills[skill?.inheritedId] ?? (skill?.inheritedFit && { ...skill, fit: skill.inheritedFit });
      return (evaluated?.fit.value ?? skillFit(inherited, target, catalog.courses[target.courseId]).value) ?
        [{ id: skill.inheritedId ?? skill.id, name: skill.name, sp: skill.inheritedSP ?? null }] : [];
    }), ...deck.skills].filter((skill, i, all) => all.findIndex(other => other.id === skill.id) === i).slice(0, 6);
    return [mode, { agenda, deck, purchase, scenarioEvidence: scenario,
      trainingFocus: mode === 'auto' ? role === 'final' && target.distance === 'Long' ? 'Stamina' : 'Balanced' : null,
      actionable: agenda.available && !agenda.blocked.length && deck.complete }];
  }));
}
