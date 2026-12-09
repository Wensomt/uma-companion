import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { round } from './catalog.mjs';

export function worker(file, variants, project = row => row, limit = 60000, signal) {
  return new Promise((resolve, reject) => {
    const process = spawn(file, [], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], signal });
    const timer = setTimeout(() => process.kill(), limit);
    const rows = [];
    let pending = '';
    let malformed = false;
    function consume(chunk) {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop();
      try {
        for (const line of lines) {
          if (line.trim()) rows.push(project(JSON.parse(line), rows.length));
        }
        if (pending.length > 12_000_000) throw new Error('Replay line too large.');
      } catch {
        malformed = true;
        process.kill();
      }
    }
    process.stdout.setEncoding('utf8');
    process.stdout.on('data', consume);
    process.on('error', () => reject(new Error('GlobalSim worker unavailable.')));
    process.on('close', code => {
      clearTimeout(timer);
      if (pending.trim() && !malformed) consume('\n');
      if (malformed) return reject(new Error('Invalid GlobalSim output.'));
      if (code !== 0) return reject(new Error('GlobalSim worker failed or exceeded its time limit.'));
      resolve(rows);
    });
    process.stdin.on('error', () => {});
    process.stdin.end(variants.map(variant => JSON.stringify(variant)).join('\n') + '\n');
  });
}

function variantSummary(rows, seeds, index, skill) {
  const results = [];
  for (const [i, row] of rows.entries()) {
    const horse = row.results?.[index];
    if (row.error || !horse || !Number.isFinite(horse.finishTimeRaw ?? horse.finishTime)) continue;
    const events = (row.skillEvents ?? []).filter(event => {
      const eventHorse = event.horseIndex ?? event.runnerIndex ?? event.index;
      return eventHorse === index && String(event.skillId ?? event.id) === String(skill);
    });
    const rank = Number.isInteger(horse.finishOrder) ? horse.finishOrder + 1 : horse.rank ?? horse.placement;
    results.push({ seed: seeds[i], rank, time: horse.finishTimeRaw ?? horse.finishTime,
      activationTimes: events.map(event => event.time ?? event.t).filter(Number.isFinite) });
  }
  const times = results.map(row => row.time).sort((a, b) => a - b);
  return { results, completed: results.length, median: times.length ? times[Math.floor(times.length / 2)] : null,
    wins: results.filter(run => run.rank === 1).length };
}

export async function simulate(file, input, catalog, run = worker) {
  if (!file || !isAbsolute(file)) throw new Error('Configure UMA_GLOBALSIM with the local worker executable.');
  const source = input.race;
  const index = Number(input.runner);
  const count = Number(input.count);
  const [a, b] = [input.skillA, input.skillB].map(Number);
  if (!catalog.courses[source?.courseId] || !Array.isArray(source.horses) || source.horses.length < 2 ||
      source.horses.length > 18 || !source.horses[index] || !Number.isInteger(count) || count < 10 || count > 100 ||
      !catalog.skills[a] || !catalog.skills[b] || a === b) throw new Error('Choose a valid GlobalSim race, runner, sample count and two skills.');
  for (const horse of source.horses) {
    if (!['Nige', 'Senkou', 'Sasi', 'Oikomi', 'Oonige'].includes(horse.strategy) ||
        ['speed', 'stamina', 'power', 'guts', 'wisdom'].some(stat => !Number.isFinite(horse[stat]) || horse[stat] < 1 || horse[stat] > 3000) ||
        ['distanceAptitude', 'surfaceAptitude', 'strategyAptitude'].some(aptitude => !/^[A-GS]$/.test(horse[aptitude]))) {
      throw new Error('The race contains an invalid runner.');
    }
  }
  if (!['Good', 'Yielding', 'Soft', 'Heavy'].includes(source.groundCondition) ||
      !['Sunny', 'Cloudy', 'Rainy', 'Snowy'].includes(source.weather) ||
      !['Spring', 'Summer', 'Autumn', 'Winter', 'Sakura'].includes(source.season)) throw new Error('Invalid race conditions.');
  const firstSeed = Math.trunc(Number(input.seed));
  if (!Number.isSafeInteger(firstSeed) || firstSeed < 0 || firstSeed + count > 2 ** 31 - 1) throw new Error('Invalid seed.');
  const seeds = Array.from({ length: count }, (_, i) => firstSeed + i);
  const jobs = [a, b].map(skill => {
    const horses = source.horses.map((horse, i) => {
      if (i !== index) return horse;
      const skills = (horse.skills ?? []).filter(value => ![a, b].includes(Number(value?.skillId ?? value)));
      return { ...horse, skills: [...skills, { skillId: String(skill), level: 1, isUnique: false }] };
    });
    return { ...source, horses, seeds, threads: 2, omitFrames: true, playerHorseIndex: index };
  });
  const results = await run(file, jobs);
  if (results.length !== count * 2) throw new Error('GlobalSim returned an incomplete batch.');
  const A = variantSummary(results.slice(0, count), seeds, index, a);
  const B = variantSummary(results.slice(count), seeds, index, b);
  const other = new Map(B.results.map(row => [row.seed, row.time]));
  const paired = A.results.filter(row => other.has(row.seed));
  return { A, B, count, paired: paired.length, betterA: paired.filter(row => row.time < other.get(row.seed)).length,
    meanDelta: paired.length ? round(paired.reduce((sum, row) => sum + row.time - other.get(row.seed), 0) / paired.length) : null };
}
