import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { EXPORTS } from './import.mjs';

const run = promisify(execFile);
const revision = '0c35d3612eecbb03e66c2d8bb7e9764e4a25d777';
const statuses = new Set(['offline', 'waiting', 'denied', 'incompatible']);

export async function liveCollection(directory, adapter, ingest) {
  const folder = join(directory, 'umadump-source');
  const python = join(folder, 'python', 'python.exe');
  const source = join(folder, 'umadump-' + revision);
  const ready = process.platform === 'win32' &&
    await Promise.all([access(python), access(join(source, 'memory.py'))]).then(() => true, () => false);
  let state = { status: ready ? 'waiting' : 'unavailable', checkedAt: null, importedAt: null };
  let timer;
  let pending;
  let closed = false;
  const abort = new AbortController();
  async function check() {
    let status;
    try {
      const { stdout } = await run(python, ['-B', adapter, source], { timeout: 45000, maxBuffer: 32 * 1024 * 1024,
        windowsHide: true, signal: abort.signal });
      const response = JSON.parse(stdout);
      const received = EXPORTS.filter(name => Array.isArray(response.files?.[name]?.data));
      if (['ok', 'partial'].includes(response.status) && received.length) {
        const outcome = await ingest(response.files);
        status = received.length === EXPORTS.length ? 'ok' : 'partial';
        state.importedAt = outcome.at ?? state.importedAt;
        state.datasets = received;
      } else {
        status = statuses.has(response.status) ? response.status : 'incompatible';
      }
    } catch (error) {
      status = error.message === 'Export belongs to another account.' ? 'different-account' : 'incompatible';
    }
    state = { ...state, status, checkedAt: new Date().toISOString() };
  }
  function refresh(manual = false) {
    if (closed || !ready || (!manual && ['denied', 'different-account'].includes(state.status))) return pending;
    clearTimeout(timer);
    pending ??= check().finally(() => {
      pending = null;
      if (closed || ['denied', 'different-account'].includes(state.status)) return;
      const delay = ['ok', 'partial'].includes(state.status) ? 35000 : state.status === 'incompatible' ? 90000 : 10000;
      timer = setTimeout(refresh, delay);
      timer.unref();
    });
    return pending;
  }
  return { ready, refresh, state: () => ({ ...state }), stop() { closed = true; clearTimeout(timer); abort.abort(); } };
}
