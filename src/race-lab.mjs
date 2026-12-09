import { access, readFile, readdir } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { available } from './catalog.mjs';
import { worker } from './simulation.mjs';

const revision = '80b54cacf174b54ff6f7ca27ee7f88b5856c0bd1';
const strategies = { 'Front Runner': 'Nige', 'Pace Chaser': 'Senkou', 'Late Surger': 'Sasi', 'End Closer': 'Oikomi', Runaway: 'Oonige' };
const stats = { Speed: 'speed', Stamina: 'stamina', Power: 'power', Guts: 'guts', Wit: 'wisdom' };
const environments = {
  season: ['Spring', 'Summer', 'Autumn', 'Winter'],
  weather: ['Sunny', 'Cloudy', 'Rainy', 'Snowy'],
  groundCondition: ['Good', 'Yielding', 'Soft', 'Heavy'],
};
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const validGrade = value => typeof value === 'string' && /^[A-GS]$/.test(value);
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const rounded = value => Number(value.toFixed(5));
const fullName = run => run.name + (run.variant ? ' [' + run.variant + ']' : '');
export const debuffSkills = engine => [201021, 201161, 201441, 200831, 200861, 200891, 200921]
  .filter(id => engine.skillData[id]).map(id => ({ skillId: String(id), level: 1, isUnique: false }));

export async function loadRaceEngine(directory, external) {
  const folder = join(directory, 'globalsim');
  const file = external ?? join(folder, process.platform === 'win32' ? 'race_engine_rs_v2.exe' : 'race_engine_rs_v2');
  if (!isAbsolute(file) || await access(file).then(() => false, () => true)) return null;
  const source = resolve(process.env.UMA_GLOBALSIM_SOURCE ?? join(folder, 'GlobalSim-' + revision));
  try {
    const [version, settings, courseData, skillData, geometries] = await Promise.all([
      readFile(join(source, 'VERSION'), 'utf8'), json(join(source, 'examples', 'v77-settings.json')),
      json(join(source, 'data', 'course_data.json')), json(join(source, 'data', 'v70-skill-data.json')),
      readdir(join(source, 'data', 'course_geometry')),
    ]);
    return { file, source, courseData, skillData, version: version.trim(), settings,
      geometry: new Set(geometries.filter(name => /^\d+\.json$/.test(name)).map(name => Number(name.slice(0, -5)))) };
  } catch {
    return { file };
  }
}

export function raceCourses(engine, catalog) {
  return Object.values(catalog.courses).filter(course => engine?.geometry?.has(course.id) &&
    engine.courseData[course.id]?.distance === course.meters);
}

function scenariosFor(course, conditions, courses, engine) {
  const same = courses.filter(row => row.id !== course.id && row.distance === course.distance &&
    row.surface === course.surface && row.trackId !== course.trackId);
  const alternatives = same.sort((a, b) => Math.abs(a.meters - course.meters) - Math.abs(b.meters - course.meters) || a.id - b.id);
  const alternate = alternatives.find(row => engine.courseData[row.id].turn !== engine.courseData[course.id].turn) ?? alternatives[0];
  const wet = ['Soft', 'Heavy'].includes(conditions.groundCondition);
  const contrasting = { season: conditions.season === 'Summer' ? 'Winter' : 'Summer',
    weather: wet ? 'Sunny' : 'Rainy', groundCondition: wet ? 'Good' : 'Soft' };
  return [{ course, ...conditions }, ...(alternate ? [{ course: alternate, ...conditions }] : []),
    { course, ...contrasting }];
}

function competitiveField(course, level, engine) {
  const distanceStamina = { Sprint: 510, Mile: 730, Medium: 960, Long: 1290 }[course.distance];
  const intensity = { Strong: 1.12, Casual: 0.85 }[level] ?? 1;
  return Array.from({ length: 8 }, (_, index) => {
    const debuffer = level === 'Debuff' && index >= 6;
    const strategy = Object.values(strategies)[index % 4];
    const variation = index < 4 ? -0.035 : 0.035;
    const scale = value => Math.round(value * (intensity + variation));
    return {
      speed: scale(debuffer ? 1100 : 1450), stamina: scale(distanceStamina), power: scale(1150), guts: scale(840),
      wisdom: scale(debuffer ? 1480 : 1050),
      strategy, distanceAptitude: 'A', surfaceAptitude: 'A', strategyAptitude: 'A',
      teamId: Math.ceil((index + 1) / 3), gateIndex: index + 1, skills: debuffer ? debuffSkills(engine) : [],
    };
  });
}

function shapeRunner(run, course, style, skills) {
  const statValues = Object.fromEntries(Object.entries(stats).map(([field, key]) => [key, run.stats?.[field]]));
  const strategy = strategies[style];
  const distanceAptitude = run.aptitudes?.[course.distance];
  const surfaceAptitude = run.aptitudes?.[course.surface];
  const strategyAptitude = run.aptitudes?.[style === 'Runaway' ? 'Front Runner' : style];
  if (Object.values(statValues).some(value => !Number.isInteger(value) || value < 1 || value > 3000) ||
      ![distanceAptitude, surfaceAptitude, strategyAptitude].every(validGrade)) throw new Error('Missing veteran stats or aptitudes for this race.');
  return { ...statValues, strategy, distanceAptitude, surfaceAptitude, strategyAptitude, skills,
    charaId: run.charaId ?? 0, gateIndex: 0, mood: 0 };
}

function usableSkills(run, engine, catalog) {
  const ownUnique = catalog.characters[run.cardId]?.uniqueId;
  const skills = [];
  const omitted = [];
  for (const skill of new Map(run.skills.map(skill => [skill.id, skill])).values()) {
    const skillId = String(skill.id);
    if (!available(catalog.skills[skill.id], catalog) || !Object.hasOwn(engine.skillData, skillId)) {
      omitted.push({ id: skill.id, name: skill.name });
    } else {
      skills.push({ skillId, level: Math.min(10, Math.max(1, skill.level ?? 1)), isUnique: skill.id === ownUnique });
    }
  }
  return { skills, omitted };
}

function rosterField(field, player, account, course, engine, catalog) {
  const benchmark = competitiveField(course, field, engine);
  const rivals = [];
  if (field === 'Roster') {
    const seen = new Set([player.charaId]);
    for (const run of [...account.runs].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))) {
      const style = Object.keys(strategies).find(key => key !== 'Runaway' && /^[SA]$/.test(run.aptitudes?.[key]));
      if (!run.charaId || seen.has(run.charaId) || !style ||
          ![course.distance, course.surface].every(key => /^[SAB]$/.test(run.aptitudes?.[key])) ||
          Object.keys(stats).some(key => !Number.isInteger(run.stats?.[key]) || run.stats[key] < 1 || run.stats[key] > 3000)) continue;
      const { skills, omitted } = usableSkills(run, engine, catalog);
      const horse = shapeRunner(run, course, style, skills);
      const index = rivals.length;
      rivals.push({ name: '#' + (index + 2) + ' · ' + fullName(run), cardId: run.cardId, synthetic: false, omitted: omitted.length,
        horse: { ...horse, teamId: Math.ceil((index + 1) / 3), gateIndex: index + 1 } });
      seen.add(run.charaId);
      if (rivals.length === 8) break;
    }
  }
  return rivals.concat(benchmark.slice(rivals.length).map((horse, index) => ({
    name: '#' + (index + rivals.length + 2) + ' · ' + Object.keys(strategies).find(style => strategies[style] === horse.strategy),
    horse, synthetic: true, omitted: 0,
  })));
}

function sample(row) {
  const horse = row.results?.[0];
  return { seconds: horse?.finishTimeRaw, rank: Number.isInteger(horse?.finishOrder) ? horse.finishOrder + 1 : null,
    events: (row.skillEvents ?? []).filter(event => event.horseIndex === 0 && Number.isFinite(event.t)) };
}

function pairedImpact(before, after, skill) {
  const times = before.map(row => row.events.filter(event => Number(event.skillId) === Number(skill)).map(event => event.t));
  const pairs = before.flatMap((base, i) => {
    const without = after[i];
    if (!Number.isFinite(base.seconds) || !Number.isFinite(without?.seconds) || base.rank === null || without.rank === null) return [];
    return [{ gain: without.seconds - base.seconds, rank: without.rank - base.rank, activated: Boolean(times[i].length),
      win: Number(base.rank === 1) - Number(without.rank === 1) }];
  });
  const cohort = activated => {
    const rows = pairs.filter(row => row.activated === activated);
    return { count: rows.length, gains: rows.length ? rounded(mean(rows.map(row => row.gain))) : null,
      rankGain: rows.length ? rounded(mean(rows.map(row => row.rank))) : null };
  };
  const gains = pairs.map(row => row.gain);
  return {
    paired: pairs.length, activated: times.filter(row => row.length).length, tested: before.length,
    gains: gains.length ? rounded(mean(gains)) : null, faster: gains.filter(value => value > 0.00001).length,
    slower: gains.filter(value => value < -0.00001).length,
    rankGain: pairs.length ? rounded(mean(pairs.map(row => row.rank))) : null,
    winGain: pairs.reduce((sum, row) => sum + row.win, 0),
    triggered: cohort(true), missed: cohort(false),
    activations: times.flat(),
  };
}

async function replayTrack(engine, course) {
  const { animation } = await json(join(engine.source, 'data', 'course_geometry', course.id + '.json'));
  const { x, z } = animation;
  return x.flatMap((point, index) => index % 4 === 0 || index === x.length - 1 ?
    [[index * course.meters / (x.length - 1), rounded(point), rounded(z[index])]] : []);
}

function readReplay(row, track, runners, catalog) {
  const names = runners.map(runner => runner.name);
  if (!row?.frames?.length || row.results?.length !== names.length) throw new Error('GlobalSim did not produce a replay.');
  return {
    track, names, portraits: runners.map(runner => runner.cardId ?? null),
    frames: row.frames.map(frame => [frame.t, frame.horses.map(horse =>
      [horse.pos, horse.lane, horse.speed, horse.hp, horse.blockFrontHorseIndex])]),
    results: row.results.map((horse, index) => ({ index, rank: horse.finishOrder + 1, seconds: horse.finishTimeRaw })),
    events: (row.skillEvents ?? []).filter(event => Number.isInteger(event.horseIndex) &&
      event.horseIndex >= 0 && event.horseIndex < names.length && Number.isFinite(event.t))
      .sort((a, b) => a.t - b.t).map(event => ({
        t: event.t, runner: event.horseIndex,
        skill: catalog.skills[event.skillId]?.name ?? (event.skillId === 'kakari' ? 'Rushed' : 'Skill #' + event.skillId),
        icon: catalog.skills[event.skillId]?.iconId ?? null,
        duration: Number.isFinite(event.duration) && event.duration > 0 ? event.duration : null,
        unique: Boolean(event.isUnique),
      })),
  };
}

export async function simulateVeteran(engine, input, account, catalog, runEngine = worker) {
  if (!engine?.settings) throw new Error('GlobalSim v77 and its matching data are required for Race Lab.');
  const run = account.runs.find(row => row.key === input.key);
  const courses = raceCourses(engine, catalog);
  const course = courses.find(row => row.id === Number(input.courseId));
  const count = Number(input.count ?? 12);
  const seed = Number(input.seed ?? 100);
  const field = input.field ?? 'Standard';
  const style = input.style ?? 'Front Runner';
  if (!run || !course || ![8, 12, 24].includes(count) || !Number.isSafeInteger(seed) || seed < 0 ||
      seed + count > 2147483647 || !Object.hasOwn(strategies, style) || !['Casual', 'Standard', 'Strong', 'Roster', 'Debuff'].includes(field)) {
    throw new Error('Choose a valid veteran, course, race style and seed.');
  }
  const weather = Object.fromEntries(Object.entries(environments).map(([key, options]) => {
    const value = input[key] ?? options[0];
    if (!options.includes(value)) throw new Error('Invalid race conditions.');
    return [key, value];
  }));
  const names = new Map(run.skills.map(skill => [String(skill.id), skill.name]));
  const { skills, omitted } = usableSkills(run, engine, catalog);
  if (style === 'Runaway' && !skills.some(skill => /^Runaway$/i.test(names.get(skill.skillId) ?? ''))) {
    throw new Error('This veteran needs Runaway to race in that style.');
  }
  const tested = skills.filter(skill => style !== 'Runaway' || !/^Runaway$/i.test(names.get(skill.skillId) ?? ''));
  if (tested.length > 64) throw new Error('GlobalSim supports up to 64 tested skills per veteran.');
  const seeds = Array.from({ length: count }, (_, index) => seed + index);
  const scenarios = scenariosFor(course, weather, courses, engine);
  const rivals = rosterField(field, run, account, course, engine, catalog);
  const jobs = [];
  const reports = scenarios.map(({ course: map, ...conditions }) => {
    const player = shapeRunner(run, map, style, skills);
    const race = { ...engine.settings, ...conditions, courseId: map.id, skillData: engine.skillData,
      horses: [player, ...rivals.map(row => row.horse)], playerHorseIndex: 0 };
    const offset = jobs.length * count;
    const batch = { ...race, seeds, threads: 2, omitFrames: true, retainAllFrames: false };
    jobs.push(batch, ...tested.map(({ skillId }) => ({ ...batch, horses: [
      { ...player, skills: skills.filter(skill => skill.skillId !== skillId) }, ...race.horses.slice(1),
    ] })));
    return { map, conditions, offset, race };
  });
  const replayOffset = jobs.length * count;
  jobs.push({ ...reports[0].race, seed, omitFrames: false });
  const [results, track] = await Promise.all([
    runEngine(engine.file, jobs, (row, index) => index === replayOffset ? row : sample(row), 180000),
    replayTrack(engine, course),
  ]);
  if (results.length !== replayOffset + 1 || results.slice(0, replayOffset).some(row => !Number.isFinite(row.seconds) || row.rank === null)) {
    throw new Error('GlobalSim did not complete all race samples.');
  }
  const summary = reports.map(({ map, conditions, offset }) => {
    const baseline = results.slice(offset, offset + count);
    return { course: map, ...conditions, wins: baseline.filter(row => row.rank === 1).length,
      averageRank: rounded(mean(baseline.map(row => row.rank))), averageTime: rounded(mean(baseline.map(row => row.seconds))),
      skills: tested.map(({ skillId }, index) => ({ id: skillId, name: names.get(skillId), icon: catalog.skills[skillId]?.iconId,
        ...pairedImpact(baseline, results.slice(offset + (index + 1) * count, offset + (index + 2) * count), skillId) })) };
  });
  const skillSummary = tested.map(({ skillId }) => {
    const all = summary.map(row => row.skills.find(skill => skill.id === skillId));
    return { id: skillId, name: names.get(skillId), meanGain: rounded(mean(all.map(row => row.gains))),
      activationScenarios: all.filter(row => row.activated).length, scenarioCount: all.length };
  }).sort((a, b) => b.meanGain - a.meanGain);
  const synthetic = rivals.filter(row => row.synthetic).length;
  const rivalOmissions = rivals.reduce((sum, row) => sum + row.omitted, 0);
  return { version: engine.version, count, seed, field, style, summary, omitted, skillSummary, synthetic, rivalOmissions,
    comparison: reports[0].race,
    replay: readReplay(results.at(-1), track, [{ name: fullName(run), cardId: run.cardId }, ...rivals], catalog) };
}
