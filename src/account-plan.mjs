import { DISTANCES, GRADES, STYLES } from './catalog.mjs';
import { assessVeteran, skillFit } from './lineage.mjs';

const categories = [...DISTANCES.map(distance => ({ distance, surface: 'Turf' })), { distance: 'Mile', surface: 'Dirt' }];
const isA = grade => ['A', 'S'].includes(grade);
const keyOf = ({ surface, distance }) => surface + ' ' + distance;
const playDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());

export function accountOpportunity(account, variants, catalog, preferredStyle, today = playDate()) {
  const saved = account.runs.filter(run => run.selection === 'owned' && run.presence !== 'historical' && run.charaId && run.rating >= 1000);
  const threshold = catalog.parenting?.ssMin ?? 17500;
  const draft = categories.map(category => {
    const best = new Map();
    for (const run of saved) {
      if (!isA(run.aptitudes[category.surface]) || !isA(run.aptitudes[category.distance])) continue;
      const style = (isA(run.aptitudes[preferredStyle]) ? preferredStyle : STYLES.find(name => isA(run.aptitudes[name])));
      if (!style) continue;
      const target = { ...category, style, focus: 'Team Trials' };
      const evaluation = assessVeteran(run, target, catalog);
      const goodStats = evaluation.stats.filter(stat => stat.delta !== null && stat.delta >= 0).length;
      const relevant = evaluation.skills.filter(skill => skill.fit.value > 0).length;
      const score = Math.min(1.4, run.rating / threshold) * 55 + goodStats * 7 + Math.min(8, relevant) * 1.5 +
        (style === preferredStyle ? 4 : 0);
      if (!best.has(run.charaId) || best.get(run.charaId).score < score) best.set(run.charaId, { run, score, style });
    }
    return { ...category, candidates: [...best.values()].sort((a, b) => b.score - a.score), rosterSize: best.size };
  });
  const occupied = new Set();
  for (const row of [...draft].sort((a, b) => a.rosterSize - b.rosterSize)) {
    row.lineup = row.candidates.filter(({ run }) => !occupied.has(run.charaId)).slice(0, 3);
    for (const { run } of row.lineup) occupied.add(run.charaId);
  }
  const team = draft.map(row => {
    const adequate = row.lineup.filter(candidate => candidate.run.rating >= threshold).length;
    return {
      surface: row.surface, distance: row.distance, rosterSize: row.rosterSize, suitable: adequate,
      lineup: row.lineup.map(({ run, style }) => ({ name: run.name, variant: run.variant, rating: run.rating, style, charaId: run.charaId })),
      priority: (3 - adequate) * 30 + (3 - row.lineup.length) * 20 +
        (row.lineup.some(candidate => candidate.style === preferredStyle) ? 0 : 7) - (row.lineup.at(-1)?.score ?? 0) * 0.1,
    };
  });
  const targetFor = (category, focus) => {
    const assigned = new Set(team.filter(row => keyOf(row) !== keyOf(category)).flatMap(row => row.lineup.map(run => run.charaId)));
    const previous = new Set(category.lineup?.filter(run => run.rating >= threshold).map(run => run.charaId));
    const ranked = variants.flatMap(trainee => {
      const surfaceGrade = GRADES.indexOf(trainee.aptitudes[category.surface]);
      const distanceGrade = GRADES.indexOf(trainee.aptitudes[category.distance]);
      if (surfaceGrade < 5 || distanceGrade < 5) return [];
      const style = isA(trainee.aptitudes[preferredStyle]) ? preferredStyle : STYLES.find(name => isA(trainee.aptitudes[name]));
      if (!style) return [];
      const unique = catalog.skills[trainee.uniqueId];
      const fit = skillFit(unique, { ...category, style }, category.meters ? category : null);
      return [{ trainee, style,
        score: (surfaceGrade + distanceGrade) * 5 + (style === preferredStyle ? 6 : 0) +
          (focus === 'Champions Meeting' ? fit.value * 8 + (fit.evidence === 'course-window' ? 12 : 0) : 0) -
          (assigned.has(trainee.charaId) && focus === 'Team Trials' ? 22 : 0) - (previous.has(trainee.charaId) ? 12 : 0) }];
    }).sort((a, b) => b.score - a.score);
    if (!ranked.length) return null;
    const { trainee, style } = ranked[0];
    return { traineeId: trainee.id, style, surface: category.surface, distance: category.distance, focus };
  };
  const next = Object.values(catalog.events).filter(event => event.start && (event.end ? event.end >= today : event.start >= today) &&
    event.start <= new Date(Date.parse(today) + 14 * 86400000).toISOString().slice(0, 10))
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  const course = catalog.courses[next?.courseId];
  const cm = course ? targetFor(course, 'Champions Meeting') : null;
  const trials = [...team].sort((a, b) => b.priority - a.priority).map(row => targetFor(row, 'Team Trials')).filter(Boolean);
  const choice = cm ? { ...cm, eventId: next.id } : trials[0] ?? null;
  return { choice, alternative: cm ? trials[0] ?? null : trials[1] ?? null, team, threshold, scope: 'saved-veterans', upcoming: cm ? next : null };
}
