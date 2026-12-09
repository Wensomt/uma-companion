import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import { catalogFor, emptyCatalog } from './src/catalog.mjs';
import { decodeAccount } from './src/import.mjs';
import { localStore, readJSON, writeJSON } from './src/storage.mjs';
import { demoAccount, demoCatalog } from './fixtures/demo.mjs';
import { applyDecision, normalizeTarget, eligibleTrainees, recommend, specificPair, veteranEvaluation } from './src/planner.mjs';
import { fetchCatalog } from './src/gametora.mjs';
import { explain } from './src/explain.mjs';
import { simulate, worker } from './src/simulation.mjs';
import { loadRaceEngine, raceCourses, simulateVeteran } from './src/race-lab.mjs';
import { explainRace } from './src/race-explain.mjs';
import { attachMaster } from './src/master.mjs';
import { localModel } from './src/local-model.mjs';
import { liveCollection } from './src/live-collection.mjs';
import { localPortraits } from './src/portraits.mjs';
import { locateSteam, steamGlobalInstall } from './src/steam-install.mjs';
import { catalogUpdater } from './src/catalog-refresh.mjs';
import { gameArt } from './src/game-art.mjs';
import { publicArt } from './src/public-art.mjs';
import { supportTierQuestion, supportTiers } from './src/support-tiers.mjs';
import { skillResearch } from './src/skill-research.mjs';
import { aiStudy } from './src/ai-study.mjs';
import { supportFacts } from './src/support-mechanics.mjs';
import { supportLevelCap } from './src/career.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
const staticFiles = { '/': ['index.html', 'text/html'], '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'], '/race-replay.js': ['race-replay.js', 'text/javascript'] };
const maxBody = 32 * 1024 * 1024;
const headers = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

async function payload(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new Error('Expected JSON request.');
  if (Number(req.headers['content-length']) > maxBody) throw new Error('Import exceeds 32 MB.');
  const buffers = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBody) throw new Error('Import exceeds 32 MB.');
    buffers.push(chunk);
  }
  return JSON.parse(Buffer.concat(buffers).toString('utf8'));
}

export async function createApp({ directory = process.env.UMA_DATA_DIR ?? join(root, '.uma-local'),
  port = Number(process.env.UMA_PORT ?? 4149), model = process.env.UMA_LLAMA_URL ?? null,
  simulator = process.env.UMA_GLOBALSIM ?? null, initialFolder, autoCatalog = initialFolder === undefined } = {}) {
  const store = await localStore(directory, initialFolder);
  const live = await liveCollection(directory, join(root, 'tools', 'live-collection.py'), store.live);
  const portraits = localPortraits(directory);
  const ai = await localModel(directory, model);
  const engine = await loadRaceEngine(directory, simulator);
  const art = await gameArt(directory, join(root, 'tools', 'game-art.py'));
  const onlineArt = await publicArt(directory);
  const artStatus = () => ({ ...art.state(), public: onlineArt.state() });
  const stopWorkers = new AbortController();
  const runWorker = (file, jobs, project, limit) => worker(file, jobs, project, limit, stopWorkers.signal);
  const research = skillResearch(directory, engine, runWorker);
  const catalogFile = join(directory, 'catalog-global.json');
  let catalog;
  let catalogData;
  try { catalogData = await readJSON(catalogFile); catalog = catalogFor(catalogData); }
  catch (error) { if (error.code !== 'ENOENT') throw error; catalog = emptyCatalog(); }
  if (research) {
    research.selectBuild(catalog.gameVersion);
    catalog.skillEvidence = research.evidence();
  }
  if (store.settings().auto) await store.refresh();
  const demo = catalogFor(demoCatalog);
  const sampleAccount = demoAccount();
  const token = randomBytes(24).toString('hex');
  const boot = randomBytes(8).toString('hex');
  let cached = new Map();
  let rawReference;
  let catalogReference;
  let decoded;
  let stopping = false;
  let evidenceRevision = research?.info().rankRevision ?? 0;
  const snapshot = () => ({ boot, catalog: catalog.version, build: catalog.gameVersion,
    japan: catalog.japan && catalog.japan.version + '/' + catalog.japan.asOf,
    imported: Object.values(store.read().imports).map(row => row.at).join('/'), evidence: evidenceRevision,
    advice: study?.advice()?.at ?? null, roadmap: study?.roadmap()?.entries.at(-1)?.at ?? null });

  function session(useDemo) {
    const rules = useDemo ? demo : catalog;
    const raw = useDemo ? sampleAccount : store.read();
    if (raw !== rawReference || rules !== catalogReference) {
      rawReference = raw;
      catalogReference = rules;
      decoded = decodeAccount(raw, rules);
      cached = new Map();
    }
    return { account: decoded, rules };
  }
  function getPlan(account, input, rules) {
    const { route, ...context } = input;
    const key = JSON.stringify(context);
    if (!cached.has(key)) {
      if (cached.size >= 8) cached.delete(cached.keys().next().value);
      cached.set(key, { ...recommend(account, context, rules), revision: [rules.version, rules.asOf,
        ...Object.values(account.imports).map(row => row.at)].join('/') });
    }
    return cached.get(key);
  }
  async function saveCatalog(data) {
    if (stopping) return;
    const validated = catalogFor(data);
    await writeJSON(catalogFile, data);
    if (stopping) return;
    catalogData = data;
    catalog = validated;
    if (research) {
      research.selectBuild(catalog.gameVersion);
      catalog.skillEvidence = research.evidence();
      evidenceRevision = research.info().rankRevision;
    }
  }
  let updating = false;
  let install;
  const steam = autoCatalog ? await locateSteam() : null;
  async function installation() {
    install = await steamGlobalInstall(steam);
    return install;
  }
  const updater = catalogUpdater({ account: store.read, current: () => ({ parsed: catalog, data: catalogData }),
    save: saveCatalog, installation, today, fetchPublic: publicCatalog });
  function publicCatalog(date, version) {
    return fetchCatalog(date, version, (url, options) => fetch(url, { ...options, signal: AbortSignal.any([options.signal, stopWorkers.signal]) }));
  }
  async function refreshCatalog() {
    if (!autoCatalog || updating) return;
    updating = true;
    try { await updater.refresh(); } finally { updating = false; }
    art.refresh(install, catalog).catch(() => {});
  }
  let simulating = false;
  function refreshEvidence() {
    const revision = research.info().rankRevision;
    if (revision === evidenceRevision) return;
    catalog.skillEvidence = research.evidence();
    evidenceRevision = revision;
    cached.clear();
  }
  const study = aiStudy(directory, {
    model: ai, research, engine, catalog: () => catalog, account: store.read, installation: () => install,
    plan: () => { const { account, rules } = session(false); return getPlan(account, { purpose: 'account' }, rules); },
    accountPlan: {
      account: () => session(false).account,
      project: (goal, signal) => {
        const { account, rules } = session(false);
        return new Promise((resolve, reject) => {
          signal.throwIfAborted();
          const worker = new Worker(new URL('./src/account-roadmap-worker.mjs', import.meta.url),
            { workerData: { goal, account, catalog: rules } });
          const abort = () => worker.terminate();
          signal.addEventListener('abort', abort, { once: true });
          worker.once('message', resolve);
          worker.once('error', reject);
          worker.once('exit', code => {
            signal.removeEventListener('abort', abort);
            if (code !== 0) reject(new Error('Account project worker stopped.'));
          });
        });
      },
    },
    onEvidence: refreshEvidence,
  });
  async function studySkills() {
    if (stopping || simulating || updating) return;
    if (study && ai.available) return study.tick();
    if (!research || study?.paused()) return;
    if (await research.sweep(catalog, store.read())) refreshEvidence();
  }
  const raceReports = new Map();
  const server = createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    const origin = 'http://127.0.0.1:' + server.address().port;
    if (req.headers.host !== new URL(origin).host) return send(403, { error: 'Local endpoint.' });
    const url = new URL(req.url, origin);
    try {
      if (req.method === 'GET' && Object.hasOwn(staticFiles, url.pathname)) {
        const [file, type] = staticFiles[url.pathname];
        res.writeHead(200, { ...headers, 'Content-Type': type + '; charset=utf-8' });
        return res.end(await readFile(join(root, 'public', file)));
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const { account, rules } = session(url.searchParams.get('demo') === '1');
        return send(200, {
          token, snapshot: snapshot(), settings: store.settings(), model: ai.available, runtime: ai.info(), simulator: Boolean(engine),
          raceLab: engine?.settings ? { version: engine.version, courses: raceCourses(engine, rules).map(course => course.id) } : null,
          catalog: { version: rules.version, asOf: rules.asOf, gameVersion: account.gameVersion ?? rules.gameVersion },
          imports: account.imports, issues: account.issues, live: live.state(), portraits: await portraits.ids(), catalogSync: updater.state(),
          gameArt: url.searchParams.get('demo') === '1' ? { keys: [] } : artStatus(), research: research?.info() ?? null,
          japan: rules.japan && { date: rules.japan.asOf, version: rules.japan.version, characters: Object.keys(rules.japan.characters).length,
            supports: Object.keys(rules.japan.supports).length, skills: Object.keys(rules.japan.skills).length, scenarios: rules.japan.scenarios?.length ?? 0 },
          advice: url.searchParams.get('demo') === '1' ? null : study?.advice(),
          roadmap: url.searchParams.get('demo') === '1' ? null : study?.roadmap(),
          warnings: account.warnings, variants: eligibleTrainees(account, rules),
          master: rules.master ?? null, parenting: rules.parenting ?? null, scenarios: rules.scenarios ?? [],
          future: rules.future ?? null,
          runs: account.runs.map(run => ({ key: run.key, cardId: run.cardId, charaId: run.charaId, name: run.name, variant: run.variant, rating: run.rating,
            aptitudes: run.aptitudes, stats: run.stats, sparks: run.sparks, raceEvidence: run.raceEvidence, ancestry: run.ancestry,
            skills: run.skills.map(skill => ({ ...skill, iconId: rules.skills[skill.id]?.iconId })), selection: run.selection, presence: run.presence })),
          cards: account.supports?.map(card => {
            const data = rules.supports[card.id];
            return { ...card, type: data?.type, rarity: data?.rarity, hintsKnown: Boolean(data?.release || data?.hintRewards),
              facts: data ? supportFacts(data, card.level) : null,
              cap: Number.isInteger(card.limitBreak) ? supportLevelCap(data, card.limitBreak, rules) : null,
              hints: (data?.hints ?? []).map(id => rules.skills[id]?.name).filter(Boolean),
              events: (data?.events ?? []).map(id => rules.skills[id]?.name).filter(Boolean) };
          }) ?? null, characters: account.characters, courses: Object.values(rules.courses), events: Object.values(rules.events),
          borrowOptions: Object.values(rules.supports).map(card => ({ id: card.id, name: card.name, rarity: card.rarity })),
          skillOptions: Object.values(rules.skills).map(skill => ({ id: skill.id, name: skill.name })),
          races: Object.fromEntries(Object.values(rules.races).map(race => [race.id, race.name])),
        });
      }
      const asset = /^\/api\/game-art\/((trainee|support|skill)-([1-9]\d{0,8}))$/.exec(url.pathname);
      if (req.method === 'GET' && asset) {
        const [, key, kind, value] = asset;
        const id = Number(value);
        const known = [catalog, catalog.japan].some(region => region && (kind === 'trainee' ? region.characters[id] :
          kind === 'support' ? region.supports[id] : Object.values(region.skills).some(skill => skill.iconId === id)));
        const bytes = await art.get(key) ?? (known ? await onlineArt.get(key) : null);
        if (!bytes) return send(404, { error: 'Game image unavailable.' });
        res.writeHead(200, { ...headers, 'Cache-Control': 'private, max-age=900', 'Content-Type': 'image/png', 'Cross-Origin-Resource-Policy': 'same-origin' });
        return res.end(bytes);
      }
      const image = /^\/api\/portrait\/(\d{1,9})$/.exec(url.pathname);
      if (req.method === 'GET' && image) {
        const portrait = await portraits.get(image[1]);
        if (!portrait) return send(404, { error: 'Portrait not found.' });
        res.writeHead(200, { ...headers, 'Content-Type': portrait.type, 'Cross-Origin-Resource-Policy': 'same-origin' });
        return res.end(portrait.bytes);
      }
      if (req.method === 'GET' && url.pathname === '/api/import-times') {
        return send(200, { imports: store.read().imports, issues: store.read().issues, live: live.state(),
          catalogVersion: catalog.version, catalogSync: updater.state(), gameArt: artStatus(), research: research?.info() ?? null,
          snapshot: snapshot(), runtime: ai.info(), advice: study?.advice(), roadmap: study?.roadmap() });
      }
      if (req.method === 'GET' && url.pathname === '/api/health') return send(200, { app: 'uma-companion', stopping });
      if (req.method === 'GET' && url.pathname === '/api/study') return send(200, study?.status(
        url.searchParams.get('find')?.slice(0, 100), url.searchParams.get('kind')?.slice(0, 20),
        Math.min(Number(url.searchParams.get('limit')) || 16, 120)) ?? { status: 'unavailable' });
      if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-uma-token'] !== token) {
        return send(403, { error: 'Local request token required.' });
      }
      const body = await payload(req);
      if (stopping) return send(503, { error: 'Companion is closing.' });
      if (url.pathname === '/api/shutdown') {
        if (body.demo === true) return send(409, { error: 'Switch to your account to close Companion.' });
        res.once('finish', shutdown);
        send(200, { stopping: true });
        return;
      }
      if (url.pathname === '/api/study') {
        if (!study || body.demo === true) return send(409, { error: 'Account research controls are unavailable here.' });
        study.control(body);
        studySkills().catch(() => {});
        return send(200, study.status());
      }
      if (url.pathname === '/api/import') return send(200, { rejected: await store.upload(body.files ?? {}) });
      if (url.pathname === '/api/refresh') {
        await store.refresh(true, body.replaceNewer === true);
        return send(200, { ok: true });
      }
      if (url.pathname === '/api/live-refresh') {
        await live.refresh(true);
        return send(200, { ok: true });
      }
      if (url.pathname === '/api/folder') {
        await store.setFolder(body.folder, body.auto);
        return send(200, { ok: true });
      }
      if (url.pathname === '/api/catalog') {
        if (updating) return send(409, { error: 'Catalog update already running.' });
        updating = true;
        try {
          const date = body.asOf || today();
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Enter a date as YYYY-MM-DD.');
          const version = /^[a-zA-Z0-9._-]{1,60}$/.test(body.gameVersion ?? '') ? body.gameVersion : null;
          const current = body.masterPath && !body.download && catalog.version !== 'unconfigured' ?
            await readJSON(catalogFile) : null;
          const received = body.catalog ?? current ?? await publicCatalog(date, version);
          await saveCatalog(body.masterPath ? attachMaster(received, body.masterPath, version, store.read()) : received);
          return send(200, { version: catalog.version });
        } finally { updating = false; }
      }
      const { account, rules } = session(body.demo === true);
      if (url.pathname === '/api/skill-synergy') {
        if (!research || simulating) throw new Error('GlobalSim is unavailable or busy.');
        simulating = true;
        try {
          const result = await research.synergy(rules, body);
          refreshEvidence();
          return send(200, result);
        } finally { simulating = false; }
      }
      if (url.pathname === '/api/portrait') {
        const cardId = Number(body.cardId);
        if (body.demo || !account.runs.some(run => run.cardId === cardId)) throw new Error('Choose a veteran from your account.');
        await portraits.save(cardId, body.image);
        return send(200, { cardId });
      }
      const target = normalizeTarget(body.target ?? {}, rules);
      if (url.pathname === '/api/plan') {
        const input = body.target ?? {};
        return send(200, { ...applyDecision(getPlan(account, input, rules), body.demo ? null : study?.advice(), input.route),
          snapshot: snapshot() });
      }
      if (url.pathname === '/api/pairs') return send(200, {
        a: specificPair(account, target.traineeId, body.a?.[0], body.a?.[1], target, rules),
        b: specificPair(account, target.traineeId, body.b?.[0], body.b?.[1], target, rules),
      });
      if (url.pathname === '/api/veteran') return send(200, veteranEvaluation(account, body.key, target, rules));
      if (url.pathname === '/api/support-tiers') return send(200, supportTiers(account, rules, body.tier ?? {}));
      if (url.pathname === '/api/explain') {
        if (typeof body.question !== 'string' || !body.question.trim() || body.question.length > 1000) throw new Error('Enter a question up to 1000 characters.');
        const tier = supportTierQuestion(body.question);
        if (tier) return send(200, { mode: 'engine', tierList: supportTiers(account, rules, tier),
          facts: {}, sources: [{ title: 'GameTora · Support Cards', url: 'https://gametora.com/umamusume/supports' }] });
        const history = Array.isArray(body.history) ? body.history.slice(-2).filter(item => typeof item === 'string').map(item => item.slice(0, 500)) : [];
        const broad = /co (teraz|robić|robic|dalej)|what (now|next|should i do)|stan.*konta/i.test(body.question);
        const input = broad ? { ...body.target, purpose: 'account' } : body.target ?? {};
        const useModel = body.useModel === true;
        const endpoint = useModel ? await ai.connect() : null;
        const selected = applyDecision(getPlan(account, input, rules), body.demo ? null : study?.advice(), broad ? null : input.route);
        const response = await explain(selected, body.question, body.language, useModel, endpoint, account, rules, history);
        return send(200, { ...response, modelError: response.modelError || (useModel && !endpoint),
          recentStudy: body.demo ? [] : study?.findings(body.question, selected.target) ?? [] });
      }
      if (url.pathname === '/api/simulate') {
        if (simulating) return send(409, { error: 'Simulation already running.' });
        simulating = true;
        try { return send(200, await simulate(engine?.file, body, rules, runWorker)); }
        finally { simulating = false; }
      }
      if (url.pathname === '/api/race-lab') {
        if (simulating) return send(409, { error: 'Simulation already running.' });
        simulating = true;
        try {
          const report = await simulateVeteran(engine, body, account, rules, runWorker);
          const reportId = randomBytes(12).toString('hex');
          raceReports.set(reportId, { report, demo: body.demo === true });
          if (raceReports.size > 6) raceReports.delete(raceReports.keys().next().value);
          const { comparison, ...view } = report;
          const skills = Object.values(rules.skills).filter(skill => engine.skillData[skill.id] && (!skill.inheritedId || skill.inheritedFrom))
            .map(({ id, name, inheritedFrom }) => ({ id, name, inherited: Boolean(inheritedFrom) }));
          return send(200, { ...view, comparisonSkills: skills, reportId, snapshot: snapshot() });
        } finally { simulating = false; }
      }
      if (url.pathname === '/api/race-explain') {
        const race = raceReports.get(body.reportId);
        if (!race || race.demo !== (body.demo === true)) throw new Error('Run Race Lab again to refresh the report.');
        return send(200, await explainRace(race.report, ai));
      }
      if (url.pathname === '/api/veteran-ab') {
        if (simulating) return send(409, { error: 'Simulation already running.' });
        const report = raceReports.get(body.reportId);
        if (!report || report.demo !== (body.demo === true) || !report.report.comparison) throw new Error('Run Race Lab first.');
        if (![body.skillA, body.skillB].every(id => Object.hasOwn(engine.skillData, Number(id)))) throw new Error('Choose two supported skills.');
        simulating = true;
        try { return send(200, await simulate(engine?.file, { ...body, race: report.report.comparison, runner: 0 }, rules, runWorker)); }
        finally { simulating = false; }
      }
      return send(404, { error: 'Unknown endpoint.' });
    } catch (error) {
      const publicMessage = error instanceof TypeError || error instanceof SyntaxError || error.code ?
        'The request could not be completed. Check the file format and local connection.' : error.message;
      if (!res.headersSent) send(400, { error: publicMessage });
      else res.end();
    }
  });
  const interval = setInterval(() => {
    if (store.settings().auto) store.refresh().catch(() => {});
  }, 4000);
  interval.unref();
  const catalogTimer = setInterval(() => refreshCatalog().catch(() => {}), 25000);
  catalogTimer.unref();
  const studyTimer = setInterval(() => studySkills().catch(() => {}), 4500);
  studyTimer.unref();
  function shutdown() {
    if (stopping) return;
    stopping = true;
    stopWorkers.abort();
    live.stop();
    ai.stop();
    art.close();
    onlineArt.close();
    server.close();
  }
  server.once('close', () => { clearInterval(interval); clearInterval(catalogTimer); clearInterval(studyTimer);
    stopWorkers.abort();
    study?.close(); ai.stop(); live.stop(); art.close(); onlineArt.close(); research?.close(); });
  await new Promise((yes, no) => {
    server.once('error', no);
    server.listen(port, '127.0.0.1', yes);
  });
  live.refresh();
  refreshCatalog().catch(() => {});
  studySkills().catch(() => {});
  return { server, shutdown, url: 'http://127.0.0.1:' + server.address().port };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const open = process.argv.includes('--open');
    let url = 'http://127.0.0.1:' + Number(process.env.UMA_PORT ?? 4149);
    const existing = open && await fetch(url + '/api/health', { signal: AbortSignal.timeout(800), redirect: 'error' })
      .then(response => response.ok ? response.json() : null).catch(() => null);
    if (existing?.app !== 'uma-companion' || existing.stopping) {
      const app = await createApp();
      process.once('SIGINT', app.shutdown);
      process.once('SIGTERM', app.shutdown);
      url = app.url;
      console.log('Uma Companion · ' + app.url);
    }
    if (open && process.platform === 'win32') execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true });
  } catch (error) {
    console.error('Uma Companion could not start: ' + (error.code ?? error.message));
    process.exitCode = 1;
  }
}
