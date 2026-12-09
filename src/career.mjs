import { GRADES, available, round } from './catalog.mjs';
import { inheritance, skillFit } from './lineage.mjs';
import { chooseScenario, objectivesFor } from './scenario.mjs';

const presets = {
  auto: { name: 'Independent Training', maxOptional: 5, minimumGrade: 'B', eventChance: 0.26, hintChance: 0.42, turnSP: 32, riskCost: 17 },
  manual: { name: 'Manual', maxOptional: 9, minimumGrade: 'C', eventChance: 0.54, hintChance: 0.36, turnSP: 39, riskCost: 11 },
};

function options(trainee, owned, borrow, catalog, target, preset) {
  const cards = [...(owned ?? []).map(card => ({ ...card, borrowed: false })), ...(borrow ? [{ ...borrow, borrowed: true }] : [])];
  return cards.flatMap(card => {
    const data = catalog.supports[card.id];
    if (!available(data, catalog) || !data.charaId || data.charaId === trainee.charaId) return [];
    const ratio = card.level === null ? 0.3 : Math.min(1, card.level / (data.rarity === 3 ? 50 : data.rarity === 2 ? 45 : 40));
    const bond = (card.limitBreak ?? 0) * 0.07;
    const hints = (data.hints ?? []).filter(hint => available(catalog.skills[hint], catalog));
    const events = (data.events ?? []).filter(hint => available(catalog.skills[hint], catalog));
    const eventChance = preset.eventChance * (data.eventChainFactor ?? 1);
    const hintBonus = (data.hintFrequencyByLevel?.[card.level] ?? 0) / 100;
    const hintChance = Math.min(0.9, preset.hintChance * (0.6 + ratio * 0.4) * (1 + hintBonus) / Math.max(1, Math.sqrt(hints.length)));
    const fits = hint => skillFit(catalog.skills[hint], target, catalog.courses[target.courseId]).value;
    const sources = [...hints.map(skillId => ({ skillId, chance: round(hintChance), via: 'hint', fit: fits(skillId) })),
      ...events.map(skillId => ({ skillId, chance: round(eventChance), via: 'event', fit: fits(skillId) }))];
    return [{ ...card, name: data.name, type: data.type, identity: data.charaId, sources,
      training: round((2 + 5.2 * ratio + bond) * (data.trainingFactor ?? 1) * (1 + (data.trainingEffectByLevel?.[card.level] ?? 0) / 100)),
      raceBonus: data.raceBonusByLevel?.[card.level] ?? null }];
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
  const template = mode === 'auto' ? { Speed: 2, Power: 1, Wit: 2, Stamina: 1 } : { Speed: 3, Power: 1, Wit: 1, Stamina: 1 };
  if (['Sprint', 'Mile'].includes(target.distance)) {
    template.Power++;
    template.Stamina--;
  }
  const shape = Object.entries(template).reduce((sum, [type, desired]) => sum + Math.min(distribution[type] ?? 0, desired), 0);
  const chanceValue = Object.entries(access).reduce((sum, [id, skill]) =>
    sum + skill.chance * skill.fit * (Number(id) === target.prioritySkillId ? 1.8 : 1), 0);
  const raceBonus = deck.reduce((total, card) => total + (card.raceBonus ?? 0), 0);
  const score = training + shape * (mode === 'auto' ? 2.4 : 1.7) + chanceValue * (mode === 'auto' ? 8 : 11) +
    agendaLength * raceBonus * 0.012 - deck.filter(card => card.borrowed).length * 0.8;
  return { score: round(score), distribution, access, training: round(training), raceBonus };
}

export function chooseDeck(trainee, owned, borrow, catalog, target, mode, agendaLength) {
  const preset = presets[mode];
  const pool = options(trainee, owned, borrow, catalog, target, preset);
  // Keep the search reproducible, while retaining alternatives with different hint pools.
  const quickValue = card => card.training + card.sources.reduce((sum, source) =>
    sum + source.fit * source.chance * (source.skillId === target.prioritySkillId ? 14 : 5), 0);
  const types = [...new Set(pool.map(card => card.type))];
  const entries = [...new Set([...types.flatMap(type => pool.filter(card => card.type === type)
    .sort((a, b) => quickValue(b) - quickValue(a)).slice(0, 7)),
  ...pool.filter(card => card.borrowed || card.sources.some(source => source.skillId === target.prioritySkillId))])]
    .sort((a, b) => a.id - b.id || Number(a.borrowed) - Number(b.borrowed));
  let frontier = [{ cards: [], value: deckValue([], target, mode, agendaLength), last: -1 }];
  for (let size = 0; size < 6; size++) {
    const next = [];
    for (const entry of frontier) {
      for (let i = entry.last + 1; i < entries.length; i++) {
        const card = entries[i];
        if (entry.cards.some(previous => previous.identity === card.identity || (previous.borrowed && card.borrowed))) continue;
        const cards = [...entry.cards, card];
        next.push({ cards, value: deckValue(cards, target, mode, agendaLength), last: i });
      }
    }
    if (!next.length) break;
    next.sort((a, b) => b.value.score - a.value.score || a.last - b.last);
    // Keep distinct candidate endings so early pruning cannot make a partial deck inevitable.
    const distinct = new Map();
    for (const entry of next) if (!distinct.has(entry.last)) distinct.set(entry.last, entry);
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
    trainingTurnsSpent: agendaLength, indicativeRaceSP: Math.round(agendaLength * preset.turnSP * (1 + winner.value.raceBonus / 100)),
    fixedSkillAccess: skills.find(skill => skill.id === target.prioritySkillId)?.chance ?? null,
  };
}

export function makeAgenda(trainee, tree, catalog, target, mode, sharedWins = [], choice = null, retainedWins = []) {
  const preset = presets[mode];
  const scenario = choice ? choice.scenario : catalog.scenario;
  const objective = objectivesFor(trainee, catalog, scenario);
  const agendaReady = Boolean(scenario && objective);
  const maximumRaces = choice?.prioritizeSS ? Math.min(preset.maxOptional, mode === 'auto' ? 3 : 4) : preset.maxOptional;
  const mandatory = new Map(Object.entries(objective?.mandatory ?? {}).map(([turn, raceId]) => [Number(turn), raceId]));
  const availableRaces = Object.values(catalog.programs).flatMap(program => {
    const race = catalog.races[program.raceId];
    return available(race, catalog) && available(program, catalog) && !program.extraCareer && program.turn ?
      [{ ...race, turn: program.turn, fansRequired: program.fansRequired ?? null, fansWin: program.fansWin ?? null }] : [];
  });
  const goals = [...mandatory].map(([turn, raceId]) => ({ turn, race: catalog.races[raceId] ?? null, mandatory: true,
    fanData: objective?.mandatoryPrograms?.[turn] }));
  const usedRaces = new Set(mandatory.values());
  const optional = [];
  const permitted = (race, aptitudes) => [race.distance, race.surface].every(key =>
    GRADES.indexOf(aptitudes[key]) >= GRADES.indexOf(preset.minimumGrade));
  const candidates = agendaReady ? availableRaces.filter(race => race.grade === 'G1' &&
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
  return {
    available: agendaReady, scenario: agendaReady ? scenario : null, source: objective?.source ?? 'catalog',
    prioritizeSS: choice?.prioritizeSS ?? false,
    races: [...goals, ...optional].sort((a, b) => a.turn - b.turn), optional, opened, blocked,
    foregoneTrainingTurns: optional.length, riskIndex: optional.length * preset.riskCost,
    potentialSharedG1: optional.filter(({ race }) => sharedWins.includes(race.id)).map(({ race }) => race.id),
  };
}

function fanProjection(agenda, raceBonus) {
  let fans = 0;
  let incomplete = false;
  return agenda.races.map(row => {
    const required = row.fanData?.required ?? row.race?.fansRequired ?? null;
    const win = row.fanData?.win ?? row.race?.fansWin ?? null;
    const entry = { ...row, fanEstimate: required === null ? null : { required, knownWins: fans, incomplete } };
    if (win === null) incomplete = true;
    else fans += Math.floor(win * (1 + raceBonus / 100));
    return entry;
  });
}

export function careerSetup(trainee, pair, account, target, catalog, borrow, role, retainedWins = []) {
  const wins = [...new Set(pair.slots.slice(0, 2).flatMap(run => run.raceEvidence.wins))];
  const scenario = chooseScenario(account, trainee, target, catalog);
  const choice = { ...scenario, prioritizeSS: role !== 'final' && scenario.reason !== 'calendar' };
  return Object.fromEntries(Object.keys(presets).map(mode => {
    const agenda = makeAgenda(trainee, pair.inherited, catalog, target, mode, wins, choice, retainedWins);
    const deck = chooseDeck(trainee, account.supports, borrow, catalog, target, mode, agenda.optional.length);
    agenda.races = fanProjection(agenda, deck.raceBonus);
    const purchase = [...pair.inherited.startHints.flatMap(spark => {
      const skill = catalog.skills[spark.skillId];
      const evaluated = pair.skillRows?.find(row => row.slot === spark.slot && row.skillId === spark.skillId);
      const inherited = catalog.skills[skill?.inheritedId] ?? (skill?.inheritedFit && { ...skill, fit: skill.inheritedFit });
      return (evaluated?.fit.value ?? skillFit(inherited, target, catalog.courses[target.courseId]).value) ?
        [{ id: skill.inheritedId ?? skill.id, name: skill.name, sp: skill.inheritedSP ?? null }] : [];
    }), ...deck.skills].filter((skill, i, all) => all.findIndex(other => other.id === skill.id) === i).slice(0, 6);
    return [mode, { agenda, deck, purchase, scenarioEvidence: scenario, actionable: agenda.available && !agenda.blocked.length && deck.complete }];
  }));
}
