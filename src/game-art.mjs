import { execFile } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { available } from './catalog.mjs';

const exec = promisify(execFile);
const target = /^(trainee|support|skill)-(\d{1,9})$/;
const kinds = ['trainee', 'support', 'skill'];

export function readArtReport(stdout) {
  const parsed = JSON.parse(stdout);
  if (!Array.isArray(parsed.keys) || !parsed.coverage || !kinds.every(kind => parsed.coverage[kind])) throw new Error('Invalid image report.');
  const keys = parsed.keys.filter(key => target.test(key));
  const totals = field => kinds.reduce((sum, kind) => sum + parsed.coverage[kind][field], 0);
  const status = !parsed.manifest ? 'manifest-missing' : keys.length === totals('requested') && keys.length ? 'ok' :
    keys.length ? 'partial' : totals('onDisk') ? 'not-readable' : totals('requested') ? 'assets-missing' : 'waiting';
  return { ...parsed, keys, status };
}

export async function gameArt(directory, script) {
  const assetTools = join(directory, 'asset-tools');
  const exists = path => access(path).then(() => true, () => false);
  const candidates = [join(assetTools, 'python', 'python.exe'), join(directory, 'globalsim', 'python-check', 'python.exe'),
    join(directory, 'umadump-source', 'python', 'python.exe')];
  const present = await Promise.all(candidates.map(exists));
  const python = candidates[present.indexOf(true)];
  const packages = join(assetTools, 'python-packages');
  const ready = process.platform === 'win32' && python && await exists(join(packages, 'UnityPy'));
  const folder = build => join(directory, 'game-art', build);
  let state = { status: ready ? 'waiting' : 'unavailable', build: null, keys: [] };
  let last;
  let busy = false;
  const abort = new AbortController();
  return {
    state: () => ({ ...state }),
    async refresh(install, catalog) {
      if (!ready || busy || abort.signal.aborted) return;
      if (install?.updating) { state = { ...state, status: 'steam-updating' }; return; }
      if (!install?.persistent) return;
      const { build, stamp } = install;
      const released = section => Object.values(section).filter(row => available(row, catalog));
      const trainees = released(catalog.characters).filter(card => card.charaId).map(card => [card.id, card.charaId, card.dressId || card.id]);
      const supports = released(catalog.supports).map(card => card.id);
      const skills = [...new Set(released(catalog.skills).map(skill => skill.iconId).filter(id => id > 0))].sort((a, b) => a - b);
      const request = JSON.stringify({ trainees, supports, skills });
      const key = stamp + '/' + request;
      const interval = ['waiting', 'partial', 'assets-missing', 'manifest-missing', 'reader-error'].includes(state.status) ? 2 : 15;
      if (last?.key === key && Date.now() - last.at < interval * 60_000) return;
      busy = true;
      last = { key, at: Date.now() };
      try {
        const destination = folder(build);
        state = { ...(state.build === build ? state : { keys: [] }), status: 'reading', build };
        const process = exec(python, ['-B', script, packages, install.persistent, destination],
          { timeout: 90000, windowsHide: true, signal: abort.signal, maxBuffer: 1024 * 1024 });
        process.child.stdin?.on('error', () => {});
        process.child.stdin?.end(request);
        const { stdout } = await process;
        state = { ...readArtReport(stdout), build, checkedAt: new Date().toISOString() };
      } catch {
        if (!abort.signal.aborted) state = { ...state, status: state.keys.length ? 'cached' : 'reader-error', checkedAt: new Date().toISOString() };
      } finally { busy = false; }
    },
    get(key) {
      if (!state.build || !target.test(key) || !state.keys.includes(key)) return null;
      return readFile(join(folder(state.build), key + '.png')).catch(() => null);
    },
    close() { abort.abort(); },
  };
}
