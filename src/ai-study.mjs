import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { STYLES } from './catalog.mjs';
import { auditGameKnowledge, installedSkillFacts, installedStudyPage } from './game-knowledge.mjs';
import { structuredModel } from './structured-model.mjs';
import { decisionKey, decisionRoutes } from './planner.mjs';
import { roadmapOptions, summarizeRoadmap } from './account-roadmap.mjs';
import { supportFacts } from './support-mechanics.mjs';

const modes = ['reference', 'debuff', 'reference-wet', 'debuff-wet'];
const named = node => node && (node.name + (node.variant ? ' [' + node.variant + ']' : ''));
const choose = (list, index) => list[index % list.length];
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 24);
const clock = () => new Date().toISOString();
const decisionSchema = (options, reasons) => ({
  required: ['option', 'reason'],
  properties: { option: { enum: options }, reason: { enum: reasons } },
});
const reasons = ['inheritance', 'synergy', 'debuff', 'course', 'coverage', 'verify'];
const tactics = ['match-deadline', 'branch-quality', 'long-term', 'pursue-target'];
const interpretations = {
  test: 'test-on-veteran',
  context: 'keep-for-this-context',
  pair: 'keep-pair-hypothesis',
  retest: 'retest-with-other-conditions',
};

function summarizeStudy(entry) {
  const { result } = entry;
  const ids = entry.ids;
  const samples = result.samples;
  const outcomes = result.singles ? result.singles.map(row => ({ id: row.id, name: row.name,
    activated: row.activation[0], gain: row.gain })) : [...ids].sort((a, b) => a - b).map((id, i) => ({
    id, name: result.skills[i], activated: result.both.activation[i], gain: [result.a, result.b][i].gain,
  }));
  return { course: entry.course, style: entry.style, field: entry.field, skills: outcomes.map(row => row.name),
    activated: outcomes.map(row => row.activated), outcomes, gain: result.both?.gain ?? null, n: samples };
}

function migrateStudies(db) {
  const correct = (select, update) => {
    for (const { id, data } of db.prepare(select).iterate()) {
      const entry = JSON.parse(data);
      if (!entry.ids || !entry.result || entry.short?.outcomes) continue;
      entry.short = summarizeStudy(entry);
      db.prepare(update).run(JSON.stringify(entry), id);
    }
  };
  if (db.prepare("SELECT 1 FROM study_state WHERE key='skillOutcomeSchema'").get()) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    correct('SELECT key AS id, data FROM studies', 'UPDATE studies SET data=? WHERE key=?');
    correct("SELECT seq AS id, item AS data FROM study_log WHERE kind='finding'", 'UPDATE study_log SET item=? WHERE seq=?');
    db.exec("INSERT OR REPLACE INTO study_state VALUES('skillOutcomeSchema','1'); COMMIT");
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function possibleExperiments(catalog, raw, research, cursor, seen, note = '') {
  const { courses, skills, engines } = research.universe(catalog);
  if (!courses.length || skills.length < 2) return [];
  const skillSet = new Set(skills);
  const cupCourses = Object.values(catalog.events).filter(event => event.start >= catalog.asOf)
    .sort((a, b) => a.start.localeCompare(b.start)).map(event => courses.find(course => course.id === event.courseId)).filter(Boolean);
  const representatives = ['Sprint', 'Mile', 'Medium', 'Long'].flatMap(distance => ['Turf', 'Dirt']
    .map(surface => courses.find(row => row.distance === distance && row.surface === surface)).filter(Boolean));
  const owned = new Set(raw.runs.map(run => run.cardId));
  const inherited = [...new Set([900201, ...Object.values(catalog.characters).filter(row => owned.has(row.id))
    .map(row => catalog.skills[row.uniqueId]?.inheritedId)])].filter(id => skillSet.has(id));
  const pairs = [[200012, 201601], [201601, 201262], [900201, 201251], [900201, 201601], [201161, 201441]]
    .filter(pair => pair.every(id => skillSet.has(id)));
  const track = cupCourses[0] ?? courses[0];
  const priority = note.toLowerCase();
  const priorityStyle = STYLES.find(style => priority.includes(style.toLowerCase()));
  const priorityCourse = courses.find(course => priority.includes(course.name.split(' · ')[0].toLowerCase()) ||
    (priority.includes(course.distance.toLowerCase()) && (!priority.includes('dirt') || course.surface === 'Dirt')));
  const prioritySkills = skills.filter(id => catalog.skills[id].name.length >= 4 && priority.includes(catalog.skills[id].name.toLowerCase())).slice(0, 4);
  const proposed = new Map();
  for (let offset = 0; offset < 22 && proposed.size < 8; offset++) {
    const epoch = cursor + offset;
    const styles = STYLES;
    const rotating = choose(courses, Math.floor(epoch / modes.length));
    const representative = choose(representatives.length ? representatives : courses, epoch);
    const format = (course, style, field, ids, kind, focus) => ({ courseId: course.id, course: course.name, style, field, ids, kind, focus });
    const candidates = [
      format(track, choose(styles, Math.floor(epoch / 4)), choose(modes, epoch),
        inherited.length ? Array.from({ length: Math.min(4, inherited.length) }, (_, i) => choose(inherited, epoch + i)) :
          [choose(skills, epoch)], 'single', 'inheritance'),
      format(representative, choose(styles, epoch + Math.floor(epoch / 8)), choose(modes, Math.floor(epoch / 2)),
        Array.from({ length: 4 }, (_, i) => choose(skills, epoch * 4 + i)), 'single', 'coverage'),
      format(rotating, choose(styles, epoch), choose(modes, epoch + 1),
        Array.from({ length: 4 }, (_, i) => choose(skills, epoch * 5 + 13 + i)), 'single', 'course'),
    ];
    if (priorityCourse || priorityStyle || prioritySkills.length) {
      candidates.unshift(format(priorityCourse ?? track, priorityStyle ?? choose(styles, epoch), choose(modes, epoch),
        prioritySkills.length ? prioritySkills : Array.from({ length: 4 }, (_, i) => choose(skills, epoch * 4 + i)), 'single', 'coverage'));
    }
    if (pairs.length) candidates.push(format(epoch % 3 ? track : representative,
      epoch % 3 ? 'Front Runner' : choose(styles, epoch), choose(modes, epoch), choose(pairs, epoch), 'pair', 'synergy'));
    if (inherited.length) {
      const a = choose(inherited, epoch);
      const b = choose(skills, epoch * 11 + 31);
      if (a !== b && catalog.skills[b].inheritedId !== a && catalog.skills[a].inheritedFrom !== b) {
        candidates.push(format(track, choose(styles, Math.floor(epoch / 4)), choose(modes, epoch + 1),
          [a, b], 'pair', 'debuff'));
      }
    }
    for (const candidate of candidates) {
      const key = hash([catalog.gameVersion, catalog.version, engines, candidate.kind, candidate.ids,
        candidate.courseId, candidate.style, candidate.field]);
      if (!seen(key)) proposed.set(key, { ...candidate, key, epoch });
    }
  }
  return [...proposed.values()].slice(0, 8).map((row, i) => ({ ...row, option: 'T' + (i + 1) }));
}

function accountOptions(plan) {
  return decisionRoutes(plan).map(route => {
    const first = route.steps[0];
    const branch = route.upgrade;
    return { id: route.id, role: first.role, trainee: named(first.trainee), parents: first.parents.map(named),
      careers: route.careers, keep: first.keep, scoreGain: route.gain,
      ...(branch && { replace: named(branch.current), donor: named(branch.donor), slot: branch.slot,
        g1Delta: branch.g1, whiteDelta: branch.white, distanceStars: branch.distanceStars }) };
  });
}

function interpretationsFor(result) {
  if (result.singles) {
    const strong = result.singles.filter(row => row.activation[0] > 0 && row.gain >= 0.045)
      .sort((a, b) => b.gain - a.gain).slice(0, 3);
    return [...strong.map(row => ({ id: 'skill-' + row.id, type: interpretations.test, skill: row.name,
      activation: row.activation[0], gain: row.gain })),
    { id: 'context', type: interpretations.context }, { id: 'retest', type: interpretations.retest }];
  }
  const activationGain = Math.max(result.both.activation[0] - result.a.activation[0], result.both.activation[1] - result.b.activation[0]);
  return [...(result.synergy > 0.025 && activationGain > 0 ? [{ id: 'pair', type: interpretations.pair,
    activationGain, gain: result.synergy }] : []),
  { id: 'context', type: interpretations.context }, { id: 'retest', type: interpretations.retest }];
}

export function aiStudy(directory, { model, research, engine, catalog, account, installation, plan, accountPlan, onEvidence }) {
  const db = new DatabaseSync(join(directory, 'ai-study.sqlite'));
  db.exec(`CREATE TABLE IF NOT EXISTS study_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS study_log (seq INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, item TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS studies (key TEXT PRIMARY KEY, at TEXT NOT NULL, build TEXT NOT NULL, data TEXT NOT NULL);`);
  migrateStudies(db);
  const read = db.prepare('SELECT value FROM study_state WHERE key=?');
  const write = db.prepare('INSERT OR REPLACE INTO study_state VALUES(?,?)');
  const get = (key, fallback) => JSON.parse(read.get(key)?.value ?? 'null') ?? fallback;
  const set = (key, value) => write.run(key, JSON.stringify(value));
  const seen = db.prepare('SELECT 1 FROM studies WHERE key=?');
  const insert = db.prepare('INSERT OR REPLACE INTO studies VALUES(?,?,?,?)');
  const log = db.prepare('INSERT INTO study_log(at, kind, item) VALUES(?,?,?)');
  const tail = db.prepare('SELECT seq, at, kind, item FROM study_log ORDER BY seq DESC LIMIT ?');
  const tally = db.prepare('SELECT COUNT(*) AS count FROM studies');
  const breadth = db.prepare(`SELECT COUNT(DISTINCT json_extract(data, '$.courseId')) AS courses FROM studies WHERE build=?`);
  const distinctSkills = db.prepare(`SELECT COUNT(DISTINCT value) AS skills FROM studies, json_each(studies.data, '$.ids') WHERE build=?`);
  const recent = db.prepare('SELECT data FROM studies ORDER BY at DESC LIMIT ?');
  const count = () => tally.get().count;
  const infer = structuredModel(model);
  const abort = new AbortController();
  let busy = false;
  let stage = 'starting';
  let active;
  let retryAt = 0;
  let lastAudit;
  let audit;
  let closed = false;
  let pointer = get('cursor', 0);
  let paused = get('paused', false);
  let stopAfter = get('stopAfter', null);
  let notes = get('notes', []);
  let advice = get('advice', null);
  let lastAdvice = get('lastAdvice', -1);
  let lastSourceStudy = get('lastSourceStudy', -1);
  let roadmap = get('roadmap', null);
  let nextRoadmapAt = 0;
  const roadmapKey = (rules, roster) => hash([rules.gameVersion, rules.version, rules.asOf, roster.imports, notes.at(-1)?.at,
    Math.floor(Date.now() / (6 * 60 * 60_000))]);
  const record = (kind, data) => {
    if (!closed) log.run(clock(), kind, JSON.stringify(data));
  };
  function index() {
    const rules = catalog();
    const installed = installation();
    const roster = account();
    const stamp = [rules.version, installed?.stamp, roster].join('/');
    if (!lastAudit || lastAudit.stamp !== stamp || lastAudit.roster !== roster) {
      audit = auditGameKnowledge(installed, rules, engine, roster);
      lastAudit = { stamp, roster };
    }
    return audit;
  }
  async function review() {
    const current = plan();
    const options = accountOptions(current);
    if (!options.length) return;
    const supportOptions = decisionRoutes(current).flatMap(route => route.steps[0].modes.auto.deck.cards.map(card => ({ ...card, route: route.id })))
      .filter(card => !card.borrowed && Number.isInteger(card.level))
      .map((card, i) => ({ option: 'S' + (i + 1), name: card.name, level: card.level, cap: ({ 1: 20, 2: 25, 3: 30 })[card.rarity] + 5 * card.limitBreak,
        lb: card.limitBreak, route: card.route }))
      .filter(card => card.level < card.cap);
    const roster = account().runs.filter(run => run.presence !== 'historical' && run.selection === 'owned' && [current.target.style, current.target.surface, current.target.distance]
      .every(aptitude => ['A', 'S'].includes(run.aptitudes?.[aptitude])))
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).filter((run, i, rows) =>
        rows.findIndex(other => other.cardId === run.cardId) === i).slice(0, 5)
      .map((run, i) => ({ option: 'V' + (i + 1), key: run.key, name: named(catalog().characters[run.cardId]),
        rating: run.rating, stats: run.stats, aptitude: run.aptitudes[current.target.distance] })).filter(row => row.name);
    const skills = (current.compare?.[0]?.skillRows ?? []).filter(row => row.fit.measured && row.slot < 2)
      .slice(0, 6).map(row => ({ name: row.name, activation: row.fit.measured.activation, gain: row.fit.measured.gain,
        samples: row.fit.measured.samples }));
    const build = catalog().gameVersion;
    const learned = recent.all(35).map(row => JSON.parse(row.data))
      .filter(row => row.build === build && row.courseId === current.target.courseId && row.style === current.target.style)
      .slice(0, 4).map(row => ({ ...row.short, conclusion: row.conclusion?.type }));
    const schema = {
      required: ['option', 'reason', 'support', 'veteran', 'question'],
      properties: { ...decisionSchema(options.map(option => option.id), tactics).properties,
        support: { enum: ['none', ...supportOptions.map(row => row.option)] },
        veteran: { enum: ['none', ...roster.map(row => row.option)] },
        question: { enum: ['none', 'deadline-or-foundation', 'prioritize-style'] } },
    };
    const reply = await infer('Choose one legal career route, one owned underleveled support to prioritize or none, and one veteran to benchmark or none. ' +
      'A tight Champions Meeting deadline favors a viable final now. With time to improve, evaluate the cost of rebuilding the branch and ' +
      'great-grandparent foundations. For the veteran, weigh distance aptitude and stats. Ask one question only if an owner priority is genuinely unclear, otherwise choose none. ' +
      'Keep working even if the answer is not yet available. Use the factual candidates only. Return JSON.', {
      goal: current.target.event ?? current.target.focus, date: catalog().asOf, style: current.target.style, options, supportOptions, roster,
      inheritedSkillEvidence: skills, relevantResearch: learned,
      directions: notes.slice(-2).map(row => row.text),
    }, schema, { maxTokens: 105, signal: abort.signal });
    if (closed) return;
    const option = options.find(row => row.id === reply.option);
    if (!option || !tactics.includes(reply.reason)) throw new Error('Invalid career choice.');
    advice = { selected: option, options, context: decisionKey(current), build, reason: reply.reason,
      support: supportOptions.find(row => row.option === reply.support && row.route === option.id) ?? null,
      veteran: roster.find(row => row.option === reply.veteran) ?? null,
      question: ['deadline-or-foundation', 'prioritize-style'].includes(reply.question) ? reply.question : null,
      at: clock(), goal: current.target.event?.name ?? current.target.focus, courseId: current.target.courseId };
    set('advice', advice);
    lastAdvice = count();
    set('lastAdvice', lastAdvice);
    record('advice', { choice: option.role, trainee: option.trainee, careers: option.careers });
  }
  async function reviewRoadmap(rules, raw) {
    if (!accountPlan) return;
    const context = roadmapKey(rules, raw);
    if (roadmap?.context !== context) {
      roadmap = { context, build: rules.gameVersion, catalog: rules.version, entries: [], pending: 0, watch: [] };
    }
    const current = plan();
    const proposals = roadmapOptions(current, accountPlan.account(), rules);
    const finished = new Set(roadmap.entries.map(row => row.goal.id));
    const options = proposals.options.filter(row => !finished.has(row.id));
    roadmap = { ...roadmap, pending: options.length, watch: proposals.watch };
    if (!options.length) { set('roadmap', roadmap); return; }
    stage = 'roadmap';
    const reply = await infer('Choose one account project to evaluate next. Consider the next confirmed race, two to three months of parent reuse, ' +
      'the missing Team Trials slots and the time cost of Parent, GP and GGP generations. JP forecasts are watch items only. ' +
      'Use only given options. Treat positive projected gains as conditional on the required rolls. Return JSON.', {
      options, owner: notes.slice(-2).map(row => row.text), completed: roadmap.entries.map(row =>
        ({ goal: row.goal.profile, reason: row.reason, result: row.result.status, careers: row.result.careers,
          gain: row.result.gain, beneficiaries: row.result.beneficiaries?.slice(0, 3) })),
      upcoming: proposals.watch, active: current.target.event ?? current.target.focus,
    }, decisionSchema(options.map(option => option.id), tactics), { maxTokens: 85, signal: abort.signal });
    if (closed || paused) return;
    const goal = options.find(row => row.id === reply.option);
    if (!goal || !tactics.includes(reply.reason)) throw new Error('Invalid account project.');
    if (roadmapKey(catalog(), account()) !== context) return;
    const result = goal.input ? await accountPlan.project(goal, abort.signal) : summarizeRoadmap(goal, current, accountPlan.account(), rules);
    if (closed || paused || roadmapKey(catalog(), account()) !== context) return;
    const entry = { goal, result, reason: reply.reason, at: clock() };
    roadmap = { ...roadmap, pending: options.length - 1, entries: [...roadmap.entries, entry] };
    set('roadmap', roadmap);
    record('roadmap', { name: result.first ?? goal.name ?? goal.profile, profile: goal.profile, role: result.status,
      careers: result.careers, reason: reply.reason, build: rules.gameVersion });
  }
  async function inspectSource() {
    const phase = Math.floor(count() / 4);
    const topic = ['skills', 'supports', 'trainees'][phase % 3];
    const size = ({ skills: index().master.skill_data, supports: index().master.support_card_data,
      trainees: index().master.card_data })[topic];
    const offset = (Math.floor(phase / 3) * 7) % Math.max(1, size ?? 1);
    const rows = installedStudyPage(installation(), topic, offset);
    const rules = catalog();
    const records = rows.map(row => ({ ...row,
      knownGlobal: Boolean(({ skills: rules.skills, supports: rules.supports, trainees: rules.characters })[topic][row.id]),
      ...(topic === 'supports' && rules.supports[row.id]?.effectSource ? { factsAtMLB: supportFacts(rules.supports[row.id], 35 + row.rarity * 5),
        hints: rules.supports[row.id].hints.slice(0, 6) } : {}),
      modeled: topic === 'skills' && Boolean(engine?.skillData[row.id]),
      condition: row.condition?.slice(0, 100),
    }));
    if (!records.length) return;
    stage = 'reading-master';
    const picks = records.map(row => String(row.id));
    const reply = await infer('Study this page of directly installed Umamusume Global data. Choose one useful record and one reason. ' +
      'Raw master rows can be staged or unmodeled. Identify useful hypotheses without claiming tested performance. Return only JSON.', {
      topic, priority: notes.at(-1)?.text, data: records,
    }, decisionSchema(picks, reasons), { maxTokens: 70, signal: abort.signal });
    const row = records.find(entry => String(entry.id) === reply.option);
    if (closed || !row || !reasons.includes(reply.reason)) return;
    record('source', { ...row, topic, reason: reply.reason, build: index().build });
    lastSourceStudy = count();
    set('lastSourceStudy', lastSourceStudy);
  }
  async function tick() {
    if (busy || closed || paused || Date.now() < retryAt) return;
    if (!model.available) { stage = 'model-unavailable'; return; }
    const rules = catalog();
    const raw = account();
    if (rules.version === 'unconfigured') { stage = 'waiting-data'; return; }
    busy = true;
    try {
      if (!advice || (count() - lastAdvice >= 5)) {
        stage = 'reviewing';
        try { await review(); } catch { if (!closed) record('review-retry', {}); }
      }
      if (closed || paused) return;
      if (accountPlan && Date.now() >= nextRoadmapAt && (roadmap?.pending !== 0 ||
          roadmap.context !== roadmapKey(rules, raw))) {
        nextRoadmapAt = Date.now() + (research ? 45_000 : 10_000);
        try { await reviewRoadmap(rules, raw); } catch { if (!closed) record('roadmap-retry', {}); }
      }
      if (closed || paused) return;
      if (!research || !engine) { stage = 'running'; return; }
      if (count() >= 4 && count() % 4 === 0 && lastSourceStudy !== count()) {
        await inspectSource().catch(() => {});
      }
      if (closed || paused) return;
      const options = possibleExperiments(rules, raw, research, pointer, key => Boolean(seen.get(key)), notes.at(-1)?.text);
      if (!options.length) { stage = 'queue-empty'; return; }
      stage = 'choosing';
      const ids = [...new Set(options.flatMap(row => row.ids))];
      const fromGame = installedSkillFacts(installation(), ids);
      const description = id => {
        const skill = rules.skills[id];
        const data = fromGame.get(id);
        return { id, name: skill.name, inherited: Boolean(skill.inheritedFrom),
          condition: String(data?.condition ?? skill.condition ?? '').slice(0, 110),
          prerequisite: String(data?.prerequisite ?? '').slice(0, 65), effect: data?.effectType ?? skill.primaryEffect?.type };
      };
      const reply = await infer('You are the local Umamusume Global research controller. Pick exactly one proposed controlled simulation. ' +
        'Use owner priorities, direct game conditions, recent evidence, track, style and rival debuffs. Prefer results that change a practical decision. ' +
        'Periodically explore uncovered conditions. Choose the option and a reason from the allowed enum. Return JSON.', {
        priorities: notes.slice(-3).map(row => row.text), build: index().build,
        evidence: tail.all(16).filter(row => row.kind === 'finding').map(row => JSON.parse(row.item))
          .filter(row => row.build === rules.gameVersion).slice(0, 3).map(row => row.short),
        skills: ids.map(description), tests: options.map(({ option, kind, course, style, field, ids: skills, focus }) =>
          ({ option, kind, course, style, field, skills, focus })),
      }, decisionSchema(options.map(row => row.option), reasons), { maxTokens: 75, signal: abort.signal });
      if (closed || paused) return;
      const picked = options.find(row => row.option === reply.option);
      if (!picked || !reasons.includes(reply.reason)) throw new Error('Model selected an invalid experiment.');
      active = { ...picked, skills: picked.ids.map(id => rules.skills[id].name), reason: reply.reason };
      stage = 'simulating';
      record('decision', active);
      const input = { courseId: picked.courseId, style: picked.style, field: picked.field };
      const result = picked.kind === 'pair' ? await research.synergy(rules, {
        ...input, a: picked.ids[0], b: picked.ids[1], background: 'greens',
      }) : await research.single(rules, { ...input, ids: picked.ids });
      if (closed) return;
      const short = summarizeStudy({ ...active, result });
      stage = 'interpreting';
      const conclusions = interpretationsFor(result);
      let conclusion;
      try {
        const answer = await infer('Choose a supported practical interpretation of these measurements. Take sample size, skill activation, ' +
          'opponent debuffs and RNG seriously. Choose retest when context or interactions remain uncertain. Return only the allowed conclusion code.', {
          options: conclusions, conditions: short, results: result,
        }, { required: ['option'], properties: { option: { enum: conclusions.map(row => row.id) } } },
        { maxTokens: 55, signal: abort.signal });
        conclusion = conclusions.find(row => row.id === answer.option);
      } catch {
        // The measured result remains useful even when a model request times out.
      }
      if (closed) return;
      const entry = { ...active, result, short, conclusion, build: rules.gameVersion, catalog: rules.version,
        engine: engine.version, engineData: engine.settings?.dataSignature, formula: 1 };
      insert.run(picked.key, clock(), rules.gameVersion ?? '', JSON.stringify(entry));
      record('finding', entry);
      onEvidence();
      pointer++;
      set('cursor', pointer);
      if (stopAfter !== null && count() >= stopAfter) {
        paused = true; stopAfter = null;
        set('paused', paused); set('stopAfter', stopAfter);
      }
      stage = 'running';
    } catch {
      if (!closed) {
        record('retry', { phase: stage });
        stage = 'retry';
        retryAt = Date.now() + 12000;
        pointer++;
        set('cursor', pointer);
      }
    } finally { active = null; busy = false; }
  }
  return {
    tick, advice: () => advice, roadmap: () => roadmap, paused: () => paused,
    findings(question, target) {
      const wanted = String(question).toLowerCase();
      return recent.all(100).map(row => JSON.parse(row.data)).filter(row => row.build === catalog().gameVersion && (
        row.skills.some(skill => wanted.includes(skill.toLowerCase())) ||
        (row.courseId === target.courseId && row.style === target.style && /synergi|debuff|badani|symul|research/i.test(wanted))))
        .slice(0, 3).map(row => ({ ...row.short, build: row.build, engine: row.engine, conclusion: row.conclusion, synergy: row.result.synergy }));
    },
    status(search = '', kind = '', limit = 16) {
      const build = catalog().gameVersion ?? '';
      const entries = search || kind || limit > 16 ? db.prepare(`SELECT seq, at, kind, item FROM study_log
        WHERE (?='' OR kind=?) AND (?='' OR instr(lower(item),lower(?))>0) ORDER BY seq DESC LIMIT ?`)
        .all(kind, kind, search, search, Math.min(120, Math.max(16, limit))) : tail.all(16);
      return { status: paused ? 'paused' : !model.available ? 'engine-only' : stage, active, studies: count(), samples: research?.info().seeds,
        measurements: research?.info().cases, coverage: index(), advice, roadmap, notes, remaining: stopAfter === null ? null : Math.max(0, stopAfter - count()),
        tested: { ...breadth.get(build), ...distinctSkills.get(build) }, runtime: model.info?.(),
        activity: entries.map(row => ({ ...row, item: JSON.parse(row.item) })) };
    },
    control(input) {
      if (typeof input.paused === 'boolean') { paused = input.paused; set('paused', paused); }
      if (input.budget === null || (Number.isInteger(input.budget) && input.budget >= 1 && input.budget <= 5000)) {
        stopAfter = input.budget === null ? null : count() + input.budget;
        set('stopAfter', stopAfter);
      }
      if (typeof input.note === 'string') {
        const text = input.note.trim().slice(0, 500);
        if (text) {
          notes = [...notes, { at: clock(), text }].slice(-8);
          set('notes', notes);
          record('priority', { text });
          lastAdvice = -5;
        }
      }
    },
    close() { closed = true; abort.abort(); db.close(); },
  };
}
