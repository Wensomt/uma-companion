import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeJSON } from './storage.mjs';

const root = 'https://media.gametora.com/umamusume/';
const paths = { trainee: 'characters/portrait/trainee/256/', support: 'supports/full/small/', skill: 'skills/icon/' };
const keyPattern = /^(trainee|support|skill)-([1-9]\d{0,8})$/;
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const limit = 2 * 1024 * 1024;
const day = 86_400_000;
const isPng = data => data?.subarray(0, 8).equals(png);

export function publicArtUrl(key) {
  const found = keyPattern.exec(key);
  return found ? root + paths[found[1]] + found[2] + '.png' : null;
}

export async function publicArt(directory, request = fetch, now = Date.now) {
  const folder = join(directory, 'public-art');
  await mkdir(folder, { recursive: true });
  const saved = new Set((await readdir(folder)).filter(name => name.endsWith('.png')));
  const abort = new AbortController();
  const pending = new Map();
  const unavailable = new Map();
  const work = [];
  let running = 0;
  let retryAfter = 0;

  function drain() {
    while (running < 4 && work.length) {
      const { task, resolve, reject } = work.shift();
      running++;
      task().then(resolve, reject).finally(() => { running--; drain(); });
    }
  }

  async function load(key, url) {
    const file = join(folder, key + '.png');
    const metadataFile = join(folder, key + '.json');
    const [existing, stored] = await Promise.all([
      readFile(file).catch(() => null), readFile(metadataFile, 'utf8').then(JSON.parse).catch(() => null),
    ]);
    const cached = isPng(existing) ? existing : null;
    if (abort.signal.aborted || now() < retryAfter || now() < (unavailable.get(key) ?? 0) ||
        (cached && now() < (stored?.until ?? 0))) return cached;
    try {
      const headers = { Accept: 'image/png' };
      if (cached && stored?.etag) headers['If-None-Match'] = stored.etag;
      if (cached && stored?.modified) headers['If-Modified-Since'] = stored.modified;
      const response = await request(url, { headers, redirect: 'error', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]) });
      const policy = response.headers.get('cache-control') ?? '';
      const maxAge = /\bmax-age=(\d+)/i.exec(policy);
      const until = now() + Math.min(day, (maxAge ? Number(maxAge[1]) * 1000 : day));
      if (response.status === 304 && cached) {
        await writeJSON(metadataFile, { ...stored, until });
        return cached;
      }
      if (response.status === 429 || response.status === 403) retryAfter = now() + 15 * 60_000;
      if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/png' ||
          Number(response.headers.get('content-length')) > limit) {
        await response.body?.cancel();
        unavailable.set(key, now() + (response.status === 404 ? day : 15 * 60_000));
        return cached;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > limit) return cached;
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks, size);
      if (!isPng(bytes)) return cached;
      if (!/\bno-store\b/i.test(policy)) {
        await writeFile(file + '.tmp', bytes);
        await rename(file + '.tmp', file);
        await writeJSON(metadataFile, { until, etag: response.headers.get('etag'), modified: response.headers.get('last-modified') });
        saved.add(key + '.png');
      }
      return bytes;
    } catch {
      unavailable.set(key, now() + 15 * 60_000);
      return cached;
    }
  }

  return {
    get(key) {
      const url = publicArtUrl(key);
      if (!url || abort.signal.aborted) return null;
      if (!pending.has(key)) {
        if (work.length >= 96) return null;
        const job = new Promise((resolve, reject) => work.push({ task: () => load(key, url), resolve, reject }))
          .finally(() => pending.delete(key));
        pending.set(key, job);
        drain();
      }
      return pending.get(key);
    },
    state: () => ({ source: 'GameTora', cached: saved.size, waiting: pending.size }),
    close() { abort.abort(); for (const { resolve } of work.splice(0)) resolve(null); },
  };
}
