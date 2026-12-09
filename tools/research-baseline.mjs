import { access, mkdir, mkdtemp, open, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../', import.meta.url));
const archive = join(root, 'research');
const [action, input] = process.argv.slice(2);
const directory = resolve(input ?? process.env.UMA_DATA_DIR ?? join(root, '.uma-local'));
const files = ['skill-research.sqlite', 'ai-study.sqlite'];

// Recreate the databases so private records and SQLite free pages never enter the snapshot.
function exportMeasurements(source, destination) {
  destination.exec(`CREATE TABLE measurements (
    version TEXT NOT NULL, course INTEGER NOT NULL, style TEXT NOT NULL, field TEXT NOT NULL,
    skills TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(version, course, style, field, skills)
  ); CREATE TABLE research_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  const measurement = destination.prepare('INSERT INTO measurements VALUES (?, ?, ?, ?, ?, ?)');
  for (const row of source.prepare('SELECT version, course, style, field, skills, result FROM measurements').iterate()) {
    measurement.run(row.version, row.course, row.style, row.field, row.skills, row.result);
  }
  const config = destination.prepare('INSERT INTO research_config VALUES (?, ?)');
  for (const { key, value } of source.prepare('SELECT key, value FROM research_config').iterate()) {
    if (/^v\d+\//.test(key) && /^\d+$/.test(value)) config.run(key, value);
  }
}

function exportStudies(source, destination) {
  destination.exec(`CREATE TABLE studies (key TEXT PRIMARY KEY, at TEXT NOT NULL, build TEXT NOT NULL, data TEXT NOT NULL);
    CREATE TABLE study_log (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL);`);
  const study = destination.prepare('INSERT INTO studies VALUES (?, ?, ?, ?)');
  const finding = destination.prepare("INSERT INTO study_log(at, kind, item) VALUES (?, 'finding', ?)");
  // Give the findings a stable order without carrying over the original user's activity times.
  let order = 0;
  for (const { key, build, data } of source.prepare('SELECT key, build, data FROM studies ORDER BY at, key').iterate()) {
    const { courseId, course, style, field, ids, kind, skills, result, short, engine, conclusion, catalog, engineData, formula } = JSON.parse(data);
    const entry = JSON.stringify({ key, build, courseId, course, style, field, ids, kind, skills, result, short,
      engine, conclusion, catalog, engineData, formula });
    const at = new Date(Date.UTC(2000, 0, 1) + order++ * 1000).toISOString();
    study.run(key, at, build, entry);
    finding.run(at, entry);
  }
}

async function exportBaseline() {
  const staging = await mkdtemp(join(tmpdir(), 'uma-research-'));
  try {
    const exporters = [exportMeasurements, exportStudies];
    const snapshots = [];
    for (const [index, name] of files.entries()) {
      const path = join(staging, name);
      using source = new DatabaseSync(join(directory, name), { readOnly: true });
      using destination = new DatabaseSync(path);
      destination.exec('BEGIN');
      exporters[index](source, destination);
      destination.exec('COMMIT');
      snapshots.push(gzipSync(await readFile(path), { level: 9 }));
    }
    await mkdir(archive, { recursive: true });
    for (const [index, name] of files.entries()) await writeFile(join(archive, name + '.gz'), snapshots[index]);
  } finally {
    await Promise.all(files.map(name => rm(join(staging, name), { force: true })));
    await rmdir(staging);
  }
  console.log('Research baseline exported. Inspect the snapshot before committing it.');
}

async function installBaseline() {
  const paths = files.map(name => join(directory, name));
  for (const path of paths) {
    const exists = await access(path).then(() => true, error => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    });
    if (exists) throw new Error('Use a data directory without existing research databases. Found ' + path);
  }
  const snapshots = await Promise.all(files.map(async name => gunzipSync(await readFile(join(archive, name + '.gz')))));
  await mkdir(directory, { recursive: true });
  const written = [];
  try {
    for (const [index, path] of paths.entries()) {
      await using file = await open(path, 'wx');
      written.push(path);
      await file.writeFile(snapshots[index]);
    }
  } catch (error) {
    await Promise.all(written.map(path => rm(path)));
    throw error;
  }
  console.log('Research baseline installed. Start Uma Companion to use it.');
}

if (action === 'export') await exportBaseline();
else if (action === 'install') await installBaseline();
else throw new Error('Usage: node tools/research-baseline.mjs export|install [data-directory]');
