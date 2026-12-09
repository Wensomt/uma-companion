import { DISTANCES, GRADES, STATS, STYLES, SURFACES, available, round } from './catalog.mjs';

export function activeSlots(left, right) {
  return [left, right, ...(left.branch ?? [null, null]), ...(right.branch ?? [null, null])];
}

export function conflicts(trainee, left, right) {
  const problems = [];
  if ([left, right].some(parent => !parent.charaId || parent.charaId === trainee.charaId)) problems.push('trainee-parent');
  if (left.charaId === right.charaId) problems.push('duplicate-parents');
  for (const parent of [left, right]) {
    const [a, b] = parent.branch ?? [];
    if (parent.charaId === a?.charaId || parent.charaId === b?.charaId ||
        (a?.charaId && a.charaId === b?.charaId)) problems.push('duplicate-within-branch');
  }
  return [...new Set(problems)];
}

function relation(catalog, ids) {
  if (new Set(ids).size < ids.length) return 0;
  const groups = ids.map(id => catalog.relations.members[id]);
  if (groups.some(group => !Array.isArray(group))) return null;
  return [...new Set(groups[0])].reduce((sum, group) =>
    sum + (groups.every(member => member.includes(group)) ? (catalog.relations.points[group] ?? 0) : 0), 0);
}

export function affinity(trainee, slots, catalog) {
  const members = [trainee, ...slots];
  const baseLinks = [[0, 1], [0, 2], [1, 2], [0, 1, 3], [0, 1, 4], [0, 2, 5], [0, 2, 6]];
  const raceLinks = [[1, 2], [1, 3], [1, 4], [2, 5], [2, 6]];
  const base = baseLinks.map(link => ({
    link,
    points: link.every(i => members[i]?.charaId) ? relation(catalog, link.map(i => members[i].charaId)) : null,
  }));
  const g1 = raceLinks.map(([a, b]) => {
    const first = members[a]?.raceEvidence;
    const second = members[b]?.raceEvidence;
    const wins = (first?.wins ?? []).filter(race => second?.wins.includes(race));
    return {
      link: [a, b], races: wins, points: wins.length * catalog.g1Points,
      incomplete: first?.status !== 'known' || second?.status !== 'known',
    };
  });
  const basePoints = base.reduce((sum, link) => sum + (link.points ?? 0), 0);
  const g1Points = g1.reduce((sum, link) => sum + link.points, 0);
  const tier = (catalog.parenting?.tiers ?? []).find(row => basePoints + g1Points >= row.lower &&
    basePoints + g1Points <= row.upper);
  return {
    base, g1,
    basePoints,
    baseIncomplete: base.some(link => link.points === null),
    g1Points,
    g1Incomplete: g1.some(link => link.incomplete),
    tierModel: tier ? ['—', '△', '○', '◎'][tier.rank] ?? null : null,
  };
}

export function inheritance(trainee, slots, catalog = null) {
  const pink = {};
  const blue = {};
  const inspiration = [];
  const startHints = [];
  for (const [slot, node] of slots.entries()) {
    for (const spark of node?.sparks ?? []) {
      const { kind, target, stars } = spark;
      if (!Number.isInteger(stars) || stars < 1 || stars > 3) continue;
      if (kind === 'pink' && target) pink[target] = (pink[target] ?? 0) + stars;
      if (kind === 'blue' && target) {
        const side = slot < 2 ? 0 : 1;
        const startBonus = catalog?.parenting?.blue?.[side] ?? (side === 0 ? [0, 5, 12, 21] : [0, 4, 9, 16]);
        blue[target] = (blue[target] ?? 0) + startBonus[stars];
      }
      if (kind === 'green' && slot < 2) startHints.push({ ...spark, slot });
      if (kind !== 'unknown') inspiration.push({ ...spark, slot });
    }
  }
  const aptitudes = Object.fromEntries(Object.entries(trainee.aptitudes ?? {}).map(([name, grade]) => {
    const step = GRADES.indexOf(grade);
    const stars = pink[name] ?? 0;
    const row = catalog?.parenting?.pink?.find(rule => stars >= rule.lower && stars <= rule.upper);
    const raise = row?.points ?? (stars ? Math.min(4, Math.floor((stars - 1) / 3) + 1) : 0);
    return [name, step > 0 ? GRADES[Math.max(step, Math.min(7, step + raise))] : null];
  }));
  return { pink, blue, aptitudes, startHints, inspiration };
}

export function skillFit(skill, target, course) {
  if (!skill) return { value: 0, evidence: 'unknown' };
  const condition = skill.fit;
  if (!condition) return { value: 0, evidence: 'unknown' };
  for (const key of ['style', 'surface', 'distance']) {
    if (condition[key]?.length && !condition[key].includes(target[key])) return { value: 0, evidence: 'incompatible' };
  }
  if (condition.courseIds?.length) {
    if (!course) return { value: 0, evidence: 'unknown' };
    if (!condition.courseIds.includes(course.id)) return { value: 0, evidence: 'incompatible' };
  }
  if (condition.activation) {
    const span = course?.windows?.[condition.activation];
    if (!span) return { value: 0, evidence: 'unknown' };
    const lateStart = course.meters * 2 / 3;
    if (span[1] < lateStart || span[0] > lateStart + 120) return { value: 0.3, evidence: 'late-or-early' };
  }
  return { value: condition.value ?? 1, evidence: condition.activation ? 'course-window' : 'target-tags' };
}

function sparkFit(spark, target, course, catalog) {
  const original = catalog.skills[spark.skillId];
  if (!available(original, catalog)) return { fit: skillFit(null, target, course), testedId: null };
  if (spark.kind !== 'green') return { fit: skillFit(original, target, course), testedId: original.id };
  const inherited = catalog.skills[original.inheritedId];
  const candidate = inherited ?? (original.inheritedFit && { ...original, fit: original.inheritedFit });
  const fit = skillFit(candidate, target, course);
  const testedId = original.inheritedId ?? inherited?.id ?? null;
  const measured = testedId && catalog.skillEvidence?.[target.courseId + '/' + target.style + '/' + testedId];
  const effect = inherited?.primaryEffect;
  if (measured && measured.samples >= 16 && measured.activation?.[0] >= 3) {
    const adjusted = Number.isFinite(measured.standardError) ? measured.gain - measured.standardError :
      measured.gain * (0.5 + 0.5 * measured.activation[0] / measured.samples);
    const scale = Math.min(1.7, Math.max(0, adjusted / 0.18));
    return { testedId, effect, fit: { value: scale, evidence: 'simulated-inherited', measured } };
  }
  return { testedId, effect, fit };
}

const statWeight = (stat, target) => stat === 'Stamina' && ['Medium', 'Long'].includes(target.distance) ? 1.4 :
  ['Speed', 'Power', 'Wit'].includes(stat) ? 1 : 0.6;

export function comparePair(trainee, left, right, target, catalog) {
  const errors = conflicts(trainee, left, right);
  const slots = activeSlots(left, right);
  const relation = affinity(trainee, slots, catalog);
  const inherited = inheritance(trainee, slots, catalog);
  const course = catalog.courses[target.courseId];
  const skillRows = inherited.inspiration.flatMap(spark => {
    if (!['green', 'whiteSkill'].includes(spark.kind)) return [];
    return [{ ...spark, ...sparkFit(spark, target, course, catalog) }];
  });
  const blue = Object.entries(inherited.blue).reduce((sum, [name, value]) => sum + value * statWeight(name, target), 0);
  const pink = (inherited.pink[target.distance] ?? 0) * 2.4 + (inherited.pink[target.surface] ?? 0) * 1.3 +
    (inherited.pink[target.style] ?? 0) * 0.55;
  const white = skillRows.filter(spark => spark.kind === 'whiteSkill')
    .reduce((sum, spark) => sum + spark.stars * spark.fit.value * (target.focus === 'Team Trials' ? 1.3 : 1), 0);
  const greenSkills = new Map();
  for (const spark of skillRows.filter(spark => spark.kind === 'green')) {
    const key = spark.testedId ?? spark.skillId;
    const value = spark.fit.value * (spark.slot < 2 ? 5 : 1);
    greenSkills.set(key, Math.max(greenSkills.get(key) ?? 0, value));
  }
  const green = [...greenSkills.values()].reduce((sum, points) => sum + points, 0) * (target.focus === 'Champions Meeting' ? 1.3 : 1);
  const score = round(relation.basePoints * 0.2 + relation.g1Points * 0.35 + blue * 0.08 + pink + white + green);
  const distanceQuality = (inherited.pink[target.distance] ?? 0) >= 3;
  const directDistanceStars = slots.slice(0, 2).flatMap(slot => slot.sparks)
    .filter(spark => spark.kind === 'pink' && spark.target === target.distance).reduce((sum, spark) => sum + spark.stars, 0);
  const start = inherited.aptitudes;
  const ready = distanceQuality && [target.distance, target.surface, target.style].every(name => ['A', 'S'].includes(start[name]));
  return { slots, errors, relation, inherited, skillRows, breakdown: { blue: round(blue), pink: round(pink), white: round(white), green: round(green) },
    score, ready, distanceQuality, directDistanceStars,
    incomplete: relation.baseIncomplete || relation.g1Incomplete || slots.some(slot => !slot?.factorsKnown) };
}

export function listPairs(trainee, pool, visit) {
  const candidates = pool.filter(run => run.charaId && run.charaId !== trainee.charaId);
  for (const [i, left] of candidates.entries()) {
    for (let j = i + 1; j < candidates.length; j++) {
      const right = candidates[j];
      if (left.charaId === right.charaId) continue;
      visit(left, right);
    }
  }
}

export function rankPairs(trainee, pool, target, catalog, count = 2, pinkGoal = null) {
  const results = [];
  listPairs(trainee, pool, (left, right) => {
    const pair = comparePair(trainee, left, right, target, catalog);
    if (pair.errors.length) return;
    results.push({ ...pair, left, right });
    const priority = result => pinkGoal ? GRADES.indexOf(result.inherited.aptitudes[pinkGoal]) : Number(result.ready);
    results.sort((a, b) => priority(b) - priority(a) || b.score - a.score ||
      ((b.left.rating ?? 0) + (b.right.rating ?? 0)) - ((a.left.rating ?? 0) + (a.right.rating ?? 0)) ||
      a.left.key.localeCompare(b.left.key) || a.right.key.localeCompare(b.right.key));
    if (results.length > count) results.pop();
  });
  return results;
}

export function roleScores(run, target, catalog) {
  const sparkStars = (kind, name) => run.sparks.filter(s => s.kind === kind && (name === undefined || s.target === name))
    .reduce((sum, s) => sum + s.stars, 0);
  const distance = sparkStars('pink', target.distance);
  const dirt = sparkStars('pink', 'Dirt');
  const wins = run.raceEvidence.wins.length;
  const relevantWhite = run.sparks.filter(s => s.kind === 'whiteSkill')
    .reduce((sum, spark) => sum + spark.stars * skillFit(catalog.skills[spark.skillId], target, catalog.courses[target.courseId]).value, 0);
  const unique = run.sparks.filter(s => s.kind === 'green')
    .reduce((sum, spark) => sum + sparkFit(spark, target, catalog.courses[target.courseId], catalog).fit.value, 0);
  const blue = sparkStars('blue');
  return {
    parent: round(distance * 4 + sparkStars('pink', target.surface) + blue + relevantWhite * 2 + unique * 5 + wins * 0.25),
    grandparent: round(distance * 2 + dirt * 1.6 + blue * 1.2 + relevantWhite * 2.5 + wins * 1.4 + unique),
    donor: round(dirt * 4 + distance * 1.7 + wins * 2 + blue * 0.5 + relevantWhite * 0.4),
    distance, dirt, wins,
  };
}

export function coverage(trainee, pool, style, catalog) {
  const combinations = SURFACES.flatMap(surface => DISTANCES.map(distance => ({
    surface, distance, style, deployable: 0, directReady: 0, maximumDistanceStars: 0, incomplete: false,
  })));
  listPairs(trainee, pool, (left, right) => {
    if (conflicts(trainee, left, right).length) return;
    const slots = activeSlots(left, right);
    const tree = inheritance(trainee, slots, catalog);
    for (const row of combinations) {
      const stars = tree.pink[row.distance] ?? 0;
      row.maximumDistanceStars = Math.max(row.maximumDistanceStars, stars);
      if (stars >= 3 && [row.style, row.surface, row.distance].every(key => ['A', 'S'].includes(tree.aptitudes[key]))) {
        row.deployable++;
        const direct = [left, right].flatMap(parent => parent.sparks).filter(spark => spark.kind === 'pink' && spark.target === row.distance);
        if (direct.reduce((sum, spark) => sum + spark.stars, 0) >= 3) row.directReady++;
      }
      row.incomplete ||= slots.some(slot => !slot?.factorsKnown);
    }
  });
  return combinations;
}

export function assessVeteran(run, target, catalog) {
  const targets = {
    Speed: 1100, Stamina: ({ Sprint: 450, Mile: 600, Medium: 800, Long: 1050 })[target.distance],
    Power: 850, Guts: 450, Wit: 750,
  };
  const stats = STATS.map(name => ({
    name, observed: run.stats[name], benchmark: targets[name],
    delta: run.stats[name] === null ? null : run.stats[name] - targets[name],
  }));
  const aptitudes = [...SURFACES, ...DISTANCES, ...STYLES].filter(name => [target.surface, target.distance, target.style].includes(name))
    .map(name => ({ name, grade: run.aptitudes[name] }));
  const skills = run.skills.map(skill => ({ ...skill, fit: skillFit(catalog.skills[skill.id], target, catalog.courses[target.courseId]) }));
  return { stats, aptitudes, skills };
}
