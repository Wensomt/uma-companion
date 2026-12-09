import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const paths = text => [...text.matchAll(/"path"\s+"([^"]+)"/g)].map(match => match[1].replaceAll('\\\\', '\\'));
const field = (text, key) => new RegExp('"' + key + '"\\s+"([^"]*)"').exec(text)?.[1];

export async function locateSteam() {
  if (process.platform !== 'win32') return null;
  const { stdout } = await exec('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
    { windowsHide: true, timeout: 5000 }).catch(() => ({ stdout: '' }));
  const steam = /SteamPath\s+REG_\w+\s+([^\r\n]+)/i.exec(stdout)?.[1]?.trim();
  if (steam && isAbsolute(steam)) return steam;
  const programs = process.env['ProgramFiles(x86)'];
  return programs && isAbsolute(programs) ? join(programs, 'Steam') : null;
}

export async function steamGlobalInstall(steam) {
  if (!steam) return null;
  const libraryList = await readFile(join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8').catch(() => '');
  for (const library of new Set([steam, ...paths(libraryList)])) {
    if (!isAbsolute(library) || /^(\\\\|\/\/)/.test(library)) continue;
    const app = join(library, 'steamapps');
    const manifest = await readFile(join(app, 'appmanifest_3224770.acf'), 'utf8').catch(() => '');
    const installDir = field(manifest, 'installdir');
    const build = field(manifest, 'buildid');
    const state = Number(field(manifest, 'StateFlags'));
    if (field(manifest, 'appid') !== '3224770' || !/^\d{1,20}$/.test(build ?? '') ||
        !/^[a-zA-Z0-9._ -]+$/.test(installDir ?? '') || ['.', '..'].includes(installDir) || !(state & 4)) continue;
    if (state !== 4) return { build, updating: true };
    const persistent = join(app, 'common', installDir, 'UmamusumePrettyDerby_Data', 'Persistent');
    const master = join(persistent, 'master', 'master.mdb');
    const info = await stat(master).catch(() => null);
    if (info?.isFile() && info.size > 0) return { build, persistent, master, stamp: build + ':' + info.size + ':' + info.mtimeMs };
  }
  return null;
}
