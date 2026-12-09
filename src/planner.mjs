import { createHash } from 'node:crypto';
import { APTITUDES, DISTANCES, GRADES, STYLES, SURFACES, available, integer, round } from './catalog.mjs';
import { assessVeteran, comparePair, coverage, rankPairs, roleScores } from './lineage.mjs';
import { careerSetup, makeAgenda } from './career.mjs';
import { chooseScenario } from './scenario.mjs';
import { accountOpportunity } from './account-plan.mjs';

const emptyRaceEvidence = () => ({ status: 'projected', wins: [] });
const node = (variant, factors, pair, ordinal) => ({
  ...variant, cardId: variant.id, key: 'future-' + ordinal + '-' + variant.id, rating: null,
  sparks: factors, branch: pair.slots.slice(0, 2), raceEvidence: emptyRaceEvidence(), factorsKnown: false, projected: true,
});
const projectSpark = (target, stars, catalog) => {
  const definition = Object.values(catalog.factors).find(spark => spark.kind === 'pink' && spark.target === target);
  return { ...definition, kind: 'pink', target, stars, name: definition?.name ?? target, projected: true };
};
const greenSpark = (variant, catalog) => {
  const spark = catalog.factors[variant.id];
  return spark?.kind === 'green' && variant.rarity >= 3 ? [{ ...spark, stars: 1, projected: true }] : [];
};
const missingFrom = (donors, retained) => donors.filter(Boolean).map(node => ({
  name: node.name, variant: node.variant, sparks: node.sparks.map(spark => ({ name: spark.name, stars: spark.stars })),
  wins: node.raceEvidence.wins, stillElsewhere: retained.includes(node.key),
}));

export function eligibleTrainees(account, catalog) {
  const proof = account.characters === null ? [...new Set(account.runs.filter(run => run.selection === 'owned').map(run => run.cardId))]
    .map(id => ({ id, rarity: null, provisional: true })) : account.characters;
  return proof.filter(card => available(catalog.characters[card.id], catalog)).map(card => {
    const variant = catalog.characters[card.id];
    return { ...variant, rarity: card.rarity ?? variant.rarity, provisional: Boolean(card.provisional) };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.variant.localeCompare(b.variant));
}

function step(role, trainee, pair, keep, account, target, catalog, borrow) {
  return {
    role, trainee, parents: [pair.left, pair.right], inherited: pair.inherited, keep,
    target,
    modes: careerSetup(trainee, pair, account, target, catalog, borrow, role, keep.overlap),
    projected: pair.slots.some(slot => slot?.projected),
  };
}

function recipe(role, pink, stars, overlap = [], blue = []) {
  return { role, pink, stars, overlap, blue, idealStars: pink ? 3 : null };
}

const topDonors = (pool, target, catalog, role, count) => pool.map(run => ({ run, score: roleScores(run, target, catalog)[role] }))
  .sort((a, b) => b.score - a.score).slice(0, count).map(entry => entry.run);

function bestParentProject(final, variants, pool, target, catalog, account) {
  const donorPool = topDonors(pool, target, catalog, 'grandparent', 18);
  const mates = topDonors(pool, target, catalog, 'parent', 18).filter(run => run.charaId !== final.charaId);
  let best = null;
  for (const variant of variants.filter(v => v.charaId !== final.charaId)) {
    const possible = GRADES.indexOf(variant.aptitudes[target.distance]) + 4 >= GRADES.indexOf('A');
    if (!possible) continue;
    const scenario = chooseScenario(account, variant, target, catalog);
    const choice = { ...scenario, prioritizeSS: scenario.reason !== 'calendar' };
    const pairs = rankPairs(variant, donorPool, target, catalog, 3);
    for (const pair of pairs) {
      if (pair.inherited.aptitudes[target.distance] !== 'A') continue;
      const projection = node(variant, [projectSpark(target.distance, 3, catalog), ...greenSpark(variant, catalog)], pair, 1);
      for (const mate of mates) {
        const finalPair = comparePair(final, projection, mate, target, catalog);
        if (finalPair.errors.length || !finalPair.ready) continue;
        const setup = { ...finalPair, left: projection, right: mate };
        const sharedWins = [...new Set(pair.slots.slice(0, 2).flatMap(run => run.raceEvidence.wins))];
        const agenda = makeAgenda(variant, pair.inherited, catalog, target, 'auto', sharedWins, choice);
        const score = finalPair.score + pair.score * 0.1 + (agenda.potentialSharedG1.length * 1.2) - agenda.blocked.length * 8;
        if (!best || score > best.score) best = { variant, pair, projection, setup, score, agenda, choice };
      }
    }
  }
  return best;
}

function bestGrandparentProject(final, variants, pool, target, catalog, parent) {
  const source = topDonors(pool, target, catalog, 'donor', 12);
  const root = parent.variant;
  const current = parent.pair;
  const priorDirt = current.inherited.aptitudes.Dirt;
  if (!priorDirt || GRADES.indexOf(priorDirt) >= GRADES.indexOf('B')) return null;
  let best = null;
  for (const variant of variants) {
    if (variant.charaId === root.charaId || GRADES.indexOf(variant.aptitudes.Dirt) < GRADES.indexOf('C')) continue;
    const donorTarget = { ...target, surface: 'Dirt' };
    for (const donorPair of rankPairs(variant, source, donorTarget, catalog, 2)) {
      if (donorPair.inherited.aptitudes.Dirt !== 'A') continue;
      const projected = node(variant, [projectSpark('Dirt', 3, catalog)], donorPair, 2);
      for (const mate of [current.left, current.right]) {
        const candidate = comparePair(root, projected, mate, target, catalog);
        if (candidate.errors.length || candidate.inherited.aptitudes[target.distance] !== 'A') continue;
        const pair = { ...candidate, left: projected, right: mate };
        const updatedParent = node(root, parent.projection.sparks, pair, 1);
        const updatedFinal = comparePair(final, updatedParent, parent.setup.right, target, catalog);
        if (updatedFinal.errors.length || !updatedFinal.ready) continue;
        const shared = [...new Set([...mate.raceEvidence.wins, ...parent.setup.right.raceEvidence.wins])];
        const agenda = makeAgenda(root, pair.inherited, catalog, target, 'auto', shared, parent.choice);
        const dirtGain = agenda.optional.filter(row => row.race.surface === 'Dirt')
          .filter(row => !parent.agenda.optional.some(other => other.race.id === row.race.id));
        if (!dirtGain.length) continue;
        const score = updatedFinal.score - parent.setup.score + dirtGain.length * 2.5;
        if (!best || score > best.score) best = { variant, donorPair, projected, pair, updatedParent,
          updatedFinal: { ...updatedFinal, left: updatedParent, right: parent.setup.right }, dirtGain, score };
      }
    }
  }
  return best;
}

function branchUpgrade(trainee, pair, pool, target, catalog) {
  const donors = topDonors(pool, target, catalog, 'grandparent', 18);
  let best;
  for (const [side, parent] of [pair.left, pair.right].entries()) {
    for (const [slot, current] of (parent.branch ?? [null, null]).entries()) {
      for (const donor of donors) {
        if (donor.key === current?.key || donor.charaId === parent.charaId) continue;
        const branch = [...(parent.branch ?? [null, null])];
        branch[slot] = donor;
        const projected = { ...parent, branch };
        const comparison = comparePair(trainee, side ? pair.left : projected, side ? projected : pair.right, target, catalog);
        const gain = round(comparison.score - pair.score);
        if (comparison.errors.length || !comparison.ready || gain < 1 || (best && gain <= best.gain)) continue;
        best = { gain, side, parent, current, donor, slot: slot + 1, g1: comparison.relation.g1Points - pair.relation.g1Points,
          white: round(comparison.breakdown.white - pair.breakdown.white), green: round(comparison.breakdown.green - pair.breakdown.green),
          distanceStars: comparison.inherited.pink[target.distance] ?? 0 };
      }
    }
  }
  return best ?? null;
}

function upgradeRoutes(final, current, branch, foundation, variants, pool, account, target, catalog, borrow) {
  if (!branch) return [];
  const rebuilding = variants.find(variant => variant.id === branch.parent.cardId);
  if (!rebuilding) return [];
  const parents = branch.parent.branch.map(parent => pool.find(run => run.key === parent?.key));
  const keepRun = run => {
    const pink = run.sparks.find(spark => spark.kind === 'pink');
    return { ...recipe('rebuild-parent', pink?.target ?? target.distance, pink?.stars ?? 3),
      retain: run.sparks, overlap: run.raceEvidence.wins };
  };
  const branchKeep = keepRun(branch.parent);
  const finalKeep = recipe('final', null, null);
  const prepare = (donor, firstSteps = []) => {
    const rebuildParents = parents.map((parent, i) => i + 1 === branch.slot ? donor : parent);
    if (rebuildParents.some(parent => !parent)) return null;
    const [left, right] = rebuildParents;
    const pair = { ...comparePair(rebuilding, left, right, target, catalog), left, right };
    if (pair.errors.length) return null;
    const projected = { ...node(rebuilding, branch.parent.sparks, pair, 1), raceEvidence: {
      status: 'projected', wins: branch.parent.raceEvidence.wins,
    } };
    const finalLeft = branch.side ? current.left : projected;
    const finalRight = branch.side ? projected : current.right;
    const projectedPair = { ...comparePair(final, finalLeft, finalRight, target, catalog), left: finalLeft, right: finalRight };
    if (projectedPair.errors.length || !projectedPair.ready) return null;
    const rebuild = step('rebuild-parent', rebuilding, pair, branchKeep, account, target, catalog, borrow);
    if (!rebuild.modes.auto.actionable && !rebuild.modes.manual.actionable) return null;
    rebuild.fallsAway = missingFrom(pair.slots.slice(2), projectedPair.slots.map(slot => slot?.key));
    const finish = step('final', final, projectedPair, finalKeep, account, target, catalog, borrow);
    if (!finish.modes.auto.actionable && !finish.modes.manual.actionable) return null;
    const steps = [...firstSteps, rebuild, finish];
    return { id: firstSteps.length ? 'foundation' : 'branch', status: firstSteps.length ? 'great-grandparent' : 'rebuild-parent',
      steps, projectedPair, careers: steps.length, gain: round(projectedPair.score - current.score), upgrade: branch };
  };
  const direct = prepare(branch.donor);
  if (!foundation) return [direct].filter(Boolean);
  const [left, right] = foundation.ggp;
  const pair = { ...comparePair(foundation.trainee, left, right, target, catalog), left, right };
  const keep = keepRun(branch.donor);
  const first = step('great-grandparent', foundation.trainee, pair, keep, account, target, catalog, borrow);
  if (!first.modes.auto.actionable && !first.modes.manual.actionable) return [direct].filter(Boolean);
  const rebuiltDonor = { ...node(foundation.trainee, branch.donor.sparks, pair, 2), raceEvidence: {
    status: 'projected', wins: branch.donor.raceEvidence.wins,
  } };
  first.fallsAway = missingFrom(pair.slots.slice(0, 2), []);
  return [direct, prepare(rebuiltDonor, [first])].filter(Boolean);
}

function foundationUpgrade(branch, variants, pool, target, catalog) {
  if (!branch) return null;
  const trainee = variants.find(row => row.id === branch.donor.cardId);
  if (!trainee) return null;
  const candidates = topDonors(pool, target, catalog, 'donor', 16);
  const options = rankPairs(trainee, candidates, target, catalog, 3, target.distance);
  const pair = options.find(row => ['A', 'S'].includes(row.inherited.aptitudes[target.distance]) &&
    ['A', 'S'].includes(row.inherited.aptitudes[target.surface]));
  if (!pair) return null;
  const g1 = pair.relation.g1.filter(link => link.link.includes(1) || link.link.includes(2))
    .reduce((sum, link) => sum + link.races.length, 0);
  const keep = [target.distance, ...(['Medium', 'Long'].includes(target.distance) ? ['Stamina'] : ['Speed'])];
  return { trainee, ggp: [pair.left, pair.right], g1, keep, careers: 3,
    parent: branch.parent, current: branch.current, projected: true, startingAptitudes: pair.inherited.aptitudes };
}

export function normalizeTarget(input, catalog) {
  const event = catalog.events[integer(input.eventId)];
  const forecast = !event ? catalog.future?.cm.find(row => row.id === integer(input.forecastId)) : null;
  const course = catalog.courses[event?.courseId ?? forecast?.race?.courseId ?? integer(input.courseId)];
  return {
    traineeId: integer(input.traineeId),
    style: STYLES.includes(input.style) ? input.style : 'Front Runner',
    surface: course?.surface ?? (SURFACES.includes(input.surface) ? input.surface : 'Turf'),
    distance: course?.distance ?? (DISTANCES.includes(input.distance) ? input.distance : 'Sprint'),
    focus: event ? 'Champions Meeting' : input.focus === 'Champions Meeting' ? input.focus : 'Team Trials',
    courseId: course?.id ?? null,
    scenarioId: integer(input.scenarioId),
    purpose: ['account', 'parent'].includes(input.purpose) ? input.purpose : 'target',
    sparkTarget: APTITUDES.includes(input.sparkTarget) ? input.sparkTarget : null,
    minimumStars: [1, 2, 3].includes(integer(input.minimumStars)) ? integer(input.minimumStars) : 2,
    event: event ?? null,
    forecast: forecast ?? null,
    prioritySkillId: available(catalog.skills[integer(input.prioritySkillId)], catalog) ? integer(input.prioritySkillId) : null,
  };
}

export function recommend(account, input, catalog) {
  let target = normalizeTarget(input, catalog);
  const variants = eligibleTrainees(account, catalog);
  const overview = target.purpose === 'account' ? accountOpportunity(account, variants, catalog, target.style) : null;
  if (overview?.choice) target = normalizeTarget({ ...input, eventId: null, courseId: null, traineeId: null, ...overview.choice }, catalog);
  const defaultVariant = variants.filter(variant => variant.aptitudes[target.style] === 'A').sort((a, b) =>
    GRADES.indexOf(b.aptitudes[target.surface]) + GRADES.indexOf(b.aptitudes[target.distance]) -
    GRADES.indexOf(a.aptitudes[target.surface]) - GRADES.indexOf(a.aptitudes[target.distance]))[0];
  const trainee = variants.find(variant => variant.id === target.traineeId) ?? defaultVariant ?? variants[0];
  if (!trainee) return { status: 'no-trainee', target, variants, overview };
  target.traineeId = trainee.id;
  const pool = account.runs.filter(run => run.selection === 'owned' && run.presence !== 'historical' &&
    available(catalog.characters[run.cardId], catalog));
  const borrowId = integer(input.borrowId);
  const level = integer(input.borrowLevel);
  const limitBreak = integer(input.borrowLB);
  const cap = ({ 1: 20, 2: 25, 3: 30 })[catalog.supports[borrowId]?.rarity] + 5 * limitBreak;
  const borrow = available(catalog.supports[borrowId], catalog) && limitBreak >= 0 && limitBreak <= 4 && level >= 1 && level <= cap ?
    { id: borrowId, level, limitBreak } : null;
  const compare = rankPairs(trainee, pool, target, catalog, 2, target.purpose === 'parent' ? target.sparkTarget ?? target.distance : null);
  const coverageRows = coverage(trainee, pool, target.style, catalog);
  const donors = topDonors(pool, target, catalog, 'donor', 5).map(run => ({ run, scores: roleScores(run, target, catalog) }));
  const result = { target, trainee, coverage: coverageRows, compare, donors, borrow, poolSize: pool.length, overview };
  if (!compare.length) return { ...result, status: 'no-pair' };
  if (target.purpose === 'parent') {
    const pink = target.sparkTarget ?? target.distance;
    return { ...result, status: 'parent-farming', careers: 1, steps: [
      step('parent', trainee, compare[0], recipe('parent', pink, target.minimumStars, [], ['Speed', 'Power', 'Stamina']),
        account, target, catalog, borrow),
    ], alternative: compare[1] ? { careers: 1, pair: compare[1] } : null,
    sparkEligibleAtStart: ['A', 'S'].includes(compare[0].inherited.aptitudes[pink]) };
  }
  const thinDirectBranch = coverageRows.find(row => row.surface === target.surface && row.distance === target.distance)?.directReady === 0;
  const considerUpgrade = compare[0].ready && thinDirectBranch;
  const parent = compare[0].ready && !considerUpgrade ? null : bestParentProject(trainee, variants, pool, target, catalog, account);
  if (compare[0].ready && (!parent || target.focus === 'Champions Meeting' || parent.setup.score < compare[0].score - 4)) {
    const branch = branchUpgrade(trainee, compare[0], pool, target, catalog);
    const foundation = foundationUpgrade(branch, variants, pool, target, catalog);
    const upgrade = parent ? {
      careers: 2, pair: parent.setup,
      step: step('parent', parent.variant, parent.pair, recipe('parent', target.distance, 3), account, target, catalog, borrow),
    } : null;
    const steps = [step('final', trainee, compare[0], recipe('final', null, null), account, target, catalog, borrow)];
    return { ...result, status: 'final', steps,
      branchUpgrade: branch, foundationUpgrade: foundation,
      routes: target.purpose === 'account' ? upgradeRoutes(trainee, compare[0], branch, foundation, variants, pool, account, target, catalog, borrow) : [],
      alternative: upgrade ?? (compare[1] ? { careers: 1, pair: compare[1] } : null), careers: 1 };
  }
  if (!parent) {
    const dirtTop = donors[0]?.run;
    return { ...result, status: 'blocked', missing: target.distance, candidateDonor: dirtTop ?? null };
  }
  const grandparent = bestGrandparentProject(trainee, variants, pool, target, catalog, parent);
  const route = grandparent && grandparent.score >= 6 ? grandparent : null;
  const chosen = route?.pair ?? parent.pair;
  const finalPair = route?.updatedFinal ?? parent.setup;
  const keepPlan = {
    ...recipe('parent', target.distance, 3, parent.agenda.potentialSharedG1, ['Speed', 'Power', 'Stamina']),
    white: target.prioritySkillId ? catalog.skills[target.prioritySkillId]?.name : null,
  };
  const steps = [];
  if (route) {
    steps.push(step('grandparent', route.variant, route.donorPair, recipe('grandparent', 'Dirt', 3),
      account, { ...target, surface: 'Dirt' }, catalog, borrow));
    steps[0].unlocked = route.dirtGain.map(row => row.race);
    steps[0].fallsAway = missingFrom(route.donorPair.slots.slice(0, 2), finalPair.slots.filter(Boolean).map(run => run.key));
  }
  const parentStep = step('parent', parent.variant, chosen, keepPlan, account, target, catalog, borrow);
  parentStep.fallsAway = missingFrom(chosen.slots.slice(2), finalPair.slots.filter(Boolean).map(run => run.key));
  parentStep.donors = chosen.slots.slice(0, 2).map(run => ({ run, scores: roleScores(run, target, catalog) }));
  steps.push(parentStep, step('final', trainee, finalPair, recipe('final', null, null), account, target, catalog, borrow));
  return {
    ...result, status: route ? 'grandparent' : 'parent', steps, careers: steps.length, projectedPair: finalPair, thinDirectBranch,
    alternative: route ? { careers: 2, pair: parent.setup, dirtGain: route.dirtGain.length } :
      { careers: 1, pair: compare[0] },
  };
}

export function specificPair(account, traineeId, leftKey, rightKey, target, catalog) {
  const trainee = eligibleTrainees(account, catalog).find(row => row.id === traineeId);
  const left = account.runs.find(run => run.key === leftKey);
  const right = account.runs.find(run => run.key === rightKey);
  if (!trainee || !left || !right || [left, right].some(run => run.presence === 'historical')) return null;
  return { ...comparePair(trainee, left, right, target, catalog), left, right };
}

export function decisionRoutes(plan) {
  if (!plan.steps?.length) return [];
  return [{ id: 'next', status: plan.status, steps: plan.steps, careers: plan.careers,
    projectedPair: plan.projectedPair ?? plan.compare?.[0] }, ...(plan.routes ?? [])];
}

export function decisionKey(plan) {
  const steps = decisionRoutes(plan).map(route => [route.id, route.steps.map(step => [step.trainee.id,
    step.parents.map(parent => parent.key), step.modes.auto.agenda?.scenario?.id,
    step.modes.auto.deck.cards.map(card => [card.id, card.level, card.limitBreak])])]);
  return createHash('sha256').update(JSON.stringify([plan.revision, plan.target, steps])).digest('hex').slice(0, 20);
}

export function applyDecision(plan, advice, preference) {
  const routes = decisionRoutes(plan);
  if (!routes.length) return plan;
  const valid = plan.target.purpose === 'account' && advice?.context === decisionKey(plan) ? advice : null;
  const requested = routes.find(route => route.id === preference);
  const suggested = routes.find(route => route.id === valid?.selected.id);
  const selected = requested ?? suggested ?? routes[0];
  const alternative = routes.find(route => route.id !== selected.id);
  return { ...plan, routes: routes.map(({ id, status, steps, careers, gain }) => ({ id, status, first: steps[0].trainee, careers, gain })),
    status: selected.status, steps: selected.steps, careers: selected.careers, projectedPair: selected.projectedPair,
    alternative: alternative ? { careers: alternative.careers, pair: alternative.projectedPair, step: alternative.steps[0] } : plan.alternative,
    selection: { id: selected.id, source: requested ? 'owner' : suggested ? 'model' : 'engine',
      at: suggested && !requested ? valid.at : null, reason: suggested && !requested ? valid.reason : null, upgrade: selected.upgrade } };
}

export function veteranEvaluation(account, key, target, catalog) {
  const run = account.runs.find(run => run.key === key);
  return run ? { run, ...assessVeteran(run, target, catalog) } : null;
}
