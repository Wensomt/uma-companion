import { createHash } from 'node:crypto';
import { APTITUDES, DISTANCES, GRADES, STYLES, SURFACES, available, integer, round } from './catalog.mjs';
import { assessVeteran, comparePair, coverage, rankPairs, roleScores } from './lineage.mjs';
import { careerSetup, makeAgenda, selectAgenda, supportLevelCap } from './career.mjs';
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

const startA = (pair, aptitude) => ['A', 'S'].includes(pair.inherited.aptitudes[aptitude]);
const paired = (trainee, left, right, target, catalog) => ({ ...comparePair(trainee, left, right, target, catalog), left, right });
const farmingStat = target => ['Medium', 'Long'].includes(target.distance) ? 'Stamina' : 'Power';
const farmingSparks = (variant, pink, stars, target, catalog) => [projectSpark(pink, stars, catalog),
  { kind: 'blue', target: farmingStat(target), name: farmingStat(target), stars: 2, projected: true }, ...greenSpark(variant, catalog)];

function bestFarm(account, variants, pool, target, catalog, forced) {
  const pink = target.sparkTarget ?? target.distance;
  const shortlist = topDonors(pool, target, catalog, 'grandparent', 18);
  const slots = topDonors(pool, target, catalog, 'parent', 10);
  const recipients = variants.filter(variant => GRADES.indexOf(variant.aptitudes[target.style]) >= GRADES.indexOf('B') &&
    [target.surface, target.distance].every(aptitude => GRADES.indexOf(variant.aptitudes[aptitude]) >= GRADES.indexOf('C')))
    .map(variant => ({ variant, baseline: rankPairs(variant, shortlist, target, catalog, 1)[0] }));
  let best = null;
  for (const variant of forced ? [forced] : variants) {
    const pair = rankPairs(variant, forced ? pool : shortlist, target, catalog, 1, pink)[0];
    if (!pair) continue;
    const intendedWins = [...new Set([...pair.slots.slice(0, 2), ...slots].flatMap(run => run.raceEvidence.wins))];
    const { agenda, wins } = projectGoals(variant, pair, account, target, catalog, intendedWins);
    const projection = { ...node(variant, farmingSparks(variant, pink, target.minimumStars, target, catalog), pair, 1),
      raceEvidence: { status: 'projected', wins } };
    const beneficiaries = recipients.filter(({ variant: recipient }) => recipient.charaId !== variant.charaId)
      .flatMap(({ variant: recipient, baseline }) => {
        const proposals = slots.filter(mate => mate.charaId !== variant.charaId && mate.charaId !== recipient.charaId)
          .map(mate => paired(recipient, projection, mate, target, catalog)).filter(result => !result.errors.length)
          .sort((a, b) => Number(b.ready) - Number(a.ready) || b.score - a.score);
        const result = proposals[0];
        if (!result || (baseline?.ready && !result.ready)) return [];
        const unlock = result.ready && !baseline?.ready;
        const gain = baseline ? round(result.score - baseline.score) : null;
        const depth = result.ready && result.directDistanceStars >= 3 && (baseline?.directDistanceStars ?? 0) < 3;
        return unlock || depth || gain >= 1 ? [{ trainee: recipient, gain, unlock, depth }] : [];
      }).sort((a, b) => Number(b.unlock) - Number(a.unlock) || (b.gain ?? 0) - (a.gain ?? 0));
    const score = beneficiaries.reduce((sum, row) => sum + (row.unlock ? 12 : row.depth ? 5 : 0) + Math.max(0, Math.min(20, row.gain ?? 0)), 0) +
      pair.score * .15 + (agenda.available ? 8 : 0) - agenda.blocked.length * 4;
    const eligible = startA(pair, pink);
    if (!best || Number(eligible) > Number(best.eligible) || (eligible === best.eligible && score > best.score)) {
      best = { variant, pair, eligible, score, wins, beneficiaries: beneficiaries.slice(0, 5) };
    }
  }
  return best;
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
    const pairs = rankPairs(variant, donorPool, target, catalog, 3);
    for (const pair of pairs) {
      if (pair.inherited.aptitudes[target.distance] !== 'A') continue;
      const projection = node(variant, [projectSpark(target.distance, 3, catalog), ...greenSpark(variant, catalog)], pair, 1);
      const sharedWins = [...new Set(pair.slots.slice(0, 2).flatMap(run => run.raceEvidence.wins))];
      const { agenda, scenario } = selectAgenda(variant, pair.inherited, account, target, catalog, 'auto', 'parent', sharedWins);
      const choice = { ...scenario, prioritizeSS: agenda.prioritizeSS };
      for (const mate of mates) {
        const finalPair = comparePair(final, projection, mate, target, catalog);
        if (finalPair.errors.length || !finalPair.ready) continue;
        const setup = { ...finalPair, left: projection, right: mate };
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

function projectGoals(trainee, pair, account, target, catalog, desiredWins) {
  const { agenda } = selectAgenda(trainee, pair.inherited, account, target, catalog, 'auto', 'parent', desiredWins, desiredWins);
  return { agenda, wins: agenda.races.filter(row => row.race && !agenda.blocked.includes(row) && desiredWins.includes(row.race.id))
    .map(row => row.race.id) };
}

function donorProjects(final, variants, pool, account, target, catalog, goal) {
  const source = topDonors(pool, target, catalog, 'donor', 12);
  const candidates = variants.filter(row => row.charaId !== final.charaId)
    .sort((a, b) => GRADES.indexOf(b.aptitudes[goal]) - GRADES.indexOf(a.aptitudes[goal])).slice(0, 14);
  const pairs = candidates.map(trainee => ({ trainee, pair: rankPairs(trainee, source, target, catalog, 1, goal)[0] }))
    .filter(row => row.pair);
  const roleTarget = SURFACES.includes(goal) ? { ...target, surface: goal } : target;
  const desiredWins = [...new Set(source.flatMap(run => run.raceEvidence.wins))];
  const project = (trainee, pair, role, before = []) => {
    const wins = role === 'grandparent' ? projectGoals(trainee, pair, account, roleTarget, catalog, desiredWins).wins : [];
    const keep = { ...recipe(role, goal, 2, wins, [farmingStat(target)]), blueStars: 2 };
    const projection = node(trainee, farmingSparks(trainee, goal, keep.stars, target, catalog), pair, role);
    projection.raceEvidence.wins = wins;
    return { projection, before: [...before, { role, trainee, pair, keep, target: roleTarget }] };
  };
  const viable = row => startA(row.pair, goal) && projectGoals(row.trainee, row.pair, account, roleTarget, catalog, []).agenda.available;
  const baseline = pairs.filter(viable);
  const grandparents = baseline.map(({ trainee, pair }) => project(trainee, pair, 'grandparent'));
  const foundations = baseline.map(({ trainee, pair }) => project(trainee, pair, 'great-grandparent'));
  for (const { trainee, pair } of pairs) {
    const original = projectGoals(trainee, pair, account, roleTarget, catalog, []);
    let best;
    for (const first of foundations) {
      if (first.projection.charaId === trainee.charaId) continue;
      for (const mate of source.slice(0, 7)) {
        if ([trainee.charaId, first.projection.charaId].includes(mate.charaId)) continue;
        const supported = paired(trainee, first.projection, mate, roleTarget, catalog);
        if (supported.errors.length || !startA(supported, goal)) continue;
        const next = projectGoals(trainee, supported, account, roleTarget, catalog, []);
        if (!next.agenda.available || next.agenda.blocked.length > original.agenda.blocked.length) continue;
        const originalWins = new Set(original.agenda.optional.map(row => row.race.id));
        const opened = next.agenda.optional.filter(row => !originalWins.has(row.race.id) &&
          (GRADES.indexOf(pair.inherited.aptitudes[row.race.surface]) < GRADES.indexOf('B') ||
           GRADES.indexOf(pair.inherited.aptitudes[row.race.distance]) < GRADES.indexOf('B'))).map(row => row.race);
        if (startA(pair, goal) && !opened.length) continue;
        const score = supported.score + opened.length * 3 - next.agenda.blocked.length * 8;
        if (!best || score > best.score) best = { score, supported, first, opened,
          aptitude: startA(pair, goal) ? null : { name: goal, old: pair.inherited.aptitudes[goal], next: supported.inherited.aptitudes[goal] } };
      }
    }
    if (best) {
      const start = best.first.before[0];
      grandparents.push(project(trainee, best.supported, 'grandparent', [{ ...start, unlocked: best.opened, aptitude: best.aptitude }]));
    }
  }
  return grandparents;
}

function upgradeRoutes(final, current, variants, pool, account, target, catalog, borrow) {
  const existing = topDonors(pool, target, catalog, 'grandparent', 18).map(projection => ({ projection, before: [] }));
  const goals = new Set([target.distance, target.surface, 'Dirt']);
  if (!startA(current, target.style)) goals.add(target.style);
  const donors = [...existing, ...[...goals].flatMap(goal => donorProjects(final, variants, pool, account, target, catalog, goal))];
  const byKey = new Map(pool.map(row => [row.key, row]));
  const routes = new Map();
  for (const [side, parent] of [current.left, current.right].entries()) {
    const trainee = variants.find(row => row.id === parent.cardId);
    if (!trainee) continue;
    const originalPink = parent.sparks.find(spark => spark.kind === 'pink');
    const pink = originalPink?.target ?? target.distance;
    const before = parent.branch ?? [null, null];
    for (const [slot, old] of before.entries()) {
      const retainedMate = byKey.get(before[1 - slot]?.key);
      const mates = retainedMate ? [retainedMate] : existing.slice(0, 7).map(row => row.projection);
      for (const { projection: donor, before: preparation } of donors) {
        if (donor.key === old?.key || donor.charaId === parent.charaId) continue;
        const id = ['branch', 'new-grandparent', 'foundation'][preparation.length];
        for (const mate of mates) {
          if ([trainee.charaId, donor.charaId].includes(mate.charaId)) continue;
          const pair = paired(trainee, donor, mate, target, catalog);
          if (pair.errors.length || !startA(pair, pink)) continue;
          const otherParent = side ? current.left : current.right;
          const desiredWins = [...new Set([...parent.raceEvidence.wins, ...donor.raceEvidence.wins, ...mate.raceEvidence.wins, ...otherParent.raceEvidence.wins])];
          const plannedWins = projectGoals(trainee, pair, account, target, catalog, desiredWins);
          if (!plannedWins.agenda.available) continue;
          const retain = parent.sparks.filter(spark => spark.kind !== 'unknown');
          const factors = retain.length ? retain : farmingSparks(trainee, pink, 2, target, catalog);
          const replacement = { ...node(trainee, factors, pair, 1), raceEvidence: { status: 'projected', wins: plannedWins.wins } };
          const projectedPair = paired(final, side ? current.left : replacement, side ? replacement : current.right, target, catalog);
          const gain = round(projectedPair.score - current.score);
          if (projectedPair.errors.length || !projectedPair.ready || (current.ready && gain < 1 + preparation.length * 2)) continue;
          const score = gain - plannedWins.agenda.blocked.length * 8;
          const list = routes.get(id) ?? [];
          list.push({ score, id, pair, projectedPair, gain, preparation, trainee, parent, donor, old, slot,
            pink, originalPink, retain, wins: plannedWins.wins });
          list.sort((a, b) => b.score - a.score);
          routes.set(id, list.slice(0, 3));
        }
      }
    }
  }
  return [...routes.values()].flatMap(options => {
    for (const route of options) {
      const { id, projectedPair, gain, preparation, parent, donor, old, slot, pink, originalPink, retain, wins } = route;
      const improvement = { gain, parent, current: old, donor, slot: slot + 1, g1: projectedPair.relation.g1Points - current.relation.g1Points,
        white: round(projectedPair.breakdown.white - current.breakdown.white), green: round(projectedPair.breakdown.green - current.breakdown.green),
        distanceStars: projectedPair.inherited.pink[target.distance] ?? 0 };
      const required = [...preparation, { role: 'rebuild-parent', trainee: route.trainee, pair: route.pair, target,
        keep: { ...recipe('rebuild-parent', pink, originalPink?.stars ?? 2, wins), retain } },
      { role: 'final', trainee: final, pair: projectedPair, target, keep: recipe('final', null, null) }];
      const finalSlots = projectedPair.slots.map(row => row?.key);
      const steps = required.map((entry, i) => {
        const action = step(entry.role, entry.trainee, entry.pair, entry.keep, account, entry.target, catalog, borrow);
        action.unlocked = entry.unlocked;
        action.unlocksAptitude = entry.aptitude;
        if (i < required.length - 1) action.fallsAway = missingFrom(entry.pair.slots.slice(entry.role === 'rebuild-parent' ? 2 : 0), finalSlots)
          .filter(row => !row.stillElsewhere);
        return action;
      });
      if (steps.some(action => !action.modes.auto.actionable && !action.modes.manual.actionable)) continue;
      return [{ id, status: steps[0].role, steps, careers: steps.length, projectedPair, gain, upgrade: improvement }];
    }
    return [];
  }).sort((a, b) => b.gain / (b.careers - 1) - a.gain / (a.careers - 1));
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
    parentingFocus: input.parentingFocus === 'affinity' ? 'affinity' : 'ss',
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
  const pool = account.runs.filter(run => run.selection === 'owned' && run.presence !== 'historical' &&
    available(catalog.characters[run.cardId], catalog));
  const explicit = variants.find(variant => variant.id === target.traineeId);
  const farm = target.purpose === 'parent' ? bestFarm(account, variants, pool, target, catalog, explicit) : null;
  const defaultVariant = variants.filter(variant => variant.aptitudes[target.style] === 'A').sort((a, b) =>
    GRADES.indexOf(b.aptitudes[target.surface]) + GRADES.indexOf(b.aptitudes[target.distance]) -
    GRADES.indexOf(a.aptitudes[target.surface]) - GRADES.indexOf(a.aptitudes[target.distance]))[0];
  const trainee = explicit ?? farm?.variant ?? defaultVariant ?? variants[0];
  if (!trainee) return { status: 'no-trainee', target, variants, overview };
  target.traineeId = trainee.id;
  const borrowId = integer(input.borrowId);
  const level = integer(input.borrowLevel);
  const limitBreak = integer(input.borrowLB);
  const cap = supportLevelCap(catalog.supports[borrowId], limitBreak, catalog);
  const borrow = !input.borrowId || input.borrowId === 'auto' ? 'auto' : available(catalog.supports[borrowId], catalog) &&
    limitBreak !== null && limitBreak >= 0 && limitBreak <= 4 && level >= 1 && level <= cap ? { id: borrowId, level, limitBreak } : null;
  const compare = rankPairs(trainee, pool, target, catalog, 2, target.purpose === 'parent' ? target.sparkTarget ?? target.distance : null);
  const coverageRows = coverage(trainee, pool, target.style, catalog);
  const donors = topDonors(pool, target, catalog, 'donor', 5).map(run => ({ run, scores: roleScores(run, target, catalog) }));
  const result = { target, trainee, coverage: coverageRows, compare, donors, borrow, poolSize: pool.length, overview };
  if (!compare.length) return { ...result, status: 'no-pair' };
  if (target.purpose === 'parent') {
    const pink = target.sparkTarget ?? target.distance;
    return { ...result, status: 'parent-farming', careers: 1, steps: [
      step('parent', trainee, farm?.pair ?? compare[0], { ...recipe('parent', pink, target.minimumStars, farm?.wins ?? [], [farmingStat(target)]), blueStars: 2 },
        account, target, catalog, borrow),
    ], alternative: compare[1] ? { careers: 1, pair: compare[1] } : null,
    farm: { automatic: !explicit, beneficiaries: farm?.beneficiaries ?? [] }, sparkEligibleAtStart: startA(farm?.pair ?? compare[0], pink) };
  }
  const thinDirectBranch = coverageRows.find(row => row.surface === target.surface && row.distance === target.distance)?.directReady === 0;
  const considerUpgrade = compare[0].ready && thinDirectBranch;
  const parent = compare[0].ready && !considerUpgrade ? null : bestParentProject(trainee, variants, pool, target, catalog, account);
  if (compare[0].ready && (!parent || target.focus === 'Champions Meeting' || parent.setup.score < compare[0].score - 4)) {
    const routes = upgradeRoutes(trainee, compare[0], variants, pool, account, target, catalog, borrow);
    const [improvement] = routes;
    const upgrade = parent ? {
      careers: 2, pair: parent.setup,
      step: step('parent', parent.variant, parent.pair, recipe('parent', target.distance, 3), account, target, catalog, borrow),
    } : null;
    const steps = [step('final', trainee, compare[0], recipe('final', null, null), account, target, catalog, borrow)];
    return { ...result, status: 'final', steps,
      preferredRoute: target.purpose === 'target' && improvement && improvement.gain >= 3 + (improvement.careers - 2) * 2 ? improvement.id : null,
      branchUpgrade: improvement?.upgrade ?? null, routes,
      alternative: upgrade ?? (compare[1] ? { careers: 1, pair: compare[1] } : null), careers: 1 };
  }
  if (!parent) {
    const [best, ...routes] = upgradeRoutes(trainee, compare[0], variants, pool, account, target, catalog, borrow);
    if (best) return { ...result, status: best.status, steps: best.steps, careers: best.careers,
      projectedPair: best.projectedPair, branchUpgrade: best.upgrade, routes,
      alternative: { careers: 1, pair: compare[0] } };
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
  const selected = requested ?? suggested ?? routes.find(route => route.id === plan.preferredRoute) ?? routes[0];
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
