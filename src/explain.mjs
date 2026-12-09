import { scenarioEvidence } from './scenario.mjs';
export const knowledgeVersion = 'global-2026-12-05.v3';

const notes = [
  {
    tags: /\bss\b|\bura\b|scenar|concert|grandmaster|white|biał/i,
    title: 'Observed spark generation rates', url: 'https://uma.moe/research/spark_generation/',
    text: 'SS is relevant to the star-quality distribution of ordinary white sparks. Eligibility and generation are separate: an eligible skill still needs its own roll. The starting aptitude needed for a pink spark is evaluated at the end of the run. Blue spark star quality depends on the contributing stat. Saved roster ratios mix training modes and do not estimate the probability of a fresh Independent Training run.',
  },
  {
    tags: /g1|affinity|zgodn|parent|inspir|spar[kc]/i,
    title: 'Cygames inheritance patent', url: 'https://patents.google.com/patent/JP2022128455A/en',
    text: 'Cygames describes an inheritance lottery weighted by compatibility. The patent is evidence of a design and does not establish exact odds on the installed build.',
  },
  {
    tags: /g1|affinity|zgodn|race|wyścig|rodow|parent/i,
    title: 'Global affinity research', url: 'https://uma.moe/research/affinity',
    text: 'Game affinity can depend on the exact build and win saddle identifiers. Some special career instances use different saddle IDs. The companion displays a separate configured +3 per shared distinct nominal G1 on the five applicable links. Treat partial race data as a lower bound.',
  },
  {
    tags: /spark|inherit|inspir|g[gp]|rodow|aptitud/i,
    title: 'Sparks & Inheritance', url: 'https://uma.guide/guides/sparks',
    text: 'Two parents and four grandparents are active. Blue stats and pink starting aptitudes are calculated at setup. Direct parent green sparks give purchase hints at setup. Other hints depend on Inspiration. A new veteran must generate its own sparks to carry them forward.',
  },
  {
    tags: /skill|unique|track|tor|cm|champions/i,
    title: 'GameTora courses', url: 'https://gametora.com/umamusume/racetracks',
    text: 'Course geometry and skill conditions inform timing. Lane position and actual activation are uncertain; a compatible window is not a prediction of activation.',
  },
  {
    tags: /skill|unique|debuff|synergi|symul|angling/i,
    title: 'GlobalSim v77 validation', url: 'https://github.com/daftuyda/GlobalSim/blob/80b54cacf174b54ff6f7ca27ee7f88b5856c0bd1/docs/ACCURACY.md',
    text: 'Reference simulations compare seeded conditions using a versioned skill table. Results apply to the defined lineup and course.',
  },
  {
    tags: /deck|support|hint|auto|independent|tali|kart|rola/i,
    title: 'GameTora support cards', url: 'https://gametora.com/umamusume/supports',
    text: 'The card catalog separates hints and event skills. Card level is from the owned collection. The companion uses separate manual and Independent Training assumptions. The access numbers are heuristic and uncalibrated.',
  },
];

const plain = value => String(value ?? '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/g, ' ').trim();
const tokens = value => plain(value).split(' ').filter(token => token.length >= 4);

function lookup(question, catalog, account, target) {
  if (!catalog || !account) return null;
  const normalized = plain(question);
  const query = new Set(tokens(question));
  const score = name => {
    const text = plain(name);
    if (text.length >= 4 && normalized.includes(text)) return 12 + text.length / 10;
    const overlap = tokens(text).filter(token => query.has(token));
    return overlap.length >= 2 ? overlap.length : 0;
  };
  const match = rows => rows.map(row => ({ row, score: score(row.name) })).filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score).slice(0, 5).map(entry => entry.row);
  const foundSkills = match(Object.values(catalog.skills));
  const ownedCards = new Map((account.supports ?? []).map(row => [row.id, row]));
  const availableSupports = Object.values(catalog.supports);
  const foundIds = new Set(foundSkills.map(skill => skill.id));
  const teaches = availableSupports.filter(card => [...(card.hints ?? []), ...(card.events ?? [])].some(id => foundIds.has(id)))
    .sort((a, b) => (ownedCards.get(b.id)?.level ?? -1) - (ownedCards.get(a.id)?.level ?? -1));
  const foundSupports = [...new Set([...match(availableSupports), ...teaches])].slice(0, 5);
  const support = foundSupports.map(card => {
    const owned = account.supports?.find(row => row.id === card.id);
    const skills = ids => (ids ?? []).map(id => catalog.skills[id]?.name).filter(Boolean).slice(0, 10);
    return { name: card.name, level: owned?.level ?? null, owned: account.supports === null ? null : Boolean(owned),
      hints: skills(card.hints), events: skills(card.events) };
  });
  return {
    skills: foundSkills.map(skill => ({ name: skill.name, sp: skill.sp, conditions: skill.condition, effect: skill.primaryEffect,
      inherited: Boolean(skill.inheritedFrom), course: catalog.courses[target.courseId]?.name,
      measured: catalog.skillEvidence?.[target.courseId + '/' + target.style + '/' + skill.id] })),
    support,
    races: match(Object.values(catalog.races)).map(race => ({ name: race.name, grade: race.grade, distance: race.distance, surface: race.surface })),
    trainees: match(Object.values(catalog.characters)).map(character => ({ name: character.name, variant: character.variant, aptitudes: character.aptitudes })),
    veterans: match(account.runs).map(run => ({
      name: run.name, variant: run.variant, rating: run.rating, aptitudes: run.aptitudes, stats: run.stats,
      sparks: run.sparks.slice(0, 10).map(({ name, stars }) => ({ name, stars })),
    })),
    futureCM: /cm|champions|jp|przysz|kalendar|pisces/i.test(question) ? {
      announced: Object.values(catalog.events).filter(row => row.status === 'announced'),
      projections: catalog.future?.cm.slice(0, 5),
    } : undefined,
  };
}

export function explanationContext(plan, question, account = null, catalog = null, history = []) {
  const query = [question, ...history.slice(-2)].join(' ');
  const found = notes.filter(source => source.tags.test(query));
  const sources = [...(found.length ? found : notes)].slice(0, 5).map(({ title, url, text }) => ({ title, url, text }));
  const facts = {
    status: plan.status, focus: plan.target.focus, style: plan.target.style, distance: plan.target.distance,
    surface: plan.target.surface, trainee: plan.trainee?.name, coverage: plan.coverage, careers: plan.careers,
    competition: plan.target.event,
    gameBuild: catalog?.gameVersion,
    accountOverview: plan.overview,
    verifiedParenting: catalog?.parenting,
    branchUpgrade: plan.branchUpgrade ? { parent: plan.branchUpgrade.parent.name, donor: plan.branchUpgrade.donor.name,
      previous: plan.branchUpgrade.current?.name, slot: plan.branchUpgrade.slot, g1: plan.branchUpgrade.g1 } : null,
    scenarioEvidence: account && catalog ? scenarioEvidence(account, catalog, plan.steps?.[0]?.trainee ?? plan.trainee) : null,
    choices: plan.compare?.map(pair => ({
      parents: [pair.left.name, pair.right.name], score: pair.score, affinity: pair.relation.basePoints,
      sharedG1Points: pair.relation.g1Points, incomplete: pair.incomplete, usefulSparks: pair.breakdown,
    })),
    steps: plan.steps?.map(step => ({
      role: step.role, trainee: step.trainee.name, parents: step.parents.map(parent => ({ name: parent.name, rating: parent.rating })),
      keep: step.keep, independentDeck: step.modes.auto.deck.cards.map(card => ({ name: card.name, level: card.level, borrowed: card.borrowed })),
      scenario: step.modes.auto.agenda.scenario?.name, scenarioReason: step.modes.auto.scenarioEvidence?.reason,
      independenceAgenda: step.modes.auto.agenda.optional.map(({ race }) => race.name),
    })),
  };
  return { knowledgeVersion, sources, facts, catalogEvidence: lookup(query, catalog, account, plan.target) };
}

const topics = {
  scenario: /\bss\b|\bura\b|scenar|concert|grandmaster/i,
  rules: /affinity|zgodn|inspir|g1|dziedzic|roll|spark/i,
  support: /support|karta|kartę|tal[ię]|deck|hint/i,
  calendar: /kiedy|termin|kalendar|progno|forecast|\bjp\b|\bcm\b|pisces/i,
  skills: /skill|umiejętno|aktywac|unique|angling|debuff|synergi/i,
  plan: /plan|parent|dalej|konto|co teraz|what next|what should|next run/i,
  unknown: /a^/,
};

function renderAnswer(context, topic, language, question) {
  const { facts, catalogEvidence } = context;
  const english = language === 'en';
  const t = (pl, en) => english ? en : pl;
  const n = value => new Intl.NumberFormat(english ? 'en-GB' : 'pl-PL').format(value);
  const first = facts.steps?.[0];
  if (topic === 'scenario' && facts.scenarioEvidence) {
    const data = facts.scenarioEvidence;
    const relevant = data.rows.filter(row => row.account.count);
    const named = relevant.filter(row => /ura|grandmaster/i.test(row.name));
    const comparison = (/ura.*grandmaster|grandmaster.*ura/i.test(question) ? named : relevant)
      .map(row => row.name + ' ' + n(row.account.reached) + '/' + n(row.account.count)).join(' · ');
    const traineeRuns = data.rows.filter(row => row.trainee?.count).map(row =>
      row.name + ' ' + n(row.trainee.reached) + '/' + n(row.trainee.count)).join(' · ');
    return [
      first?.scenario ? t('Dla tego planu wybrany scenariusz to ', 'For this plan the chosen scenario is ') + first.scenario + '.' : '',
      t('Próg SS to ', 'The SS threshold is ') + n(data.minSS) + '.',
      comparison ? t('Zapisane runy SS+ / wszystkie w próbie · ', 'Saved runs at SS+ / all in the sample · ') + comparison + '.' : '',
      traineeRuns ? t('Wybrana trainee · ', 'Selected trainee · ') + traineeRuns + '.' : '',
      /\bura\b/i.test(question) ? t('Poprzednia wersja używała URA Finale z powodu pokrycia agendy.', 'The earlier version used URA Finale because its agenda was covered.') : '',
      t('Tryb zapisanych karier jest nieznany. SS sprzyja wyższym gwiazdkom białych sparków. Docelowy różowy spark nadal wymaga odpowiedniej aptitude oraz rolla.',
        'The training mode of the saved careers is unknown. SS favors higher star counts on white sparks. The target pink spark still depends on aptitude and its own roll.'),
    ].filter(Boolean).join('\n\n');
  }
  if (topic === 'calendar') {
    const pending = catalogEvidence?.futureCM?.announced ?? [];
    const confirmed = pending.map(row => row.name + ' · ' + new Date(row.startAt ?? row.start).toLocaleString(english ? 'en-GB' : 'pl-PL',
      { timeZone: 'Europe/Warsaw' })).join(' · ');
    const projected = catalogEvidence?.futureCM?.projections?.map(row => row.name + ' · ' + (row.estimatedStart ?? '—')).join(' · ');
    return [
      confirmed ? t('Potwierdzony Global · ', 'Confirmed Global · ') + confirmed : '',
      projected ? t('Prognozy z JP · ', 'JP-based projections · ') + projected : '',
    ].filter(Boolean).join('\n\n') || t('Brak dopasowania w aktualnym kalendarzu.', 'No match in the current calendar.');
  }
  if (topic === 'support' && catalogEvidence?.support.length) {
    return catalogEvidence.support.map(card => card.name + (card.owned ? ' Lv ' + (card.level ?? '—') : '') +
      (card.hints.length ? '\nHints · ' + card.hints.join(', ') : '') +
      (card.events.length ? '\nEvents · ' + card.events.join(', ') : '')).join('\n\n');
  }
  if (topic === 'skills' && catalogEvidence?.skills.length) {
    return catalogEvidence.skills.map(skill => skill.name + (skill.inherited ? ' · Inherited' : '') +
      (skill.sp ? ' · ' + n(skill.sp) + ' SP' : '') +
      (skill.conditions ? '\n' + t('Warunek w katalogu · ', 'Catalog condition · ') + skill.conditions : '') +
      (skill.measured ? '\n' + skill.course + ' · ' + facts.style + ' · ' +
        t('Test referencyjny · ', 'Reference test · ') + n(skill.measured.activation[0]) + '/' + n(skill.measured.samples) +
        ' · Δ ' + n(skill.measured.gain) + ' s' : '')).join('\n\n');
  }
  if (topic === 'rules') {
    const rules = facts.verifiedParenting;
    return [
      rules?.blue ? t('Startowe bonusy blue · parent ', 'Starting blue gains · parent ') + rules.blue[0].slice(1).join('/') +
        t(' · grandparent ', ' · grandparent ') + rules.blue[1].slice(1).join('/') + '.' : '',
      rules?.pink.length ? t('Próg podniesienia aptitude o 1/2/3/4 stopnie to ', 'Initial aptitude rises by 1/2/3/4 grades at ') +
        rules.pink.map(row => row.lower).join('/') + '★.' : '',
      facts.choices?.length ? t('Punkty modelu za wspólne G1 w czołowych parach · ', 'Modeled shared G1 points for the top pairs · ') +
        facts.choices.map(row => row.sharedG1Points).join(' / ') + '.' : '',
      t('Reguły startowe pochodzą z tabel Steam, gdy katalog zawiera master.mdb. Niepełna historia G1 daje dolną granicę w modelu.',
        'Starting rules come from the Steam tables when master.mdb is loaded. Incomplete G1 histories give a lower bound in the model.'),
    ].filter(Boolean).join('\n\n');
  }
  if (topic !== 'unknown' && first) return [
    t('Następny run · ', 'Next run · ') + first.trainee + (first.scenario ? ' · ' + first.scenario : '') + '.',
    facts.competition ? t('Cel · ', 'Goal · ') + facts.competition.name + ' · ' + facts.distance + ' ' + facts.surface + '.' : '',
    t('Parent 1 / Parent 2 · ', 'Parent 1 / Parent 2 · ') +
      first.parents.map(parent => parent.name + (parent.rating ? ' ' + n(parent.rating) : '')).join(' / ') + '.',
    first.keep?.pink ? t('Minimum do zachowania · ', 'Minimum to keep · ') + first.keep.pink + ' ' + first.keep.stars + '★.' : '',
    facts.branchUpgrade ? t('Możliwe ulepszenie gałęzi · ', 'Possible branch upgrade · ') + facts.branchUpgrade.parent +
      ' · GP ' + facts.branchUpgrade.slot + ' → ' + facts.branchUpgrade.donor + '.' : '',
  ].filter(Boolean).join('\n\n');
  return t('W dostępnych danych brakuje odpowiedzi na to pytanie.', 'The available data does not answer this question.');
}

export async function explain(plan, question, language, useModel, modelUrl = null, account = null, catalog = null, history = []) {
  const context = explanationContext(plan, question, account, catalog, history);
  const explicit = Object.entries(topics).find(([, pattern]) => pattern.test(question))?.[0];
  const fallback = explicit ?? Object.entries(topics).find(([, pattern]) => pattern.test(history.at(-1) ?? ''))?.[0] ?? 'unknown';
  const response = (mode, topic, modelError = false) => ({ mode, topic, modelError, ...context,
    answer: renderAnswer(context, topic, language, question) });
  if (!useModel || !modelUrl) return response('engine', fallback);
  const origin = new URL(modelUrl);
  if (origin.protocol !== 'http:' || origin.hostname !== '127.0.0.1' || origin.username || origin.password) {
    throw new Error('The local model URL must use http://127.0.0.1.');
  }
  try {
    const result = await fetch(new URL('/v1/chat/completions', origin), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        temperature: 0, max_tokens: 40,
        response_format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false,
          required: ['topic'], properties: { topic: { enum: Object.keys(topics) } } } },
        messages: [{
          role: 'system',
          content: 'Classify the last question in Polish or English about Umamusume. ' +
            'scenario: career scenarios or SS. rules: inheritance mechanics or affinity. support: decks and cards. ' +
            'calendar: competitions and dates. skills: skill effects or conditions. plan: what to run next. unknown: no match. Return only the topic.',
        }, { role: 'user', content: JSON.stringify({ priorQuestions: history.slice(-2), question }) }],
      }),
    });
    if (!result.ok) throw new Error('Model unavailable');
    const prediction = await result.json();
    const { topic } = JSON.parse(prediction.choices?.[0]?.message?.content);
    if (!Object.hasOwn(topics, topic)) throw new Error('Unknown answer topic');
    return response('model', explicit ?? topic);
  } catch {
    return response('engine', fallback, true);
  }
}
