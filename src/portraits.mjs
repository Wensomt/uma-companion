import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

const limit = 2 * 1024 * 1024;
const validId = id => /^[1-9]\d{0,8}$/.test(String(id));

function media(bytes) {
  if (bytes.length < 16 || bytes.length > limit) return null;
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function localPortraits(directory) {
  const folder = join(directory, 'portraits');
  const file = id => join(folder, String(id) + '.image');
  return {
    async ids() {
      const entries = await readdir(folder).catch(error => { if (error.code !== 'ENOENT') throw error; return []; });
      return entries.filter(name => /^[1-9]\d{0,8}\.image$/.test(name)).map(name => Number(name.slice(0, -6)));
    },
    async get(id) {
      if (!validId(id)) return null;
      const bytes = await readFile(file(id)).catch(error => { if (error.code !== 'ENOENT') throw error; return null; });
      const type = bytes && media(bytes);
      return type ? { bytes, type } : null;
    },
    async save(id, input) {
      if (!validId(id) || typeof input !== 'string' || input.length > 4 * Math.ceil(limit / 3) ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(input)) throw new Error('Choose a PNG, JPEG or WebP under 2 MB.');
      const bytes = Buffer.from(input, 'base64');
      if (!media(bytes)) throw new Error('Choose a PNG, JPEG or WebP under 2 MB.');
      await mkdir(folder, { recursive: true });
      const temporary = join(folder, randomUUID() + '.tmp');
      await writeFile(temporary, bytes, { flag: 'wx' });
      await rename(temporary, file(id));
    },
  };
}
