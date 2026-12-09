import { available } from './catalog.mjs';

export const scenarioNames = {
  1: 'The Beginning: URA Finale',
  2: 'Unity Cup: Shine On, Team Spirit!',
  3: 'Brighter Together: Our Grand Concert',
  4: 'Trackblazer: Start of the Climax',
  5: 'Grandmasters: Legacies Immortal',
};

export const parentingScenarios = {
  1: { sparkStats: ['Speed', 'Stamina'], source: 'https://gametora.com/umamusume/ura-finals', ssPreference: 0 },
  2: { sparkStats: ['Power', 'Wit'], source: 'https://gametora.com/umamusume/unity-cup', ssPreference: 1 },
  3: { sparkStats: ['Speed', 'Guts'], source: 'https://umamusu.wiki/Game%3AGrand_Live', ssPreference: 2,
    linked: { 10083: 5, 30052: 12 }, excluded: [30081] },
  4: { sparkStats: ['Stamina', 'Guts'], source: 'https://gametora.com/umamusume/trackblazer', raceBonusWeight: .55 },
  5: { sparkStats: ['Speed', 'Power'], source: 'https://gametora.com/umamusume/grand-masters', ssPreference: 3, linked: { 30137: 12 } },
};

const REFERENCE_SS_THRESHOLD = 17500;
const MINIMUM_COMPARABLE_SAMPLE = 8;

function sample(runs, minSS) {
  const scores = runs.map(run => run.rating).sort((a, b) => a - b);
  const count = scores.length;
  const reached = scores.filter(score => score >= minSS).length;
  return {
    count, reached, best: scores.at(-1) ?? null,
    median: count ? (scores[Math.floor((count - 1) / 2)] + scores[Math.ceil((count - 1) / 2)]) / 2 : null,
  };
}

export function scenarioEvidence(account, catalog, trainee = null) {
  const minSS = catalog.parenting?.ssMin ?? REFERENCE_SS_THRESHOLD;
  const scenarios = catalog.scenarios?.length ? catalog.scenarios : catalog.scenario ? [catalog.scenario] : [];
  const observed = account.runs.filter(run => run.selection === 'owned' && run.rating >= 1000 && run.scenarioId);
  const whiteStars = { underSS: [0, 0, 0], ssPlus: [0, 0, 0] };
  for (const run of observed) {
    const bucket = whiteStars[run.rating < minSS ? 'underSS' : 'ssPlus'];
    for (const spark of run.sparks) {
      if (['whiteSkill', 'whiteRace', 'whiteScenario'].includes(spark.kind) && [1, 2, 3].includes(spark.stars)) bucket[spark.stars - 1]++;
    }
  }
  const rows = scenarios.filter(scenario => available(scenario, catalog)).map(scenario => {
    const runs = observed.filter(run => run.scenarioId === scenario.id);
    return {
      ...scenario,
      account: sample(runs, minSS),
      trainee: trainee ? sample(runs.filter(run => run.cardId === (trainee.cardId ?? trainee.id)), minSS) : null,
    };
  });
  return {
    minSS, source: catalog.parenting?.ssMin ? 'master.mdb / single_mode_rank' : 'reference', rows,
    modeKnown: false, rosterOnly: true, whiteStars,
  };
}

function conservativeRate({ reached, count }) {
  const z = 1.96;
  const p = reached / count;
  return (p + z * z / (2 * count) - z * Math.sqrt((p * (1 - p) + z * z / (4 * count)) / count)) / (1 + z * z / count);
}

export function objectivesFor(trainee, catalog, scenario) {
  const cardId = trainee.cardId ?? trainee.id;
  const objectives = catalog.scenarioObjectives?.[scenario?.id];
  const already = objectives?.[cardId] ?? objectives?.[trainee.charaId];
  if (already) return already;
  if (scenario?.id !== catalog.scenario?.id) return null;
  return catalog.objectives[cardId] ?? catalog.objectives[trainee.charaId] ?? null;
}

export function chooseScenario(account, trainee, target, catalog, mode = null) {
  const evidence = scenarioEvidence(account, catalog, trainee);
  const supported = evidence.rows.filter(scenario => objectivesFor(trainee, catalog, scenario));
  const comparisons = mode ? evidence.rows.map(row => ({ id: row.id, name: row.name,
    supported: supported.some(scenario => scenario.id === row.id), sparkStats: parentingScenarios[row.id]?.sparkStats ?? [],
    source: parentingScenarios[row.id]?.source ?? null })) : null;
  const selected = supported.find(scenario => scenario.id === target.scenarioId);
  if (selected) return { scenario: selected, reason: 'selected', comparisons, ...evidence };
  const matching = supported.filter(scenario => scenario.trainee?.count >= MINIMUM_COMPARABLE_SAMPLE);
  const scope = matching.length >= 2 ? 'trainee' : 'account';
  const ranked = supported.filter(scenario => scenario[scope]?.count >= MINIMUM_COMPARABLE_SAMPLE)
    .sort((a, b) => conservativeRate(b[scope]) - conservativeRate(a[scope]) || b[scope].median - a[scope].median);
  const evidenceChoice = mode && supported.length > 1 && ranked.length < 2 ? null : ranked[0];
  const profiles = mode ? supported.filter(row => parentingScenarios[row.id]?.ssPreference != null).sort((a, b) =>
    parentingScenarios[b.id].ssPreference - parentingScenarios[a.id].ssPreference) : [];
  const scenario = evidenceChoice ?? profiles[0] ?? supported.find(candidate => candidate.id === catalog.scenario?.id) ?? supported[0] ?? null;
  return { scenario, reason: evidenceChoice ? scope : profiles.length > 1 ? 'parent-profile' : 'calendar', comparisons, ...evidence };
}
