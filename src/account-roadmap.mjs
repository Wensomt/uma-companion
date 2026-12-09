import { available } from './catalog.mjs';
import { supportFacts } from './support-mechanics.mjs';
import { supportLevelCap } from './career.mjs';
import { decisionRoutes, eligibleTrainees } from './planner.mjs';

const day = 86_400_000;
const named = card => card && [card.name, card.variant].filter(Boolean).join(' · ');
const profile = row => [row.surface, row.distance, row.style].filter(Boolean).join(' · ');

export function roadmapOptions(current, account, catalog) {
  const today = Date.parse(catalog.asOf);
  const horizon = date => Number.isFinite(Date.parse(date)) && Date.parse(date) >= today && Date.parse(date) <= today + 90 * day;
  const style = current.target.style;
  const calendar = Object.values(catalog.events ?? {}).filter(event => horizon(event.end ?? event.start)).flatMap(event => {
    const course = catalog.courses[event.courseId];
    return course ? [{ id: 'cm-' + event.id, kind: 'event', evidence: 'global', name: event.name, date: event.start,
      daysUntil: Math.max(0, Math.round((Date.parse(event.start) - today) / day)), profile: profile(course),
      input: { purpose: 'target', style, eventId: event.id } }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  const watch = (catalog.future?.cm ?? []).filter(event => event.race && horizon(event.estimatedStart)).slice(0, 4)
    .map(event => ({ name: event.name, date: event.estimatedStart, profile: profile(event.race), source: event.source }));
  const team = [...(current.overview?.team ?? [])].sort((a, b) => a.suitable - b.suitable || b.priority - a.priority);
  const variants = eligibleTrainees(account, catalog);
  for (const goal of calendar) {
    const course = catalog.courses[catalog.events[goal.input.eventId].courseId];
    const ready = variants.filter(card => ['A', 'S'].includes(card.aptitudes[style]))
      .sort((a, b) => [course.distance, course.surface].filter(key => b.aptitudes[key] === 'A').length -
        [course.distance, course.surface].filter(key => a.aptitudes[key] === 'A').length)[0];
    if (ready) goal.input.traineeId = current.target.event?.id === goal.input.eventId ? current.trainee?.id : ready.id;
  }
  const gaps = team.filter(row => row.suitable < 3);
  const foundations = (gaps.length ? gaps : team.slice(0, 2)).map(row => ({
    id: 'parent-' + row.surface + '-' + row.distance, kind: 'parent', evidence: 'roster', profile: profile({ ...row, style }),
    existingSS: row.suitable, rosterSize: row.rosterSize, input: { purpose: 'parent', distance: row.distance, surface: row.surface, style },
  }));
  const routes = decisionRoutes(current).filter(route => route.upgrade && route.gain > 0).map(route => ({
    id: 'route-' + route.id, kind: 'lineage', evidence: 'projection', route: route.id, name: named(route.steps[0].trainee),
    careers: route.careers, gain: route.gain, profile: profile(current.target), role: route.status,
  }));
  return { options: [...calendar, ...foundations, ...routes], watch };
}

export function observedDeck(account, scenarioId, cardIds, traineeId) {
  const eligible = account.runs.filter(run => run.selection === 'owned' && run.scenarioId === scenarioId &&
    (!traineeId || run.cardId === traineeId) && run.rating >= 1000 && run.historicalSupports?.length === 6);
  const wanted = new Set(cardIds);
  if (wanted.size !== 6) return null;
  const same = eligible.filter(run => run.historicalSupports.every(id => wanted.has(id)));
  const scores = same.map(run => run.rating).sort((a, b) => a - b);
  return { comparable: eligible.length, matching: same.length, modeKnown: false, levelsKnown: false,
    median: scores.length ? (scores[Math.floor((scores.length - 1) / 2)] + scores[Math.ceil((scores.length - 1) / 2)]) / 2 : null };
}

export function summarizeRoadmap(goal, proposed, account, catalog) {
  const routes = decisionRoutes(proposed);
  const nearDeadline = goal.kind === 'event' && goal.daysUntil <= 14;
  const chosen = (nearDeadline ? routes.find(route => route.careers === 1 && route.projectedPair?.ready) : null) ??
    routes.find(route => route.id === (goal.route ?? proposed.preferredRoute)) ?? routes[0];
  if (!chosen) return { status: proposed.status, first: named(proposed.trainee), steps: [] };
  const steps = chosen.steps.map(step => {
    const auto = step.modes.auto;
    const deck = auto.deck.cards;
    const scenario = auto.agenda?.scenario;
    const owned = new Map((account.supports ?? []).map(card => [card.id, card]));
    const upgrades = deck.flatMap(entry => {
      const card = catalog.supports[entry.id];
      const collection = owned.get(entry.id);
      if (entry.borrowed || !available(card, catalog) || !Number.isInteger(collection?.limitBreak) || !Number.isInteger(collection.level)) return [];
      const cap = supportLevelCap(card, collection.limitBreak, catalog);
      if (cap <= collection.level) return [];
      const before = supportFacts(card, collection.level);
      const after = supportFacts(card, cap);
      const change = after.effects.flatMap(effect => {
        const from = before.effects.find(row => row.id === effect.id)?.value ?? 0;
        return effect.value !== from ? [{ name: effect.name, value: effect.value - from }] : [];
      });
      return change.length || after.unique?.active !== before.unique?.active ? [{ name: entry.name, level: entry.level, cap,
        source: after.source, change, unlocksUnique: after.unique?.active && !before.unique?.active }] : [];
    });
    return { role: step.role, trainee: named(step.trainee), parents: step.parents.map(named), keep: step.keep?.pink && {
      spark: step.keep.pink, stars: step.keep.stars, blue: step.keep.blue, wins: step.keep.overlap?.map(id => catalog.races?.[id]?.name ?? String(id)),
    }, aptitude: step.unlocksAptitude, scenario: scenario?.name, actionable: auto.actionable || Boolean(step.modes.manual?.actionable),
    races: auto.agenda?.foregoneTrainingTurns, rental: deck.find(card => card.borrowed)?.name,
    start: auto.deck.mechanics?.start, upgrades, matchingDeck: observedDeck(account, scenario?.id, deck.map(card => card.id), step.trainee.id) };
  });
  return { status: chosen.status, first: steps[0].trainee, careers: chosen.careers, gain: chosen.gain, steps,
    beneficiaries: proposed.farm?.beneficiaries.map(row => ({ trainee: named(row.trainee), unlock: row.unlock, gain: row.gain, depth: row.depth })) };
}
