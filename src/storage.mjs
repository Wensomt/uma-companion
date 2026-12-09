import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { emptyAccount, EXPORTS, mergeImport, parseExport } from './import.mjs';

export const readJSON = async file => JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));

export async function writeJSON(file, value) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
  await rename(temporary, file);
}

const accountHash = (rows, viewer) => {
  const values = [...new Set([...rows.map(row => row.viewer_id), viewer]
    .filter(value => typeof value === 'string' || Number.isSafeInteger(value)).map(String))];
  if (values.length > 1) throw new Error('Mixed accounts in the same file.');
  return values.length ? createHash('sha256').update('uma-companion:' + values[0]).digest('hex') : null;
};

export function interpretImport(account, name, input, at, viewer, completeRoster) {
  const { rows } = parseExport(name, input);
  const fingerprint = accountHash(rows, viewer);
  if (account.fingerprint && fingerprint && account.fingerprint !== fingerprint) throw new Error('Export belongs to another account.');
  const next = mergeImport(account, name, input, at, completeRoster);
  return { ...next, fingerprint: fingerprint ?? account.fingerprint ?? null };
}

export async function localStore(directory, initialFolder = join(homedir(), 'Downloads')) {
  await mkdir(directory, { recursive: true });
  const stateFile = join(directory, 'account.json');
  const settingsFile = join(directory, 'settings.json');
  const load = async (path, initial) => {
    try { return await readJSON(path); }
    catch (error) { if (error.code === 'ENOENT') return initial; throw error; }
  };
  let account = await load(stateFile, emptyAccount());
  let settings = await load(settingsFile, { folder: initialFolder, auto: true });
  let queue = Promise.resolve();
  const serial = work => {
    const next = queue.then(work);
    queue = next.catch(() => {});
    return next;
  };
  const seen = new Map();
  const liveSignatures = new Map();
  const MAX = 32 * 1024 * 1024;
  async function importFolder(force = false, replaceNewer = false) {
    let updated = account;
    const processed = new Map();
    for (const name of EXPORTS) {
      if (!settings.folder) continue;
      const file = join(settings.folder, name);
      let before;
      let signature;
      try {
        before = await stat(file);
        signature = before.size + ':' + before.mtimeMs;
        if (!force && seen.get(name) === signature) continue;
        const latest = updated.imports[name];
        if (!replaceNewer && latest?.source === 'live' && before.mtimeMs <= Date.parse(latest.at)) {
          seen.set(name, signature);
          continue;
        }
        const lastDate = Date.parse(updated.imports[name]?.sourceModifiedAt ?? 0);
        if (!force && Number.isFinite(lastDate) && lastDate === Math.trunc(before.mtimeMs)) {
          seen.set(name, signature);
          continue;
        }
        if (!before.isFile() || before.size > MAX) throw new Error('Invalid export size.');
        const body = await readFile(file, 'utf8');
        const after = await stat(file);
        if (after.size !== before.size || after.mtimeMs !== before.mtimeMs) continue;
        updated = interpretImport(updated, name, body);
        updated.imports[name].sourceModifiedAt = before.mtime.toISOString();
        processed.set(name, signature);
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        const message = error instanceof SyntaxError ? 'invalid-json' : error.message === 'Export belongs to another account.' ?
          'different-account' : 'invalid-export';
        if (updated.issues[name] !== message) updated = { ...updated, issues: { ...updated.issues, [name]: message } };
        if (signature) processed.set(name, signature);
      }
    }
    if (updated !== account) {
      await writeJSON(stateFile, updated);
      account = updated;
    }
    for (const [name, signature] of processed) seen.set(name, signature);
    return account;
  }
  return {
    read: () => account,
    settings: () => settings,
    setFolder: (folder, auto) => serial(async () => {
      if (typeof folder !== 'string' || folder.length > 800 || (folder && (!isAbsolute(folder) || /^\\\\/.test(folder)))) {
        throw new Error('Choose an absolute local folder.');
      }
      if (folder && !(await stat(folder)).isDirectory()) throw new Error('Choose a directory.');
      const next = { ...settings, folder, auto: Boolean(auto) };
      await writeJSON(settingsFile, next);
      settings = next;
      seen.clear();
      await importFolder(true);
    }),
    refresh: (force = false, replaceNewer = false) => serial(() => importFolder(force, replaceNewer)),
    live: entries => serial(async () => {
      const at = new Date().toISOString();
      let updated = account;
      const signatures = new Map();
      for (const name of EXPORTS) {
        const entry = entries[name];
        if (!entry || !Array.isArray(entry.data) || !Number.isSafeInteger(entry.viewerId) || entry.viewerId <= 0) continue;
        const input = JSON.stringify(entry);
        const signature = createHash('sha256').update(input).digest('hex');
        if (signature === liveSignatures.get(name) && updated.imports[name]?.source === 'live') continue;
        updated = interpretImport(updated, name, entry, at, entry.viewerId, entry.complete !== false);
        updated.imports[name].source = 'live';
        signatures.set(name, signature);
      }
      if (updated === account) return { at: null };
      await writeJSON(stateFile, updated);
      account = updated;
      for (const [name, signature] of signatures) liveSignatures.set(name, signature);
      return { at };
    }),
    upload: entries => serial(async () => {
      let updated = account;
      const rejected = [];
      for (const name of EXPORTS) {
        if (!Object.hasOwn(entries, name)) continue;
        try { updated = interpretImport(updated, name, entries[name]); }
        catch { rejected.push(name); }
      }
      if (updated !== account) {
        await writeJSON(stateFile, updated);
        account = updated;
      }
      return rejected;
    }),
  };
}
