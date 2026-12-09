import { createHash } from 'node:crypto';
import { attachMaster } from './master.mjs';
import { fetchCatalog } from './gametora.mjs';

const schemaRevision = 3;
function missingNames(raw, catalog) {
  const missing = new Set();
  for (const card of raw.characters ?? []) if (!catalog.characters[card.id]) missing.add('T' + card.id);
  for (const card of raw.supports ?? []) if (!catalog.supports[card.id]) missing.add('S' + card.id);
  for (const run of raw.runs) {
    if (!catalog.characters[run.cardId]) missing.add('T' + run.cardId);
    for (const skill of run.skills) if (!catalog.skills[skill.id]) missing.add('K' + skill.id);
  }
  return [...missing].sort();
}

export function catalogUpdater({ account, current, save, installation, today, fetchPublic = fetchCatalog, stamp = () => Date.now() }) {
  let state = { status: 'waiting' };
  let lastAttempt;
  return {
    state: () => ({ ...state }),
    async refresh() {
      const installed = await installation();
      if (installed?.updating) { state.status = 'steam-updating'; return; }
      const raw = account();
      const { parsed, data } = current();
      const missing = missingNames(raw, parsed);
      const coverage = createHash('sha256').update(missing.join('|')).digest('hex').slice(0, 14);
      const asOf = today();
      const before = data?.automatic ?? {};
      const masterStamp = installed?.stamp ?? null;
      const localNeeded = Boolean(installed?.master && (before.masterStamp !== masterStamp ||
        before.reader !== schemaRevision || (missing.length && before.coverage !== coverage)));
      const build = installed?.build ?? raw.gameVersion ?? parsed.gameVersion;
      const publicNeeded = !data || before.publicDate !== asOf || before.publicBuild !== build ||
        (before.publicDataset !== 3 && (!data.japan || !data.supports?.some(card => card.unique))) ||
        (missing.length && before.publicCoverage !== coverage);
      if (!publicNeeded && !localNeeded) {
        state = { status: 'ok', checkedAt: state.checkedAt ?? null, build };
        return;
      }
      const signature = [build, masterStamp, coverage, asOf].join(':');
      const retryDue = lastAttempt?.key !== signature || stamp() - lastAttempt.at >= 5 * 60_000;
      if (!retryDue && !localNeeded) return;
      const checkedAt = new Date(stamp()).toISOString();
      state = { status: 'refreshing', checkedAt, build };
      const buildFrom = async (base, automatic) => {
        const fresh = installed?.master ? attachMaster({ ...base, asOf }, installed.master, build, account()) :
          { ...base, asOf, gameVersion: build ?? base.gameVersion };
        if (installed?.master && (await installation())?.stamp !== masterStamp) throw new Error('Steam data changed during refresh.');
        return { ...fresh, automatic: { ...automatic, masterStamp, coverage, reader: schemaRevision } };
      };
      try {
        if (localNeeded && data) await save(await buildFrom(data, before));
        if (publicNeeded && retryDue) {
          lastAttempt = { key: signature, at: stamp() };
          try {
            const publicData = await fetchPublic(asOf, build);
            await save(await buildFrom(publicData, { publicDate: asOf, publicBuild: build, publicCoverage: coverage, publicDataset: 3 }));
          } catch (error) {
            state = { ...state, status: current().data ? 'cached' : 'retry' };
            if (!current().data) throw error;
            return;
          }
        }
        state = { ...state, status: 'ok' };
      } catch {
        state = { ...state, status: current().data ? 'cached' : 'retry' };
      }
    },
  };
}
