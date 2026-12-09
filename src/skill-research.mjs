import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { STYLES } from './catalog.mjs';
import { debuffSkills, raceCourses } from './race-lab.mjs';
import { worker } from './simulation.mjs';

const strategies = ['Nige', 'Senkou', 'Sasi', 'Oikomi'];
const seeds = Array.from({ length: 16 }, (_, index) => 74000 + index);
const mean = rows => rows.reduce((sum, value) => sum + value, 0) / rows.length;

function reference(course, strategy, field, engine) {
  const stamina = { Sprint: 580, Mile: 780, Medium: 1010, Long: 1370 }[course.distance];
  return Array.from({ length: 9 }, (_, i) => {
    const debuffer = field.startsWith('debuff') && i >= 7;
    return { speed: debuffer ? 1100 : 1510 + (i % 3) * 32, stamina, power: 1170 + i * 7,
      guts: 860, wisdom: debuffer ? 1480 : 1090, strategy: i ? strategies[(i - 1) % 4] : strategy,
      distanceAptitude: 'A', surfaceAptitude: 'A', strategyAptitude: 'A', teamId: Math.ceil(i / 3), gateIndex: i,
      skills: debuffer ? debuffSkills(engine) : [] };
  });
}

function cases(catalog, course, style, skills) {
  const options = raceCourses(catalog.engine, catalog.rules);
  const selected = options.find(row => row.id === course);
  if (!selected || !STYLES.includes(style) || skills.some(id => !catalog.engine.skillData[id] || !catalog.rules.skills[id])) {
    throw new Error('Choose a supported Global course, style and skills.');
  }
  return selected;
}

async function experiment(engine, course, style, field, groups, background = [], run = worker) {
  const strategy = strategies[STYLES.indexOf(style)];
  const referenceHorses = reference(course, strategy, field, engine);
  const wet = field.endsWith('-wet');
  const jobs = groups.map(skills => ({
    ...engine.settings, courseId: course.id, skillData: engine.skillData, season: wet ? 'Summer' : 'Spring', weather: wet ? 'Rainy' : 'Sunny',
    groundCondition: wet ? 'Soft' : 'Good', horses: [{ ...referenceHorses[0],
      skills: [...background, ...skills].map(id => ({ skillId: String(id), level: 1, isUnique: engine.skillData[id].rarity === 5 })),
    }, ...referenceHorses.slice(1)], playerHorseIndex: 0, seeds, threads: 2, omitFrames: true, retainAllFrames: false,
  }));
  const rows = await run(engine.file, jobs, row => ({
    finish: row.results?.[0]?.finishTimeRaw,
    activations: (row.skillEvents ?? []).filter(event => event.horseIndex === 0).map(event => String(event.skillId)),
  }), 30000);
  if (rows.length !== jobs.length * seeds.length || rows.some(row => !Number.isFinite(row.finish))) {
    throw new Error('GlobalSim did not complete the reference study.');
  }
  return groups.map((group, i) => {
    const matches = rows.slice(i * seeds.length, (i + 1) * seeds.length);
    const differences = matches.map((row, seed) => rows[seed].finish - row.finish);
    const gain = mean(differences);
    const standardError = Math.sqrt(differences.reduce((sum, value) => sum + (value - gain) ** 2, 0) / (seeds.length * (seeds.length - 1)));
    return { samples: seeds.length, gain, standardError,
      activation: group.map(id => matches.filter(row => row.activations.includes(String(id))).length) };
  });
}

export function skillResearch(directory, engine, run = worker) {
  if (!engine?.settings) return null;
  const db = new DatabaseSync(join(directory, 'skill-research.sqlite'));
  db.exec(`CREATE TABLE IF NOT EXISTS measurements (
    version TEXT NOT NULL, course INTEGER NOT NULL, style TEXT NOT NULL, field TEXT NOT NULL,
    skills TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(version, course, style, field, skills)
  )`);
  const engineVersion = engine.version + '/' + engine.settings.dataSignature;
  let version = engineVersion;
  let build = null;
  db.exec('CREATE TABLE IF NOT EXISTS research_config (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const defaultBuild = db.prepare('SELECT value FROM research_config WHERE key=?');
  const recordBuild = db.prepare('INSERT OR IGNORE INTO research_config VALUES(?,?)');
  const find = db.prepare('SELECT result FROM measurements WHERE version=? AND course=? AND style=? AND field=? AND skills=?');
  const add = db.prepare('INSERT OR REPLACE INTO measurements VALUES(?,?,?,?,?,?)');
  const total = db.prepare('SELECT COUNT(*) AS count FROM measurements WHERE version=?');
  const singles = db.prepare("SELECT course, style, skills, result FROM measurements WHERE version=? AND field='reference' AND instr(skills, ',')=0");
  let busy = false;
  let closed = false;
  let known = total.get(version).count;
  let rankRevision = 0;
  let tried = 0;
  const evidence = () => Object.fromEntries(singles.all(version).map(row =>
    [row.course + '/' + row.style + '/' + row.skills, JSON.parse(row.result)]));
  const write = (course, style, field, skillIds, result, measuredVersion) => {
    if (closed) return;
    const key = skillIds.join(',');
    const previous = find.get(measuredVersion, course.id, style, field, key);
    const metadata = { seeds, engine: measuredVersion, formula: 1 };
    const data = JSON.stringify({ ...result, metadata });
    const old = previous && JSON.parse(previous.result);
    if (measuredVersion === version) {
      known += Number(!previous);
      if (field === 'reference' && skillIds.length === 1 && (old?.gain !== result.gain ||
          old?.activation?.[0] !== result.activation?.[0] || old?.standardError !== result.standardError)) rankRevision++;
    }
    add.run(measuredVersion, course.id, style, field, key, data);
  };
  const service = {
    evidence, info: () => ({ cases: known, seeds: seeds.length, busy, version: engine.version, rankRevision }),
    selectBuild(next) {
      if (!next || next === build) return;
      recordBuild.run(engineVersion, next);
      version = defaultBuild.get(engineVersion).value === next ? engineVersion : engineVersion + '/steam-' + next;
      build = next;
      known = total.get(version).count;
      rankRevision++;
    },
    universe(catalog) {
      return {
        courses: raceCourses(engine, catalog),
        skills: Object.keys(engine.skillData).map(Number).filter(id => catalog.skills[id]),
        engines: engine.version,
      };
    },
    async single(catalog, input) {
      const measuredVersion = version;
      const ids = [...new Set(input.ids)].filter(Number.isSafeInteger);
      if (!ids.length || ids.length > 6) throw new Error('Choose one to six measured skills.');
      const field = ['debuff', 'reference-wet', 'debuff-wet'].includes(input.field) ? input.field : 'reference';
      const course = cases({ engine, rules: catalog }, input.courseId, input.style, ids);
      const output = await experiment(engine, course, input.style, field, [[], ...ids.map(id => [id])], [], run);
      ids.forEach((id, i) => write(course, input.style, field, [id], output[i + 1], measuredVersion));
      return { course: course.name, style: input.style, field, samples: seeds.length,
        singles: ids.map((id, i) => ({ id, name: catalog.skills[id].name, ...output[i + 1] })) };
    },
    async sweep(catalog, raw) {
      if (busy || closed) return false;
      const measuredVersion = version;
      const covered = raceCourses(engine, catalog);
      if (!covered.length) return false;
      if (known >= 10 && covered.some(course => course.id === 10504) && [200012, 201601].every(id => catalog.skills[id] && engine.skillData[id])) {
        const field = ['reference', 'debuff'].find(mode => !find.get(version, 10504, 'Front Runner', mode + '/greens', '200012,201601'));
        if (field) {
          busy = true;
          try { await service.synergy(catalog, { a: 200012, b: 201601, style: 'Front Runner', courseId: 10504, field, background: 'greens' }); }
          finally { busy = false; }
          return true;
        }
      }
      const anchors = [...new Set([10504, ...Object.values(catalog.events).filter(event => event.start >= catalog.asOf)
        .sort((a, b) => a.start.localeCompare(b.start)).map(event => event.courseId),
      ...['Turf', 'Dirt'].flatMap(surface => ['Sprint', 'Mile', 'Medium', 'Long'].map(distance =>
        covered.find(row => row.surface === surface && row.distance === distance)?.id))])]
        .map(id => covered.find(course => course.id === id)).filter(Boolean);
      const ownedCardIds = new Set((raw.runs ?? []).map(run => run.cardId));
      const originals = Object.values(catalog.characters).filter(card => ownedCardIds.has(card.id));
      const ids = [...new Set([900201, ...originals.map(card => catalog.skills[card.uniqueId]?.inheritedId),
        ...Object.keys(engine.skillData).map(Number)])].filter(id => catalog.skills[id] && engine.skillData[id]);
      if (!ids.length || !anchors.length) return false;
      let next;
      const size = anchors.length * STYLES.length * 2 * ids.length;
      for (let i = 0; i < size; i++) {
        const index = tried++ % size;
        const cursor = Math.floor(index / 2);
        const field = index % 2 ? 'debuff' : 'reference';
        const contextCount = anchors.length * STYLES.length;
        const context = cursor % contextCount;
        const style = STYLES[context % STYLES.length];
        const course = anchors[Math.floor(context / STYLES.length)];
        const offset = Math.floor(cursor / contextCount);
        if (find.get(version, course.id, style, field, String(ids[offset]))) continue;
        const batch = ids.slice(offset, offset + 5).filter(id => !find.get(version, course.id, style, field, String(id)));
        next = { course, style, field, batch };
        break;
      }
      if (!next) return false;
      busy = true;
      try {
        const { course, style, field, batch } = next;
        const output = await experiment(engine, course, style, field, [[], ...batch.map(id => [id])], [], run);
        batch.forEach((id, i) => write(course, style, field, [id], output[i + 1], measuredVersion));
        return true;
      } finally { busy = false; }
    },
    async synergy(catalog, input) {
      const measuredVersion = version;
      const ids = [input.a, input.b].map(Number).sort((a, b) => a - b);
      const field = ['debuff', 'reference-wet', 'debuff-wet'].includes(input.field) ? input.field : 'reference';
      if (ids[0] === ids[1]) throw new Error('Choose two different skills.');
      const course = cases({ engine, rules: catalog }, Number(input.courseId), input.style, ids);
      const style = input.style;
      const greens = input.background === 'greens' && !field.endsWith('-wet');
      const setup = greens ? field + '/greens' : field;
      const savvy = [201522, 201532, 201542, 201552][STYLES.indexOf(style)];
      const excluded = new Set(ids.flatMap(id => [Math.trunc(id / 10)]));
      const background = greens ? [200172, savvy, 200154, 200132].filter(id => !excluded.has(Math.trunc(id / 10)) &&
        engine.skillData[id] && catalog.skills[id] && (id !== 200132 || course.meters % 400 === 0)).slice(0, 2) : [];
      const cached = find.get(version, course.id, style, setup, ids.join(','));
      if (cached) return JSON.parse(cached.result);
      const [, a, b, both] = await experiment(engine, course, style, field, [[], [ids[0]], [ids[1]], ids], background, run);
      const result = { course: course.name, style, field, samples: both.samples, skills: ids.map(id => catalog.skills[id].name),
        a, b, both, background: background.map(id => catalog.skills[id].name), synergy: both.gain - a.gain - b.gain };
      write(course, style, setup, [ids[0]], a, measuredVersion);
      write(course, style, setup, [ids[1]], b, measuredVersion);
      write(course, style, setup, ids, result, measuredVersion);
      return result;
    },
    close() { closed = true; db.close(); },
  };
  return service;
}
