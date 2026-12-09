import { STATS } from './catalog.mjs';
import { fixedSupportEffect } from './gametora.mjs';

const effectNames = {
  1: 'Friendship Bonus', 2: 'Mood Effect', 8: 'Training Effectiveness', 14: 'Initial Friendship Gauge',
  15: 'Race Bonus', 16: 'Fan Bonus', 17: 'Hint Levels', 18: 'Hint Frequency', 19: 'Specialty Priority',
  25: 'Event Recovery', 26: 'Event Effectiveness', 27: 'Failure Protection', 28: 'Energy Cost Reduction',
  30: 'Skill Point Bonus', 31: 'Wit Friendship Recovery', 32: 'Initial Skill Points',
  ...Object.fromEntries(STATS.flatMap((name, i) => [[i + 3, name + ' Bonus'], [i + 9, 'Initial ' + name]])),
};

export function supportFacts(card, level) {
  const active = Number.isInteger(level) && level >= card.unique?.level;
  return {
    source: card.effectSource ?? (card.effects ? 'GameTora' : null), level,
    effects: Number.isInteger(level) ? Object.entries(effectNames).flatMap(([id, name]) => {
      const value = fixedSupportEffect(card, Number(id), level);
      return value ? [{ id: Number(id), name, value }] : [];
    }) : [],
    unique: card.unique ? { ...card.unique, active } : null,
    hintStats: card.hintRewards?.filter(row => row.kind === 'stat' && !row.condition && !row.rule)
      .map(row => ({ name: STATS[row.id - 1] ?? (row.id === 30 ? 'SP' : '#' + row.id), value: row.amount })) ?? [],
  };
}

export function startingUnique(card, level) {
  if (!Number.isInteger(level) || !(level >= card.unique?.level)) return [];
  return (card.unique.effects ?? []).filter(effect => effect.type === 105);
}

export function startingUniqueStats(effects, types) {
  const distinct = new Set(types);
  const standard = STATS.filter(stat => distinct.has(stat)).length;
  const linked = Number(distinct.has('Friend')) + Number(distinct.has('Group'));
  return effects.reduce((sum, effect) => sum + effect.value * (standard + linked * effect.value_1), 0);
}

function conditionalModifiers(card, level, context) {
  const modifiers = [];
  const unmodeled = [];
  if (!(level >= card.unique?.level)) return { modifiers, unmodeled };
  for (const effect of card.unique.effects ?? []) {
    const { type, value, value_1: first, value_2: second, value_3: third, value_4: fourth } = effect;
    if (type <= 32 || type === 105) continue;
    if (type === 101) {
      if (context.bond >= value) {
        modifiers.push([first, second]);
        if (third) modifiers.push([third, fourth]);
      }
    } else if (type === 102) {
      if (context.bond >= value && card.type !== context.facility) modifiers.push([8, first]);
    } else if (type === 103) {
      if (context.types >= value) modifiers.push([8, first]);
    } else if (type === 110) {
      modifiers.push([value, first * (context.present - 1)]);
    } else if (type === 111) {
      modifiers.push([value, first * context.facilityLevel]);
    } else if (type === 113) {
      if (context.rainbow) modifiers.push([value, first]);
    } else if (type === 116 && Number.isInteger(context.learned?.[value])) {
      modifiers.push([first, second * Math.min(context.learned[value], third)]);
    } else {
      unmodeled.push(type);
    }
  }
  return { modifiers, unmodeled };
}

export function manualTraining(trainee, base, deck, { facility, participants, mood = 0, learned = {} }) {
  const present = participants.map(({ card, level, bond }) => {
    const rainbow = card.type === facility && bond >= 80;
    const { modifiers, unmodeled } = conditionalModifiers(card, level, {
      facility, facilityLevel: 1, bond, rainbow, learned, types: new Set(deck.map(entry => entry.type)).size, present: participants.length,
    });
    const effect = code => modifiers.filter(([id]) => id === code).reduce((total, [, value]) =>
      code === 1 ? (100 + total) * (1 + value / 100) - 100 : total + value, fixedSupportEffect(card, code, level));
    return { rainbow, effect, unmodeled };
  });
  const sum = code => present.reduce((total, entry) => total + entry.effect(code), 0);
  const factor = (1 + mood * (1 + sum(2) / 100)) * (1 + sum(8) / 100) * (1 + .05 * present.length) *
    present.reduce((total, entry) => total * (entry.rainbow ? 1 + entry.effect(1) / 100 : 1), 1);
  const gains = Object.fromEntries([...STATS, 'SP'].flatMap((name, i) => !base?.[name] ? [] : [[name,
    Math.floor((base[name] + sum(i === 5 ? 30 : i + 3) + (i < 5 ? sum(41) : 0)) * factor * (1 + (trainee.growth?.[name] ?? 0) / 100))]]));
  return { gains, unmodeled: [...new Set(present.flatMap(row => row.unmodeled))] };
}

export function deckTrainingEvidence(trainee, cards, scenario, catalog) {
  const known = cards.flatMap(entry => catalog.supports[entry.id]?.effects && Number.isInteger(entry.level) ?
    [{ card: catalog.supports[entry.id], level: entry.level }] : []);
  if (!known.length) return null;
  const types = cards.map(entry => entry.type);
  const extra = known.reduce((sum, { card, level }) => sum + startingUniqueStats(startingUnique(card, level), types), 0);
  const start = STATS.map((name, i) => [name, extra + known.reduce((sum, { card, level }) => sum + fixedSupportEffect(card, i + 9, level), 0)]);
  const bases = catalog.training?.facility?.[scenario?.id];
  const examples = bases ? STATS.flatMap(facility => {
    const specialists = known.filter(({ card }) => card.type === facility);
    if (!specialists.length || !bases[facility]) return [];
    const compare = bond => manualTraining(trainee, bases[facility], known.map(row => row.card),
      { facility, participants: specialists.map(row => ({ ...row, bond })) });
    return [{ facility, base: bases[facility], early: compare(0), bonded: compare(100) }];
  }) : [];
  const fromSteam = known.filter(row => row.card.effectSource === catalog.training?.source && row.card.effectSource).length;
  const source = fromSteam === 0 ? 'GameTora' : fromSteam === known.length ? catalog.training.source : catalog.training.source + ' / GameTora';
  return { source, build: catalog.gameVersion, counted: known.length,
    total: cards.length, start: Object.fromEntries(start), examples };
}
