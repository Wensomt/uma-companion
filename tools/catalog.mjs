import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchCatalog, publicCatalogKeys, transformCatalog } from '../src/gametora.mjs';
import { catalogFor } from '../src/catalog.mjs';
import { readJSON, writeJSON } from '../src/storage.mjs';

const [asOf, gameVersion, publicTables] = process.argv.slice(2);
if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf ?? '')) {
  console.error('Usage: node tools/catalog.mjs YYYY-MM-DD [gameVersion] [publicTablesFolder]');
  process.exitCode = 1;
} else {
  try {
    let data;
    if (publicTables) {
      const read = key => readJSON(join(publicTables, key.replaceAll('/', '_') + '.json'));
      const raw = Object.fromEntries(await Promise.all(publicCatalogKeys.map(async key => [key, await read(key)])));
      data = transformCatalog(raw, await read('manifest'), asOf, gameVersion || null);
    } else data = await fetchCatalog(asOf, gameVersion || null);
    catalogFor(data);
    const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const destination = process.env.UMA_DATA_DIR ?? join(workspace, '.uma-local');
    await mkdir(destination, { recursive: true });
    await writeJSON(join(destination, 'catalog-global.json'), data);
    console.log(data.version + ' · ' + data.characters.length + ' variants · ' + data.supports.length + ' support cards');
  } catch (error) {
    console.error('Catalog update failed: ' + error.message);
    process.exitCode = 1;
  }
}
