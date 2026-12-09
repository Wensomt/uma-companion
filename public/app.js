import { mountReplay } from './race-replay.js';

const $ = selector => document.querySelector(selector);
const t = (pl, en) => language === 'pl' ? pl : en;
const escape = data => String(data ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const n = data => data === null || data === undefined ? '—' : new Intl.NumberFormat(language).format(data);
const ymd = date => date ? new Date(date).toLocaleString(language === 'pl' ? 'pl-PL' : 'en-GB', { timeZone: 'Europe/Warsaw' }) : '—';
const navs = [
  ['plan', '◈', 'Następny run', 'Next run'], ['roster', '◉', 'Veterans', 'Veterans'],
  ['cards', '▤', 'Support Cards', 'Support Cards'], ['lineage', '♧', 'Rodowody', 'Lineages'],
  ['analysis', '▥', 'Ocena i symulacja', 'Evaluation & simulation'], ['ask', '◇', 'Wyjaśnienia', 'Explanations'],
  ['study', '✳', 'Konsola AI', 'AI console'],
  ['tiers', '≡', 'Tier lista kart', 'Support tiers'], ['future', '◷', 'Kalendarz i JP', 'Calendar & JP'], ['data', '⇣', 'Import', 'Import'],
];
const styles = ['Front Runner', 'Pace Chaser', 'Late Surger', 'End Closer'];
const distances = ['Sprint', 'Mile', 'Medium', 'Long'];
let language = localStorage.getItem('uma-language') === 'en' ? 'en' : 'pl';
let demo = false;
let state;
let plan;
let compared;
let pairDraft = {};
let pickerSlot;
let evaluated;
let answer;
let conversation = [];
let simResult;
let raceResult;
let raceSettings;
let raceInsight;
let veteranAB;
let analysisView = 'race';
let studyQuery = { limit: 16 };
let study;
let tiers;
let tierRequest = 0;
let tierSettings = { scope: 'owned', type: 'Wit', role: 'racer', style: 'Front Runner', distance: 'Medium', surface: 'Turf', lb: 4 };
let online = true;
let closing = false;
let raceDraft = false;
const defaultTarget = () => ({ purpose: 'account', distance: 'Sprint', surface: 'Turf', style: 'Front Runner', focus: 'Team Trials' });
let target = defaultTarget();
let serial = 0;
const active = () => navs.some(row => row[0] === location.hash.slice(1)) ? location.hash.slice(1) : 'plan';
const name = run => run ? escape(run.name) + (run.variant ? ' <small>[' + escape(run.variant) + ']</small>' : '') : '—';
const fullName = run => run.name + (run.variant ? ' [' + run.variant + ']' : '');
const roleName = role => ({ final: t('Finalna Uma', 'Final Uma'), parent: 'Parent', grandparent: t('Dziadek', 'Grandparent'),
  'great-grandparent': t('Pradziadek', 'Great-grandparent'), 'rebuild-parent': t('Przebudowa parenta', 'Rebuild parent') })[role] ?? role;
const fieldName = key => ({ reference: t('Stawka referencyjna', 'Reference field'), debuff: t('Stawka z debufferami', 'Debuff field'),
  'reference-wet': t('Stawka referencyjna · mokro', 'Reference field · wet'),
  'debuff-wet': t('Stawka z debufferami · mokro', 'Debuff field · wet') })[key] ?? key;
const tags = values => '<div class="tag-row">' + values.join('') + '</div>';
const chip = (value, css = '') => '<span class="chip ' + css + '">' + escape(value) + '</span>';
const spark = row => chip(row.name + ' ' + (row.stars ?? '?') + '★', row.kind?.startsWith('white') ? 'white' : row.kind ?? '');
const warning = message => '<p class="warn">' + escape(message) + '</p>';
const empty = text => '<div class="empty">' + escape(text) + '</div>';
const metric = (label, value) => '<div class="metric"><strong>' + escape(n(value)) + '</strong>' + escape(label) + '</div>';
const field = (label, control) => '<label class="field"><span>' + escape(label) + '</span>' + control + '</label>';
const input = (id, value = '', type = 'text', attrs = '') =>
  `<input id="${id}" type="${type}" value="${escape(value)}" ${attrs}>`;
const select = (id, rows, selected) => `<select id="${id}">${rows.map(row =>
  '<option value="' + escape(row[0]) + '"' + (String(row[0]) === String(selected ?? '') ? ' selected' : '') + '>' + escape(row[1]) + '</option>').join('')}</select>`;
const values = options => options.map(value => [value, value]);
const table = (headers, rows) => '<div class="table-wrap"><table><thead><tr>' + headers.map(head => '<th>' + escape(head) + '</th>').join('') +
  '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(cell => '<td>' + cell + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
const details = (summary, content, open = false) => '<details' + (open ? ' open' : '') + '><summary>' + escape(summary) + '</summary>' + content + '</details>';

function status(message, error = false) {
  $('#status').textContent = message;
  $('#status').classList.toggle('error', error);
}
async function post(route, data = {}) {
  const response = await fetch('/api/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Uma-Token': state.token },
    body: JSON.stringify({ ...data, demo, target }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error);
  return body;
}

function shell() {
  document.documentElement.lang = language;
  $('#language').value = language;
  $('#demo').textContent = demo ? t('Moje konto', 'My account') : 'Demo';
  $('#close-companion').textContent = t('Zamknij Companion', 'Close Companion');
  $('#close-companion').disabled = demo || !state || !online || closing;
  const groups = [[t('Konto', 'Account'), ['plan', 'roster', 'cards', 'lineage']],
    [t('Analiza', 'Analysis'), ['analysis', 'tiers', 'ask', 'study']], [t('Dane', 'Data'), ['future', 'data']]];
  $('#nav').innerHTML = groups.map(([label, pages]) => `<div class="nav-group"><span class="nav-title">${label}</span>${pages.map(key => {
    const [page, icon, pl, en] = navs.find(row => row[0] === key);
    return `<a class="nav-item" href="#${page}" ${active() === page ? 'aria-current="page"' : ''}><span class="nav-icon" aria-hidden="true">${icon}</span>${t(pl, en)}</a>`;
  }).join('')}</div>`).join('');
  $('#rail-foot').innerHTML = `<strong>${demo ? t('Dane syntetyczne', 'Synthetic data') : t('Konto lokalne', 'Local account')}</strong>${state?.catalog.gameVersion ? 'Steam ' + escape(state.catalog.gameVersion) : '—'}`;
  renderFreshness();
}

function renderFreshness() {
  const host = !online ? t('Host wyłączony. Uruchom Start Uma Companion.cmd i odśwież kartę.', 'Host offline. Run Start Uma Companion.cmd and reload this tab.') :
    closing ? t('Zamykanie Companiona…', 'Closing Companion…') : t('Host lokalny działa', 'Local host running');
  const latest = state?.imports?.['trained_chara_data.json']?.at;
  const runtime = state?.runtime;
  $('#data-freshness').textContent = [host, !demo && state?.catalog.gameVersion && 'Steam ' + state.catalog.gameVersion,
    latest && t('Roster z ', 'Roster from ') + ymd(latest),
    !demo && online && !closing && runtime?.backend && 'Qwen · ' + runtime.backend].filter(Boolean).join(' · ');
}

function filterBar() {
  if (!['plan', 'lineage', 'analysis', 'ask'].includes(active()) || !state.variants.length) { $('#filters').innerHTML = ''; return; }
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
  const eventList = state.events.slice().reverse().map(event => [event.id, event.name + ' · ' + (event.start ?? '—') +
    (event.end && event.end < date ? t(' (archiwum)', ' (archive)') : '')]);
  const courseList = state.courses.filter(course => course.surface === target.surface && course.distance === target.distance)
    .map(course => [course.id, course.name]);
  const purpose = field(t('Tryb', 'Mode'), select('purpose', [
    ['account', t('Co teraz na koncie', 'Next for my account')], ['target', t('Własny cel', 'Custom target')], ['parent', 'Parent Farming'],
  ], target.purpose));
  if (target.purpose === 'account' && active() === 'plan') {
    $('#filters').innerHTML = '<div class="filters">' + purpose + '</div>';
    return;
  }
  $('#filters').innerHTML = `<div class="filters">
    ${purpose}
    ${field('Trainee', select('traineeId', [...(target.purpose === 'parent' ? [['', t('Wybierz najlepszego parenta', 'Choose the best parent')]] : []),
      ...state.variants.map(item => [item.id, fullName(item)])], target.traineeId))}
    ${field(t('Styl', 'Style'), select('style', values(styles), target.style))}
    ${field(t('Nawierzchnia', 'Surface'), select('surface', values(['Turf', 'Dirt']), target.surface))}
    ${field(t('Dystans', 'Distance'), select('distance', values(distances), target.distance))}
    ${field(t('Priorytet', 'Focus'), select('focus', values(['Team Trials', 'Champions Meeting']), target.focus))}
    ${field(t('Tor', 'Course'), select('courseId', [['', t('Dowolny', 'Any')], ...courseList], target.courseId))}
    ${field('Champions Meeting', select('eventId', [['', t('Bez wydarzenia', 'No event')], ...eventList], target.eventId))}
    ${field(t('Scenariusz', 'Scenario'), select('scenarioId', [['', t('Dobierz automatycznie', 'Choose automatically')],
      ...state.scenarios.filter(row => row.sharedCharacterGoals).map(row => [row.id, row.name])], target.scenarioId))}
    ${field(t('Priorytet parentingu', 'Parenting priority'), select('parentingFocus', [['ss', t('SS i statystyki', 'SS and stats')],
      ['affinity', t('Wspólne wygrane G1', 'Shared G1 wins')]], target.parentingFocus ?? 'ss'))}
    ${target.purpose === 'parent' ? field(t('Docelowy spark', 'Target spark'), select('sparkTarget',
      [['', t('Dystans celu', 'Target distance')], ...values(['Turf', 'Dirt', ...distances, ...styles])], target.sparkTarget)) : ''}
    ${target.purpose === 'parent' ? field(t('Minimum sparka', 'Minimum spark'), select('minimumStars', [[1, '1★'], [2, '2★'], [3, '3★']], target.minimumStars ?? 2)) : ''}
  </div>`;
}

function splitControls() {
  const borrowList = state.borrowOptions.slice().sort((a, b) => a.name.localeCompare(b.name)).map(card => [card.id, card.name]);
  const skillList = state.skillOptions.filter(skill => skill.name && !/^[0-9]/.test(skill.name))
    .sort((a, b) => a.name.localeCompare(b.name)).map(skill => [skill.id, skill.name]);
  return details(t('Pożyczka i docelowy skill', 'Rental and target skill'), `<div class="filters">
    ${field(t('Pożyczka supportu', 'Support rental'), select('borrowId', [['auto', t('Dobierz jedną kartę z Global', 'Suggest one Global card')],
      ['none', t('Bez pożyczki', 'No rental')], ...borrowList], target.borrowId ?? 'auto'))}
    ${field('Level', input('borrowLevel', target.borrowLevel ?? 50, 'number', 'min="1" max="50"'))}
    ${field('Limit Break', input('borrowLB', target.borrowLB ?? 4, 'number', 'min="0" max="4"'))}
    ${field('Prioritized Skills', select('prioritySkillId', [['', t('Automatycznie', 'Automatic')], ...skillList], target.prioritySkillId))}
  </div>`);
}

function covered(rows) {
  return table([t('Kategoria', 'Category'), t('Gotowe pary', 'Ready pairs'), t('3★ u parentów', '3★ on parents'), t('Maks. ★', 'Max ★')],
    rows.map(row => [escape(row.surface + ' ' + row.distance), n(row.deployable), n(row.directReady), n(row.maximumDistanceStars) + (row.incomplete ? ' *' : '')]));
}

function duelSummary(a, b) {
  if (!a || !b) return '';
  if (a.errors.length || b.errors.length) return warning(t('Porównaj dwie legalne pary.', 'Compare two eligible pairs.'));
  const headline = a.score >= b.score ? 'A' : 'B';
  return `<p>${t('Wyższy wynik przybliżony ma', 'The higher heuristic score belongs to')} <strong>${headline}</strong>.
    ${t('Wspólne G1', 'Shared G1')} <strong>${n(a.relation.g1Points)} / ${n(b.relation.g1Points)}</strong> ·
    ${t('wartość białych sparków', 'useful white sparks')} <strong>${n(a.breakdown.white)} / ${n(b.breakdown.white)}</strong> ·
    ${t('różowe', 'pink')} <strong>${n(a.breakdown.pink)} / ${n(b.breakdown.pink)}</strong>.</p>`;
}

function lineageCard(pair, title) {
  if (!pair) return empty(t('Wybierz oba runy.', 'Choose both runs.'));
  const nodes = [plan?.trainee, ...pair.slots];
  const labels = [t('Trainee', 'Trainee'), 'Parent 1', 'Parent 2', 'GP 1.1', 'GP 1.2', 'GP 2.1', 'GP 2.2'];
  const branch = indices => `<div class="branch">${indices.map(i => {
    const node = nodes[i];
    return `<div><small>${labels[i]}</small><div class="parent-identity">${parentBadge(node)}<strong>${name(node)}</strong>
      ${node?.rating ? '<small>' + n(node.rating) + '</small>' : ''}</div>
      ${node?.sparks.length ? tags(node.sparks.map(spark)) : ''}</div>`;
  }).join('')}</div>`;
  const raceDetails = pair.relation.g1.map(link => [
    escape(link.link.map(index => labels[index]).join(' ↔ ')),
    escape(link.races.map(id => state.races[id] ?? '#' + id).join(', ') || '—'),
    (link.incomplete ? '≥' : '') + n(link.points),
  ]);
  return `<article class="panel"><h3>${escape(title)}</h3>
    ${pair.errors.length ? warning(t('Konflikt tożsamości postaci w rodowodzie.', 'Character identity conflict in the lineage.')) : ''}
    <div class="metrics">${metric('Base affinity', pair.relation.basePoints)}${metric('G1', pair.relation.g1Points)}${metric(t('Ranking', 'Ranking'), pair.score)}</div>
    ${pair.relation.tierModel ? '<small>' + t('Symbol z modelu', 'Model tier') + ' ' + escape(pair.relation.tierModel) + ' · ' +
      t('progi z master.mdb', 'thresholds from master.mdb') + '</small>' : ''}
    ${pair.incomplete ? '<small>' + t('Dane częściowe. G1 i affinity mogą być zaniżone.', 'Partial evidence. G1 and affinity may be lower bounds.') + '</small>' : ''}
    ${tags(Object.entries(pair.inherited.aptitudes).filter(([key]) => [target.surface, target.distance, target.style].includes(key))
      .map(([key, grade]) => chip(key + ' ' + (grade ?? '—'), 'pink')))}
    <div class="duel">${branch([1, 3, 4])}${branch([2, 5, 6])}</div>
    ${details(t('Punkty G1 według par', 'G1 points by relationship'), table([t('Relacja', 'Relationship'), t('Wygrane G1', 'Shared G1 wins'), t('Pkt', 'Pts')], raceDetails))}
    ${details(t('Start i Inspiration', 'Start & Inspiration'),
      '<p>' + t('Startowe staty', 'Starting stats') + ' ' + escape(Object.entries(pair.inherited.blue).map(([label, amount]) => label + ' +' + amount).join(', ') || '—') +
      '</p><p>' + t('Startowe hinty unique', 'Starting unique hints') + ' ' + escape(pair.inherited.startHints.map(row => row.name).join(', ') || '—') +
      '</p><p>' + t('Pula Inspiration', 'Inspiration pool') + ' ' + n(pair.inherited.inspiration.length) +
      '</p>' + table(['Unique / Skill', t('Źródło hintu', 'Hint source'), t('Dopasowanie', 'Fit')], pair.skillRows.map(row => [
        escape(row.name), row.kind === 'green' && row.slot < 2 ? t('Parent · start', 'Parent · setup') : 'Inspiration',
        escape(fitLabel(row.fit.evidence)) + (row.fit.measured ? ' · ' + n(row.fit.measured.gain) + ' s / ' +
          n(row.fit.measured.samples) + ' seeds' : ''),
      ])))}
  </article>`;
}

function fitLabel(value) {
  return ({
    unknown: t('brak modelu', 'unmodeled'), incompatible: t('poza celem', 'outside target'), 'course-window': t('pasuje okno toru', 'course window fits'),
    'late-or-early': t('słabe okno', 'weak window'), 'target-tags': t('pasuje do profilu', 'matches profile'),
    'simulated-inherited': t('pomiar odziedziczonej wersji', 'measured inherited version'),
  })[value] ?? value;
}
const turn = value => {
  if (value > 72) return 'Finale · ' + (value - 72);
  const year = ['Junior', 'Classic', 'Senior'][Math.floor((value - 1) / 24)] ?? '';
  const month = Math.ceil(((value - 1) % 24 + 1) / 2);
  return year + ' · ' + String(month).padStart(2, '0') + ' ' + (value % 2 ? 'Early' : 'Late');
};

function modeCard(mode) {
  const { deck, agenda, purchase, scenarioEvidence } = mode;
  const skillList = deck.skills.map(skill => chip(skill.name + ' · ' + n(Math.round(skill.chance * 100)) + '%'));
  const profiles = {
    1: t('Prostszy harmonogram Manual. Cele trainee rezerwują część terminów G1.', 'Simpler Manual schedule with some G1 dates reserved for trainee goals.'),
    2: t('Ignited Skills. Część efektów wymaga rozwoju drużyny.', 'Ignited Skills. Some effects require developing the team.'),
    3: t('Light Hello wspiera Performance Tokens. Dodatkowe G1 kosztują tury na trening i koncert.', 'Light Hello helps with Performance Tokens. Additional G1s cost training and concert progress.'),
    4: t('Więcej swobody w G1. Wynik zależy od kalendarza startów, Race Bonus i sklepu.', 'Flexible G1 scheduling, with results sensitive to the race schedule, Race Bonus and shop.'),
    5: t('Boginie wspierają trening i hinty. Wiele dodatkowych startów ogranicza czas na rozwój statów i zbieranie fragmentów na wybranych treningach.', 'Wisdom supports training and hints. Extra races trade away training turns and control over fragment collection.'),
  };
  return `<div class="panel mode-panel"><div class="inline-title"><h3>${escape(deck.mode)}</h3>${chip(n(deck.cards.length) + ' / 6')}</div>
    <p>${escape(agenda.scenario?.name ?? t('Brak danych scenariusza lub celów', 'Missing scenario or career goals'))}</p>
    ${mode.trainingFocus ? '<p><strong>Training Focus</strong> ' + escape(mode.trainingFocus) + '</p>' : ''}
    ${scenarioEvidence?.comparisons?.length ? details(t('Scenariusze pod parenting', 'Parenting scenarios'),
      (scenarioEvidence.reason === 'parent-profile' ? '<p>' + t('Wybór oparty na mechanice scenariusza. Historia nie daje jeszcze porównywalnych prób z dwóch scenariuszy.',
        'The choice uses the scenario profile. The history does not yet have comparable samples from two scenarios.') + '</p>' :
        scenarioEvidence.reason === 'affinity' ? '<p>' + t('Ten scenariusz mieści więcej potrzebnych G1 względem kosztu startów.',
          'This scenario fits more of the desired G1 wins for its racing cost.') + '</p>' : '') +
      table([t('Scenariusz', 'Scenario'), t('Plusy i koszt', 'Benefits and costs')], scenarioEvidence.comparisons.map(row => [
        escape(row.name), (row.sparkStats.length ? 'Spark ' + escape(row.sparkStats.join(' + ')) + '. ' : '') + escape(profiles[row.id] ?? '—') + (!row.supported ? ' <small>' +
        t('Brak zweryfikowanej agendy w Companion.', 'Companion has no verified agenda.') + '</small>' : '') +
        (row.source ? ' <a href="' + escape(row.source) + '" target="_blank" rel="noreferrer">' + t('Zasady', 'Rules') + '</a>' : ''),
      ]))) : ''}
    ${scenarioEvidence?.rows.length ? details(t('Dlaczego ten scenariusz i jak często padało SS?', 'Why this scenario, and how often did you reach SS?'),
      '<p><strong>SS ≥ ' + n(scenarioEvidence.minSS) + '</strong> · ' + escape(scenarioEvidence.source) + '</p>' +
      '<p>' + t('Zapisane runy w rosterze z wynikiem ≥1 000. Tryb gry i liczba zarzuconych prób są nieznane.',
        'Saved roster results with score ≥1,000. Training mode and discarded attempts are unknown.') + '</p>' +
      '<p><small>' + t('Zaobserwowane białe sparki 1★ / 2★ / 3★. Poniżej SS', 'Observed white sparks 1★ / 2★ / 3★. Below SS') +
      ' ' + scenarioEvidence.whiteStars.underSS.map(n).join(' / ') + ' · SS+ ' + scenarioEvidence.whiteStars.ssPlus.map(n).join(' / ') +
      '.</small></p>' +
      table([t('Scenariusz', 'Scenario'), 'SS+ / N', t('Mediana', 'Median'), 'Trainee SS+ / N'], scenarioEvidence.rows.map(row => [
        escape(row.name), n(row.account.reached) + ' / ' + n(row.account.count), n(row.account.median),
        row.trainee ? n(row.trainee.reached) + ' / ' + n(row.trainee.count) : '—',
      ]))) : ''}
    ${agenda.prioritizeSS ? '<small>' + t('Ograniczam opcjonalne starty, żeby zostawić więcej tur na trening i SP. SS to dodatkowy cel jakości białych sparków.',
      'Optional races are limited to preserve training turns and SP. SS is a secondary goal for white spark quality.') + '</small>' : ''}
    ${!mode.actionable ? warning(t('Setup częściowy. Uzupełnij talię, dane agendy lub aptitudes zablokowanych celów.', 'Partial setup. Check missing cards, agenda data or career goal aptitudes.')) : ''}
    <div class="deck-gallery">${deck.cards.map(card => `<div class="deck-entry">${visualAsset('support', card.id, card.type ?? 'S', 'card-art')}
      <div><strong>${escape(card.name)}</strong><small>Lv ${n(card.level)} · LB ${n(card.limitBreak)}${card.borrowed ? ' · ' +
        (card.rentalAssumed ? t('Sugerowana pożyczka', 'Suggested rental') : t('Pożyczona', 'Rental')) : ''}</small>
      ${mode.trainingFocus ? '<small>' + [card.initialStats ? t('Startowe staty', 'Starting stats') + ' +' + n(card.initialStats) : '',
        card.statBonuses ? t('Bonus statów', 'Stat bonus') + ' +' + n(card.statBonuses) : '', card.skillPointBonus ? 'SP +' + n(card.skillPointBonus) : '',
        card.raceBonus ? 'Race Bonus ' + n(card.raceBonus) + '%' : '', card.scenarioLink ? t('Premia scenariusza', 'Scenario link') : ''].filter(Boolean).join(' · ') + '</small>' : ''}</div></div>`).join('')}</div>
    ${deck.cards.some(card => card.rentalAssumed) ? '<small>' + t('Sprawdź u znajomych, czy karta jest dostępna na podanym poziomie. Możesz wskazać inną pożyczkę i przeliczyć talię.',
      'Check whether a friend offers this card and level. Select an available rental to recalculate the deck.') + '</small>' : ''}
    ${deck.mechanics ? trainingFacts(deck.mechanics, Boolean(mode.trainingFocus)) : ''}
    <p><strong>Prioritized Skills</strong></p>${skillList.length ? tags(skillList) : '<small>—</small>'}
    <small>${t('Szacunek dostępu do hintu lub eventu. Model założeń.', 'Estimated hint or event access. Assumption-based model.')}</small>
    <p><strong>${t('Kup pod koniec runu, jeśli dostępne i starczy SP', 'Buy at the end if unlocked and affordable')}</strong><br>
      ${escape(purchase.map(skill => skill.name + (skill.sp ? ' (' + skill.sp + ' SP)' : '')).join(', ') || '—')}</p>
    ${details(t('Agenda i koszt', 'Agenda and cost'), `<p>${n(agenda.foregoneTrainingTurns)} ${t('opcjonalnych wyścigów zamiast treningu', 'optional races instead of training')} ·
      ~${n(deck.indicativeRaceSP)} SP · ${t('potencjalne wspólne G1', 'potential shared G1')} ${n(agenda.potentialSharedG1.length)}.</p>
      <small>${t('Szacunek fanów zakłada wcześniejsze wygrane i uwzględnia Fan Bonus.', 'The fan estimate assumes earlier wins and includes Fan Bonus.')}
        ${mode.trainingFocus ? t('Szacunek wygranej G1 zależy od aptitude nawierzchni i dystansu oraz serii startów.', 'Estimated G1 wins depend on surface and distance aptitudes and racing streaks.') : ''}</small>
      ${table([t('Termin', 'Turn'), t('Wyścig', 'Race'), t('Typ', 'Type')], agenda.races.map(row => [
        escape(turn(row.turn)), escape(row.race?.name ?? t('Zarezerwowany cel kariery', 'Reserved career goal')) +
          (row.fanEstimate?.required ? ' <small>≥' + n(row.fanEstimate.required) + ' fans · ~' + n(row.fanEstimate.knownWins) +
            (row.fanEstimate.incomplete ? ' + ?' : '') + (row.fanEstimate.knownWins < row.fanEstimate.required ?
              ' · ' + t('sprawdź próg', 'check threshold') : '') + '</small>' : ''),
        (row.mandatory ? t('Cel kariery', 'Career goal') : escape(row.race.grade)) + (row.expectedWin != null ? ' · ~' + n(row.expectedWin) + '%' : ''),
      ]))}`, true)}
  </div>`;
}

function trainingFacts(facts, independent) {
  const vector = values => Object.entries(values).filter(([, value]) => value).map(([name, value]) => name + ' ' + (value > 0 ? '+' : '') + n(value)).join(' · ');
  const missing = [...new Set(facts.examples.flatMap(row => row.bonded.unmodeled))];
  return details(t('Policzalne efekty talii', 'Deck effects and training math'),
    '<p>' + escape(facts.source) + (facts.build ? ' · ' + escape(facts.build) : '') + ' · ' + n(facts.counted) + '/' + n(facts.total) +
    ' · ' + t('Start z kart', 'Starting bonuses from cards') + ' ' + escape(vector(facts.start) || '—') + '</p>' +
    (independent ? '<small>' + t('Szacunek całego Independent Training korzysta z osobnego modelu. Przykłady niżej dotyczą pojedynczej tury Manual.',
      'An Independent Training run uses a separate estimate. The examples below use one Manual training turn.') + '</small>' : '') +
    (facts.examples.length ? '<p>' + t('Poziom treningu 1, neutralny nastrój, wszystkie karty danego typu na tym samym treningu. Bez dodatkowych premii scenariusza.',
      'Facility level 1, neutral mood, all matching supports present. Excludes additional scenario bonuses.') + '</p>' +
      table([t('Trening', 'Training'), t('Baza Steam', 'Steam base'), 'Bond 0', 'Bond 100'],
        facts.examples.map(row => [escape(row.facility), escape(vector(row.base)), escape(vector(row.early.gains)), escape(vector(row.bonded.gains))])) : '') +
    (missing.length ? '<small>' + t('Dodatkowe efekty unique wymagające danych tury', 'Extra unique effects requiring turn data') +
      ' ' + escape(missing.map(id => '#' + id).join(' · ')) + '</small>' : ''));
}

function stepCard(step, i) {
  const minimum = step.keep.pink ? `${step.keep.pink} ${step.keep.stars}★${step.keep.blueStars ? ' · ' + step.keep.blue[0] + ' ' + step.keep.blueStars + '★' : ''}` :
    t('A/S dla nawierzchni, stylu i dystansu oraz działający zestaw skilli.', 'A/S surface, style and distance with a usable skill set.');
  const ideal = step.keep.pink ? `${step.keep.pink} 3★ · ${step.keep.blue?.join(' / ') || 'Speed / Power / Stamina'} · ${step.keep.white ?? t('użyteczne białe sparki', 'relevant white sparks')}` :
    t('S na docelowym dystansie i trafione okna skilli.', 'S in target distance and skills with fitting activation windows.');
  return `<article class="panel ${i === 0 ? 'current' : ''}">
    <div class="step-top"><h2><span class="step-index">${i + 1}.</span>${roleName(step.role)} · ${name(step.trainee)}</h2>
    ${step.projected ? chip(t('Po udanym rollu', 'After successful roll'), 'pink') : ''}</div>
    <div class="route-parents">${step.parents.map((parent, index) => `<div class="route-parent">${parentBadge(parent)}
      <span><small>Parent ${index + 1} · ${n(parent.rating)}</small><strong>${name(parent)}</strong></span></div>`).join('')}</div>
    ${tags([step.target.distance, step.target.surface, step.target.style].map(key => chip(key + ' ' + (step.inherited.aptitudes[key] ?? '—'), 'pink')))}
    ${step.unlocksAptitude ? '<p>' + t('Po tym rollu następna trainee zyskuje', 'This roll raises the next trainee’s aptitude') + ' ' +
      escape(step.unlocksAptitude.name + ' ' + step.unlocksAptitude.old + ' → ' + step.unlocksAptitude.next) + '.</p>' : ''}
    ${step.unlocked?.length ? '<p>' + t('Dodatkowe możliwe G1 w kolejnym runie', 'Additional eligible G1s on the next run') + ' ' + escape(step.unlocked.map(race => race.name).join(', ')) + '.</p>' : ''}
    <p class="run-floor"><strong>${t('Zachowaj przy', 'Keep on')}</strong> ${escape(minimum)}</p>
    ${details(t('Idealny wynik i plan po nieudanym rollu', 'Ideal roll and fallback'), `<p><strong>${t('Idealny wynik', 'Ideal result')}</strong> ${escape(ideal)}<br>
    <strong>${t('Po nieudanym rollu', 'On a missed roll')}</strong>
    ${step.role === 'final' ? t('Porównaj wynik w zakładce oceny przed powtórką.', 'Compare the veteran in Evaluation before retrying.') :
      t('Zachowaj poprzednich dawców. Powtórz ten etap i odśwież import przed kolejnym runem.', 'Keep the earlier donors. Repeat this step and refresh the import before proceeding.')}</p>`)}
    ${step.keep.retain?.length ? details(t('Co odtworzyć z poprzedniego runu', 'What to reproduce from the previous run'),
      tags(step.keep.retain.map(spark)) + '<p>G1 · ' + escape(step.keep.overlap.map(id => state.races[id] ?? '#' + id).join(' · ')) + '</p>') : ''}
    ${step.keep.overlap?.length && !step.keep.retain?.length ? '<p><strong>' + t('Cel G1', 'G1 targets') + '</strong> ' +
      escape(step.keep.overlap.map(id => state.races[id] ?? '#' + id).join(' · ')) + '</p>' : ''}
    ${step.fallsAway?.length ? details(t('Wypadnie z tej gałęzi', 'Falls out of this branch'), '<ul>' +
      step.fallsAway.map(node => '<li>' + name(node) + (node.stillElsewhere ? ' <small>' + t('(aktywny z drugiej strony)', '(active on the other side)') + '</small>' : '') + ' · ' + escape(node.sparks.map(s => s.name + ' ' + s.stars + '★')
        .concat(node.wins.map(id => state.races[id])).filter(Boolean).join(', ')) + '</li>').join('') + '</ul>') : ''}
    ${i ? details('Independent Training', modeCard(step.modes.auto)) : modeCard(step.modes.auto)}
    ${details('Manual', modeCard(step.modes.manual), Boolean(target.prioritySkillId))}
  </article>`;
}

function home() {
  if (!plan) return empty(t('Liczenie planu…', 'Calculating plan…'));
  const first = plan.steps?.[0];
  const action = {
    final: t('Zrób finalny run', 'Run your target trainee'),
    parent: t('Zbuduj parenta', 'Build a parent'),
    'parent-farming': t('Zrób run parenta', 'Farm this parent'),
    grandparent: t('Zbuduj dziadka', 'Build a grandparent'),
    'great-grandparent': t('Zbuduj linię od pradziadków', 'Build from great-grandparents'),
    'rebuild-parent': t('Przebuduj parenta', 'Rebuild a parent'),
    blocked: t('Najpierw uzupełnij gałąź', 'Fill a branch first'),
    'no-pair': t('Potrzebne dwa zgodne runy', 'Two eligible runs required'),
    'no-trainee': t('Wczytaj dane konta', 'Import account data'),
  }[plan.status];
  const best = plan.compare?.[0];
  const reason = plan.selection?.upgrade ? t('Przebudowa tej gałęzi poprawia prognozę rodowodu. Sprawdź warunek zachowania pierwszego runu przed kolejnym etapem.',
    'Rebuilding this branch improves the projected lineage. Check the first run’s keep condition before proceeding.') : {
    final: t('Masz legalną parę z co najmniej 3★ docelowego dystansu. Setup startuje z wymaganymi aptitudes, a dodatkowy run infrastruktury nie jest potrzebny według tego kryterium.',
      'An eligible pair has at least 3★ in the target distance. The setup starts with the required aptitudes, so this readiness rule calls for no preparatory run.'),
    parent: best?.ready ? t('Masz działającą parę, ale próg 3★ osiąga dopiero z grandparentem. Ten run ma przenieść mocniejszy spark do bezpośredniego parenta i ułatwić kolejne rodowody.',
      'An eligible pair reaches 3★ with a grandparent. This run targets a stronger spark on a direct parent for later lineages.') :
      t('Brakuje gotowej pary według progu 3★ oraz startowych aptitudes A/S. Znaleziony plan wykorzystuje istniejących dawców i potrzebuje jednego udanego rolla przed finalnym runem.',
        'The 3★ and A/S starting aptitude gate is unmet. The path uses existing donors and needs one successful roll before the final run.'),
    'parent-farming': plan.sparkEligibleAtStart ? t('Wybrana para daje A lub S dla docelowego sparka na początku kariery. Run możesz zachować jako samodzielnego dawcę.',
      'The selected pair starts with A or S for the target spark. You can keep this run as a stand-alone donor.') :
      t('Docelowe aptitude jest poniżej A na starcie. Sprawdź, czy podniesie je Inspiration, zanim uznasz tę karierę za dobrą próbę.',
        'The target aptitude starts below A. Check whether Inspiration can raise it before counting this career as a good farming attempt.'),
    grandparent: t('Dodatkowe pokolenie otwiera wyścigi Dirt w agendzie następnego parenta. To szansa na nowe wspólne G1 po wygraniu tych wyścigów.',
      'One extra generation opens Dirt races for the following parent. Winning them may add shared G1 results.'),
    'great-grandparent': t('Najpierw zbuduj pradziadka, który poprawi setup dziadka.', 'Start with a great-grandparent who improves the grandparent setup.'),
    'rebuild-parent': t('Powtórz parenta z lepszą parą dawców.', 'Rebuild the parent with better donors.'),
    blocked: t('Silnik nie znalazł krótkiej ścieżki z posiadanego rosteru. Zobacz kandydatów na dawców i wybierz inny profil lub sprawdź braki importu.',
      'The search found no short route from the imported roster. Review donors and try another target or check import coverage.'),
    'no-pair': t('Brak dwóch różnych postaci z rosteru, które można dobrać do tej trainee.', 'No two distinct characters in your roster can be paired for this trainee.'),
    'no-trainee': t('Zaimportuj pliki umadump i wczytaj katalog Global w widoku Import lub przełącz Demo.', 'Load the umadump files and Global catalog in Import, or switch to Demo.'),
  }[plan.status];
  const routeChoice = plan.routes?.length > 1 ? `<details class="panel"><summary>${t('Porównaj i wybierz ścieżkę', 'Compare and choose a route')}</summary>
    ${plan.routes.map(route => `<button type="button" class="button" data-plan-route="${escape(route.id)}" aria-pressed="${route.id === plan.selection.id}">
      ${escape(roleName(route.status))} · ${name(route.first)} · ${n(route.careers)} ${t('udanych karier', 'successful careers')}${route.gain !== undefined ? ' · Δ ' + n(route.gain) : ''}</button>`).join(' ')}
    ${target.route ? `<button type="button" class="button" data-plan-route="">${t('Wróć do automatycznego wyboru', 'Use automatic choice')}</button>` : ''}</details>` : '';
  const side = plan.coverage ? `<aside class="panel"><h2>${t('Luki w rodowodach', 'Lineage coverage')}</h2>
    <small>${t('Dla wybranej trainee i stylu. Próg planera to 3★ dystansu + A/S na starcie.', 'For the selected trainee and style. Planner gate is distance 3★ plus A/S at setup.')}</small>
    ${covered(plan.coverage)}
    ${details(t('Dawcy i role', 'Donors and roles'), '<ul>' + plan.donors.map(({ run, scores }) =>
      `<li>${name(run)} · ${n(run.rating)}<br><small>Parent ${n(scores.parent)} · GP ${n(scores.grandparent)} · GGP ${n(scores.donor)} · Dirt ${scores.dirt}★ · G1 ≥${scores.wins}</small></li>`).join('') + '</ul>')}
  </aside>` : '';
  const alternative = plan.alternative ? `<article class="panel"><h2>${t('Dlaczego ta opcja', 'Why this route')}</h2>
    <p>${t('Koszt ścieżki w udanych karierach', 'Successful careers on this route')} <strong>${n(plan.careers)}</strong> ·
    ${t('alternatywa', 'alternative')} <strong>${n(plan.alternative.careers)}</strong>.
    ${plan.alternative.dirtGain ? t('Dodatkowe cele Dirt', 'Additional Dirt targets') + ' ' + n(plan.alternative.dirtGain) + '.' : ''}</p>
    ${duelSummary(plan.projectedPair ?? best, plan.alternative.pair)}
    <small>${t('Przyszłe Gwiazdki to cele rolla. Punkty G1 przyszłego runu pojawią się po weryfikacji importu.',
      'Future sparks are roll targets. G1 points for future runs are evaluated after reimport.')}</small>
    ${plan.alternative.step ? details(t('Setup alternatywnej kariery', 'Alternate career setup'), stepCard(plan.alternative.step, 0)) : ''}
  </article>` : '';
  const accountSummary = plan.overview ? `<article class="panel">
    <h2>${t('Dlaczego ten cel na koncie', 'Why this account goal')}</h2>
    ${plan.overview.upcoming ? '<p>' + escape(plan.overview.upcoming.name) + ' · ' +
      escape(ymd(plan.overview.upcoming.startAt ?? plan.overview.upcoming.start)) +
      ' · ' + t('potwierdzone wydarzenie w najbliższych 14 dniach', 'confirmed event within 14 days') + '</p>' : ''}
    ${plan.overview.alternative ? '<p><strong>' + t('Kolejny cel', 'Next priority') + '</strong> ' +
      escape(plan.overview.alternative.focus + ' · ' + plan.overview.alternative.surface + ' ' + plan.overview.alternative.distance) +
      ' · ' + name(state.variants.find(variant => variant.id === plan.overview.alternative.traineeId)) + '</p>' : ''}
    <small>${t('Kandydaci z rosteru. Próg orientacyjny SS i docelowo trzy różne postacie na kategorię. Aktywny skład w grze jest nieznany.',
      'Roster candidate shortlist. Uses SS as a reference and aims for three distinct characters per category. Active in-game lineup is unknown.')}</small>
    ${table([t('Kategoria', 'Category'), 'SS+ / 3', t('Kandydaci', 'Candidates')], plan.overview.team.map(row => [
      escape(row.surface + ' ' + row.distance), n(row.suitable) + ' / 3', n(row.rosterSize),
    ]))}
  </article>` : '';
  const improvement = plan.selection?.upgrade ?? plan.branchUpgrade;
  const branch = improvement ? `<article class="panel">
    <h2>${t('Gdzie ulepszyć rodowód', 'Where to improve the lineage')}</h2>
    <p>${t('Powtórz parenta', 'Rebuild parent')} ${name(improvement.parent)}
      · GP ${n(improvement.slot)} · ${name(improvement.current)} → ${name(improvement.donor)}</p>
    ${tags([chip(t('Δ rankingu', 'Score Δ') + ' +' + n(improvement.gain)), chip('Δ G1 ' + n(improvement.g1)),
      chip(t('Δ białych sparków', 'White spark Δ') + ' ' + n(improvement.white)), chip('Δ unique ' + n(improvement.green)),
      chip(plan.target.distance + ' ' + n(improvement.distanceStars) + '★')])}
    <small>${t('Projekcja zakłada odtworzenie wskazanych sparków i dostępnych w agendzie G1.',
      'The projection assumes the listed sparks and scheduled G1 wins are reproduced.')}</small></article>` : '';
  const farm = plan.farm ? `<article class="panel"><h2>${t('Komu przyda się ten parent', 'Who benefits from this parent')}</h2>
    <small>${t('Porównanie z kandydatami z krótkiej listy. Zysk aptitudes może kosztować część affinity.',
      'Compared with shortlisted candidates. Better aptitudes may trade off some affinity.')}</small>
    ${plan.farm.beneficiaries.length ? table([t('Docelowa Uma', 'Target Uma'), t('Korzyść po udanym rollu', 'Benefit after a successful roll')],
      plan.farm.beneficiaries.map(row => [name(row.trainee), (row.unlock ? t('Otwiera gotową parę', 'Unlocks an eligible pair') :
        row.depth ? t('Daje 3★ dystansu na bezpośrednich parentach', 'Adds 3★ distance on direct parents') : '') +
        (row.gain != null ? ' · ' + t('Δ rankingu', 'Score Δ') + ' ' + (row.gain >= 0 ? '+' : '') + n(row.gain) : '') +
        ` <button type="button" class="button" data-plan-trainee="${row.trainee.id}">${t('Zaplanuj docelową Umę', 'Plan for this Uma')}</button>`])) :
      '<p>' + t('Ten run może dostarczyć wybranego sparka. Dla sprawdzonych postaci silnik nie znalazł jeszcze wyraźnie lepszej pary.',
        'This run can produce the selected spark. The search found no clearly stronger pair for the assessed trainees yet.') + '</p>'}</article>` : '';
  return `<div class="stack">
    <div class="hero ${first ? 'hero-with-art' : ''}"><div class="hero-copy"><span class="eyebrow">${demo ? t('DANE SYNTETYCZNE', 'SYNTHETIC DATA') : t('REKOMENDACJA NA TERAZ', 'NEXT BEST ACTION')}</span>
      <h1>${escape(action)}${first ? ' · ' + escape(first.trainee.name) : ''}</h1>
      <p>${escape(reason)}</p>
      ${plan.selection ? '<small>' + escape(({ model: t('Wybór lokalnego AI', 'Local AI choice'), owner: t('Twój wybór', 'Your choice'),
        engine: t('Wybór silnika', 'Engine choice') })[plan.selection.source]) + (plan.selection.at ? ' · ' + escape(ymd(plan.selection.at)) : '') + '</small>' : ''}
      ${tags([chip(plan.target.focus), chip(plan.target.style), chip(plan.target.surface + ' ' + plan.target.distance),
        ...(plan.target.event ? [chip(plan.target.event.name + ' · ' + plan.target.event.start)] : []),
        ...(plan.target.forecast ? [chip(t('Prognoza JP', 'JP projection') + ' · ' + plan.target.forecast.name, 'pink')] : []),
        ...(best ? [chip(t('Obecna para', 'Current pair') + ' · ' + (best.inherited.pink[plan.target.distance] ?? 0) + '★', 'pink')] : [])])}</div>
      ${first ? visualAsset('trainee', first.trainee.cardId ?? first.trainee.id, first.trainee.name, 'hero-art') : ''}</div>
    ${plan.trainee?.provisional ? warning(t('Posiadanie trainee wynika z historii. Wczytaj card_data.json, aby potwierdzić.', 'Trainee ownership is inferred from history. Load card_data.json to confirm.')) : ''}
    ${state.variants.length ? splitControls() : ''}
    <div class="layout"><div class="stack">${(plan.steps ?? []).map(stepCard).join('')}${routeChoice}${farm}${alternative}${accountSummary}${branch}
      ${plan.target.purpose === 'account' && !demo ? '<div id="account-roadmap">' + roadmapCard(state.roadmap) + '</div>' : ''}
      ${!plan.steps?.length ? empty(t('Wybierz cel i sprawdź źródła danych w widoku Import.', 'Choose a target and check the Import view.')) : ''}</div>${side}</div>
  </div>`;
}

function roster() {
  const sort = [...state.runs].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  return `<section class="stack"><div class="inline-title"><h1>Veterans</h1>
    ${field(t('Szukaj', 'Search'), input('roster-search', '', 'search'))}</div>
    ${aiSlot('roster')}
    <div class="filters">${field(t('Obecność w grze', 'In-game roster'), select('roster-presence', [['', t('Wszystkie', 'All')],
      ['current', t('Aktualne', 'Current')], ['historical', t('Historyczne', 'Historical')], ['unknown', t('Niepotwierdzone', 'Unconfirmed')]], ''))}
    ${field(t('Spark', 'Spark'), select('roster-spark', [['', t('Wszystkie', 'All')], ...values(['Sprint', 'Mile', 'Medium', 'Long', 'Turf', 'Dirt'])], ''))}
    ${field(t('Styl A/S', 'Style A/S'), select('roster-style', [['', t('Wszystkie', 'All')], ...values(styles)], ''))}</div>
    <p class="muted">${n(sort.length)} ${t('runów w lokalnym rosterze', 'runs in the local roster')}</p>
    <div class="veteran-grid" id="roster-list">${sort.map(run => `
      <article class="panel searchable veteran-card" data-search="${escape(fullName(run).toLowerCase())}" data-presence="${escape(run.presence ?? 'unknown')}"
        data-sparks="${escape(run.sparks.map(row => row.target).filter(Boolean).join('|'))}"
        data-styles="${escape(styles.filter(style => ['A', 'S'].includes(run.aptitudes[style])).join('|'))}">
        <div class="veteran-identity">${visualAsset('trainee', run.cardId, initials(run.name), 'veteran-art')}
          <div><h3>${name(run)}</h3><strong class="rating">${n(run.rating)}</strong></div></div>
        ${run.presence === 'historical' ? chip(t('Historyczny', 'Historical')) : ''}
        <button type="button" class="button" data-race-veteran="${escape(run.key)}">${t('Otwórz Race Lab', 'Open Race Lab')}</button>
        ${run.presence !== 'historical' && run.selection === 'owned' ? `<button type="button" class="button" data-lineage-veteran="${escape(run.key)}">${t('Użyj w rodowodzie', 'Use in lineage')}</button>` : ''}
        ${tags(run.sparks.map(spark))}
        <p>${Object.entries(run.stats).map(([key, value]) => key + ' ' + n(value)).join(' · ')}</p>
        ${details(t('Aptitudes, skille i rodowód', 'Aptitudes, skills and lineage'),
          tags(Object.entries(run.aptitudes).map(([key, value]) => chip(key + ' ' + (value ?? '—'), 'pink'))) +
          tags(run.skills.map(skill => `<span class="skill-chip">${artThumb('skill', skill.iconId)}${escape(skill.name)}</span>`)) + '<p><strong>G1</strong> ' +
          escape(run.raceEvidence.wins.map(id => state.races[id] ?? '#' + id).join(' · ') || (run.raceEvidence.status === 'known' ? '0' : t('Brak danych', 'Unknown'))) +
          '</p><div class="cols">' + [0, 1].map(side => '<div class="branch">' + [side, 2 + side * 2, 3 + side * 2].map((j, i) =>
            '<div><strong>' + (i ? 'GP ' + i : 'Parent') + '</strong> ' + name(run.ancestry[j]) + (run.ancestry[j] ? tags(run.ancestry[j].sparks.map(spark)) : '') + '</div>').join('') + '</div>').join('') + '</div>')}
      </article>`).join('') || empty(t('Zaimportuj trained_chara_data.json.', 'Import trained_chara_data.json.'))}</div></section>`;
}

function cards() {
  const activeDeck = new Set(plan?.steps?.[0]?.modes.auto.deck.cards.filter(card => !card.borrowed).map(card => card.id));
  return `<section class="stack"><h1>Support Cards</h1>
    ${aiSlot('cards')}
    <div class="actions"><a class="button" href="#tiers">${t('Otwórz tier listę', 'Open support tiers')}</a></div>
    ${state.cards === null ? empty(t('Zaimportuj support_card_data.json, aby potwierdzić posiadanie.', 'Import support_card_data.json to confirm ownership.')) :
      `<div class="filters">${field(t('Szukaj kart i hintów', 'Search cards and hints'), input('card-search', '', 'search'))}
      ${field(t('Typ', 'Type'), select('card-type', [['', t('Wszystkie', 'All')], ...values([...new Set(state.cards.map(card => card.type).filter(Boolean))])], ''))}</div>
      <div class="support-gallery">${[...state.cards].sort((a, b) => (b.level ?? 0) - (a.level ?? 0) ||
        a.name.localeCompare(b.name)).map(card => `<article class="card-row" data-card-search="${escape([card.name, ...card.hints, ...card.events].join(' ').toLowerCase())}"
          data-card-type="${escape(card.type ?? '')}">${visualAsset('support', card.id, card.type ?? 'S', 'collection-art')}
          <div class="support-copy"><strong>${escape(card.name)}</strong>
          <small>${escape(card.type ?? '—')} · Lv ${n(card.level)}${card.cap ? '/' + n(card.cap) : ''} · LB ${n(card.limitBreak)}</small>
          ${activeDeck.has(card.id) ? chip(t('W bieżącym decku', 'In current deck'), 'green') : ''}
          ${card.facts?.source ? details(t('Efekty na tym poziomie', 'Effects at this level'), '<p>' + escape(card.facts.source) + '</p>' +
            tags(card.facts.effects.map(row => chip(row.name + ' ' + n(row.value)))) +
            (card.facts.unique ? uniqueDescription(card.facts.unique) : '') +
            (card.facts.hintStats.length ? '<p>' + t('Statystyki z hintu', 'Hint stats') + ' · ' +
              escape(card.facts.hintStats.map(row => row.name + ' +' + n(row.value)).join(' · ')) + '</p>' : '')) : ''}
          ${details('Hints & Events', !card.hintsKnown ? warning(t('Brak pełnych danych o hintach z katalogu.', 'The catalog has incomplete hint data.')) :
            '<p>Hints · ' + escape(card.hints.join(' · ') || '—') + '</p><p>Events · ' + escape(card.events.join(' · ') || '—') + '</p>')}</div></article>`).join('')}</div>`}
    <div class="panel"><h2>${t('Posiadane warianty trainee', 'Owned trainee variants')}</h2>
    ${state.characters ? tags(state.variants.map(character => chip(fullName(character)))) :
      empty(t('Zaimportuj card_data.json, aby potwierdzić posiadanie wariantów.', 'Import card_data.json to confirm variant ownership.'))}</div></section>`;
}

function uniqueDescription(unique) {
  const conditions = unique.effects.flatMap(effect => {
    if (effect.type === 101 || effect.type === 102) return ['Bond ≥' + n(effect.value) + (effect.type === 102 ?
      ' · ' + t('poza specjalizacją karty', 'outside the card’s specialty') : '')];
    if (effect.type === 103 || effect.type === 105) return [effect.type === 103 ?
      t('Liczba różnych typów kart', 'Distinct card types') + ' ≥' + n(effect.value) :
      t('Bonus startowy zależy od liczby typów kart', 'Starting bonus scales with distinct card types')];
    if (effect.type === 116) return [t('Bonus za kupione skille z odpowiedniej kategorii, maksymalnie', 'Bonus for learned skills of the specified category, capped at') +
      ' ' + n(effect.value_3)];
    return effect.type > 32 ? [t('Kod warunku', 'Condition code') + ' #' + n(effect.type)] : [];
  });
  return '<p>Unique · Lv ' + n(unique.level) + (unique.active ? '' : ' · ' + t('Jeszcze zablokowany', 'Locked at this level')) +
    (conditions.length ? ' · ' + escape([...new Set(conditions)].join(' · ')) : '') + '</p>';
}

function artThumb(kind, id, eager = false) {
  if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0 || !state) return '';
  const key = kind + '-' + id;
  const path = kind === 'trainee' && state.portraits.includes(id) ? '/api/portrait/' + id :
    state.gameArt?.public || state.gameArt?.keys?.includes(key) ? '/api/game-art/' + key + '?v=' + encodeURIComponent(state.catalog.version ?? '') : null;
  return path ? '<img class="game-thumb" data-art src="' + escape(path) + '" alt=""' + (eager ? '' : ' loading="lazy"') + ' decoding="async">' : '';
}

const initials = text => String(text).split(/\s+/).slice(0, 2).map(word => word[0]).join('');
function visualAsset(kind, id, fallback, size) {
  return `<span class="visual-asset ${size}" aria-hidden="true"><span>${escape(fallback)}</span>${artThumb(kind, id, size === 'hero-art')}</span>`;
}

const parentSlots = { a1: 'A · Parent 1', a2: 'A · Parent 2', b1: 'B · Parent 1', b2: 'B · Parent 2' };
const chosenPairs = () => [compared ? compared.a : plan?.compare?.[0], compared ? compared.b : plan?.compare?.[1]];
const parentAt = (slot, pairs = chosenPairs()) => pairDraft[slot] ?? pairs[slot[0] === 'a' ? 0 : 1]?.[slot[1] === '1' ? 'left' : 'right']?.key ?? '';
const searchText = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function parentBadge(run) {
  if (!run) return '';
  return visualAsset('trainee', run.cardId ?? run.id, initials(run.name), `parent-badge tone-${Number(run.cardId ?? 0) % 4}`);
}

function parentFacts(run, preferred) {
  const pink = run.sparks.filter(row => row.kind === 'pink');
  const green = run.sparks.find(row => row.kind === 'green');
  const shared = run.raceEvidence;
  return [
    ...pink.sort((a, b) => Number(b.target === preferred) - Number(a.target === preferred)).map(spark),
    ...(green ? [spark(green)] : []),
    ...(shared ? [chip('G1 ' + (shared.status === 'known' ? '' : '≥') + n(shared.wins.length))] : []),
  ].join('');
}

function showParentResults() {
  const query = searchText($('#parent-search').value.trim()).split(/\s+/).filter(Boolean);
  const sparkGoal = $('#parent-spark').value;
  const targetDistance = plan?.target?.distance;
  const other = parentAt(pickerSlot[0] + (pickerSlot[1] === '1' ? '2' : '1'));
  const blocked = new Set([plan?.trainee?.charaId, state.runs.find(run => run.key === other)?.charaId]);
  const stars = run => run.sparks.find(row => row.kind === 'pink' && row.target === (sparkGoal || targetDistance))?.stars ?? 0;
  const rows = state.runs.filter(run => run.selection === 'owned' && run.presence !== 'historical' &&
    !blocked.has(run.charaId) && (!sparkGoal || stars(run)) &&
    query.every(term => searchText([fullName(run), run.rating, ...run.sparks.map(row => row.name)].join(' ')).includes(term)));
  rows.sort((a, b) => stars(b) - stars(a) || (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name));
  $('#parent-result-count').textContent = n(rows.length) + ' ' + t('dostępnych runów', 'eligible runs');
  $('#parent-results').innerHTML = rows.map(run => `<button type="button" class="parent-result" data-parent-key="${escape(run.key)}"
    aria-pressed="${run.key === parentAt(pickerSlot)}">${parentBadge(run)}
    <span class="parent-result-info"><strong>${name(run)}</strong><span class="parent-facts">${parentFacts(run, sparkGoal || targetDistance)}</span></span>
    <strong class="parent-rating">${n(run.rating)}</strong></button>`).join('') ||
    empty(t('Brak pasujących runów. Zmień filtr.', 'No matching runs. Change the filter.'));
}

function openParentPicker(slot) {
  pickerSlot = slot;
  const dialog = $('#parent-picker');
  dialog.innerHTML = `<div class="parent-dialog-content"><div class="inline-title"><h2 id="parent-picker-title">${escape(parentSlots[slot])}</h2>
    <button class="button" type="button" id="close-parent-picker">${t('Zamknij', 'Close')}</button></div>
    <div class="parent-picker-filters">${field(t('Nazwa, strój, wynik lub spark', 'Name, outfit, score or spark'), input('parent-search', '', 'search'))}
    ${field('Pink Spark', select('parent-spark', [['', t('Dowolny', 'Any')], ...values([...distances, 'Turf', 'Dirt', ...styles])], ''))}</div>
    <small id="parent-result-count" role="status"></small><div id="parent-results" class="parent-results"></div></div>`;
  showParentResults();
  dialog.showModal();
  $('#parent-search').focus();
}

function lines() {
  if (!plan) return empty(t('Liczenie rodowodów…', 'Calculating lineages…'));
  const [a, b] = chosenPairs();
  const slot = key => {
    const run = state.runs.find(row => row.key === parentAt(key));
    return `<button type="button" class="parent-slot" data-parent-slot="${key}" aria-haspopup="dialog">
      <small>${escape(parentSlots[key])}</small><span class="parent-identity">${parentBadge(run)}
      <strong>${run ? name(run) : t('Wybierz run', 'Select a run')}${run?.rating ? ' · ' + n(run.rating) : ''}</strong></span>
      ${run ? '<span class="parent-facts">' + parentFacts(run, plan.target.distance) + '</span>' : ''}</button>`;
  };
  return `<section class="stack"><h1>${t('Porównaj rodowody', 'Compare lineages')}</h1>
    <form class="panel" id="pair-form"><div class="parent-slots">${Object.keys(parentSlots).map(slot).join('')}</div>
    <button class="button primary" ${Object.keys(parentSlots).every(key => parentAt(key)) ? '' : 'disabled'}>${t('Porównaj', 'Compare')}</button>
    ${Object.keys(pairDraft).length ? '<small> · ' + t('Wybrane zmiany czekają na porównanie.', 'Selected changes are ready to compare.') + '</small>' : ''}</form>
    <div class="panel">${a && b ? duelSummary(a, b) : '<small>INSERT_HELP</small>'}</div>
    <div class="cols">${lineageCard(a, 'A')}${lineageCard(b, 'B')}</div></section>`
    .replace('INSERT_HELP', t('Wybierz dwa rodowody lub użyj propozycji silnika.', 'Choose two lineages or use the engine shortlist.'));
}

function raceReport(report) {
  const { replay, summary, count, omitted, skillSummary } = report;
  const signed = value => value == null ? '—' :
    '<span class="' + (value > 0 ? 'race-positive' : value < 0 ? 'race-negative' : '') + '">' +
    (value > 0 ? '+' : '') + n(value) + '</span>';
  const scenarioName = row => [row.course.name, row.season, row.groundCondition, row.weather].join(' · ');
  const restricted = skillSummary.filter(skill => skill.activationScenarios > 0 &&
    skill.activationScenarios < skill.scenarioCount);
  const strongest = skillSummary.find(skill => skill.meanGain > 0.00001);
  const highlight = skillSummary.find(skill => skill.id === raceInsight?.skillId) ?? restricted[0] ?? strongest;
  return `<section class="panel race-replay">
    <div class="inline-title"><h2>${t('Odtwarzanie wyścigu', 'Race replay')}</h2>${chip('Seed ' + report.seed)}</div>
    <p id="race-freshness" class="warn" hidden></p>
    <p>${escape(scenarioName(summary[0]))} · ${escape(replay.names[0])}</p>
    <small>${n(8 - report.synthetic)} Veterans · ${n(report.synthetic)} ${report.field === 'Debuff' ?
      t('syntetycznych rywalek, w tym dwie debufferki', 'synthetic rivals, including two debuffers') :
      t('syntetycznych rywalek (bez skilli)', 'synthetic rivals (no skills)')}
      ${report.rivalOmissions ? ' · ' + t('Pominięte skille rywalek', 'Unavailable rival skills') + ' ' + n(report.rivalOmissions) : ''}</small>
    <div class="race-live"><div id="race-portrait" class="race-portrait" hidden></div>
      <div><strong id="race-clock"></strong><p id="race-telemetry"></p></div>
      <div class="race-active" id="race-activation" aria-label="${t('Ostatnie odpalenia', 'Recent activations')}"></div></div>
    <canvas id="race-canvas" class="race-screen" width="900" height="420" role="img"
      aria-label="${t('Animacja pozycji zawodników na mapie toru', 'Runner positions animated on the course map')}"></canvas>
    <section class="race-pack"><div class="inline-title"><h3>${t('Zbliżenie stawki', 'Pack view')}</h3>
      <small>${t('Odległość od liderki · tor biegu', 'Gap to leader · lane position')}</small></div>
      <div id="race-pack-list"></div></section>
    <div class="race-controls"><button type="button" class="button primary" id="race-play">Play</button>
      <label class="sr" for="race-timeline">${t('Czas odtwarzania', 'Playback position')}</label>
      <input id="race-timeline" type="range" min="0" value="0" step="0.01">
      <label class="sr" for="race-speed">${t('Tempo odtwarzania', 'Playback speed')}</label>
      ${select('race-speed', [[1, '1×'], [2, '2×'], [4, '4×'], [8, '8×']], 2)}</div>
    ${field(t('Śledź zawodnika', 'Watch runner'), select('race-watch', replay.names.map((name, i) => [i, i === 0 ? '#1 · ' + name : name]), 0))}
    ${!demo && replay.portraits?.[0] ? details(t('Portret stroju', 'Outfit portrait'),
      '<form class="actions" id="portrait-form">' +
      field(t('Lokalny obraz PNG, JPG lub WebP', 'Local PNG, JPG or WebP image'),
        '<input id="portrait-file" type="file" accept="image/png,image/jpeg,image/webp" required>') +
      '<button class="button">Import Portrait</button></form>') : ''}
    <div class="race-activations">
      <div class="inline-title"><h3>${t('Oś aktywacji', 'Skill timeline')}</h3>
        ${select('race-event-filter', [[0, t('Śledzona zawodniczka', 'Watched runner')], [1, t('Cała stawka', 'Whole field')]], 0)}</div>
      <canvas id="race-skill-timeline" width="900" height="86" aria-label="${t('Znaczniki aktywacji względem czasu', 'Activation markers by time')}"></canvas>
      <div class="race-event-list" id="race-event-list"></div>
    </div>
    ${details(t('Wyniki replaya', 'Replay finishes'), table([t('Miejsce', 'Place'), t('Zawodnik', 'Runner'), t('Czas (s)', 'Time (s)')],
      [...replay.results].sort((a, b) => a.rank - b.rank).map(row => [n(row.rank), escape(replay.names[row.index]), n(row.seconds)])))}
  </section>
  <section class="panel"><h2>${t('Test przydatności skilli', 'Skill impact test')}</h2>
    <p>${t('Dla każdego seeda silnik porównuje pełny build z buildem bez jednego skilla. Wyniki dzieli według tego, czy skill naturalnie odpalił w pełnym buildzie. Dodatnie Δ oznacza krótszy czas albo lepsze miejsce.',
      'For each seed the engine compares the full build with the same build minus one skill. Results are grouped by natural activation in the full build. Positive Δ means a faster time or better place.')}</p>
    ${table([t('Konfiguracja', 'Scenario'), t('Wygrane', 'Wins'), t('Śr. miejsce', 'Mean rank'), t('Śr. czas (s)', 'Mean time (s)')],
      summary.map(row => [escape(scenarioName(row)), n(row.wins) + '/' + n(count), n(row.averageRank), n(row.averageTime)]))}
    ${strongest ? '<p><strong>' + escape(strongest.name) + '</strong> · ' +
      t('największy średni zysk na czas w tej próbie', 'largest average time gain in this sample') + ' ' + signed(strongest.meanGain) + ' s</p>' : ''}
    ${highlight ? '<div class="branch"><h3>' + (raceInsight?.mode === 'model' ? 'Qwen · ' : '') + escape(highlight.name) + '</h3>' +
      '<p>' + t('Aktywacje w poszczególnych konfiguracjach', 'Activation by scenario') + '</p><ul>' + summary.map(row => {
        const skill = row.skills.find(row => row.id === highlight.id);
        return '<li>' + escape(scenarioName(row)) + ' · ' + n(skill.activated) + '/' + n(skill.tested) + ' · ' +
          signed(skill.gains) + ' s</li>';
      }).join('') + '</ul></div>' : ''}
    ${state.model && skillSummary.length ? '<p id="race-model-note" class="muted">' +
      t('Qwen czyta obliczony raport podczas odtwarzania.', 'Qwen reads the computed report during playback.') + '</p>' : ''}
    ${summary.map((row, i) => details(scenarioName(row), table(
      ['Skill', t('Aktywacja', 'Activated'), 'Δ s', t('Δ s gdy odpalił', 'Δ s when fired'), t('Δ s bez odpalenia', 'Δ s without firing'),
        t('Δ miejsca', 'Δ place'), t('Odpalenie od–do', 'Activation range')],
      [...row.skills].sort((a, b) => b.gains - a.gains).map(skill => [
        '<span class="art-label">' + artThumb('skill', skill.icon) + escape(skill.name) + '</span>', n(skill.activated) + '/' + n(skill.tested),
        signed(skill.gains), signed(skill.triggered.gains) + ' <small>(' + n(skill.triggered.count) + ')</small>',
        signed(skill.missed.gains) + ' <small>(' + n(skill.missed.count) + ')</small>', signed(skill.rankGain),
        skill.activations.length ? n(Math.min(...skill.activations)) + '–' + n(Math.max(...skill.activations)) + ' s' : '—',
      ])), i === 0)).join('')}
    ${omitted.length ? warning(t('Poza tabelą skilli tego builda silnika · ', 'Outside this engine build’s skill table · ') +
      omitted.map(skill => skill.name).join(', ')) : ''}
    <small>${t('Zmiana listy skilli może zmienić przebieg RNG mimo tego samego seeda. Δ bez odpalenia pomaga wychwycić tę różnicę w danej próbie.',
      'Changing the skill list can change the RNG path even with the same seed. Δ without firing helps surface this difference in the sample.')}</small>
  </section>`;
}

function showRaceFreshness() {
  const badge = $('#race-freshness');
  if (!badge || !raceResult) return;
  const older = ['boot', 'catalog', 'build', 'imported'].some(key => raceResult.snapshot?.[key] !== state.snapshot?.[key]);
  badge.hidden = !raceDraft && !older;
  badge.textContent = raceDraft ? t('Zmieniono konfigurację. Raport poniżej pochodzi z poprzedniej próby.', 'Settings changed. This report is from the previous trial.') :
    t('Po tym pomiarze odświeżono dane konta lub katalog.', 'Account or catalog data was refreshed after this run.');
}

function abResults(result) {
  if (!result) return '';
  return '<p>' + t('Pary zakończonych prób', 'Completed pairs') + ' ' + n(result.paired) + ' / ' + n(result.count) +
    ' · A &lt; B ' + n(result.betterA) + ' · Δ A−B ' + n(result.meanDelta) + ' s</p>' +
    table([t('Wariant', 'Variant'), t('Mediana (s)', 'Median (s)'), t('Wygrane', 'Wins'), t('Zaobserwowane aktywacje', 'Observed activations')],
      ['A', 'B'].map(key => [escape(result.names?.[key] ?? key), n(result[key].median), n(result[key].wins),
        escape(result[key].results.flatMap(row => row.activationTimes).map(n).join(', ') || '—')]));
}

function raceAB() {
  if (!raceResult?.comparisonSkills?.length) return '';
  const choices = [['', t('Wybierz skill', 'Choose a skill')], ...[...raceResult.comparisonSkills]
    .sort((a, b) => Number(b.inherited) - Number(a.inherited) || a.name.localeCompare(b.name))
    .map(row => [row.id, row.name + (row.inherited ? ' · inherited' : '')])];
  return `<form class="panel" id="race-ab-form"><h2>${t('Porównaj dwa skille', 'Compare two skills')}</h2>
    <p>${t('Używa zapisanej konfiguracji powyższego replayu i 16 wspólnych seedów.', 'Uses the replay configuration above and 16 matched seeds.')}</p>
    <div class="filters">${field('Skill A', select('race-ab-a', choices, veteranAB?.a))}${field('Skill B', select('race-ab-b', choices, veteranAB?.b))}</div>
    <button class="button">Run A/B</button>${abResults(veteranAB)}</form>`;
}

function raceLab() {
  if (!state.raceLab) return '<div class="panel"><h2>Race Lab</h2>' + warning(t('Brakuje lokalnego GlobalSim z danymi v77.',
    'Local GlobalSim with the v77 data is missing.')) + '</div>';
  const eligible = state.runs.filter(run => Object.values(run.stats).every(value => Number.isInteger(value) && value > 0 && value <= 3000));
  const runners = [...eligible].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).map(run => [run.key, fullName(run) + ' · ' + n(run.rating)]);
  const courses = state.courses.filter(course => state.raceLab.courses.includes(course.id));
  const preferred = raceSettings?.courseId || plan?.target?.courseId || target.courseId ||
    courses.find(row => row.distance === target.distance && row.surface === target.surface)?.id;
  const settings = raceSettings ?? {};
  const targetEvent = plan?.target?.event ?? plan?.target?.forecast?.race;
  return `<form class="panel" id="race-form"><div class="inline-title"><h2>Race Lab</h2>${chip('GlobalSim ' + state.raceLab.version, 'green')}</div>
    <p>${t('Wybierz zapisany run. Companion sprawdzi go na trasie, a potem powtórzy testy skilli w innych warunkach. Roster dobiera rywalki z Twoich zapisanych veteranów.',
      'Choose a saved run. Companion will race it and repeat skill tests in other conditions. Roster selects rivals from your saved veterans.')}</p>
    <div class="filters">
      ${field('Veteran', select('race-runner', runners, settings.key ?? evaluated?.run.key))}
      ${field(t('Tor', 'Course'), select('race-course', courses.map(course => [course.id, course.name]), preferred))}
      ${field(t('Styl', 'Style'), select('race-style', values([...styles, 'Runaway']), settings.style ?? target.style))}
      ${field(t('Stawka', 'Field'), select('race-field', values(['Roster', 'Casual', 'Standard', 'Strong', 'Debuff']), settings.field ?? 'Roster'))}
      ${field(t('Pora roku', 'Season'), select('race-season', values(['Spring', 'Summer', 'Autumn', 'Winter']), settings.season))}
      ${field(t('Pogoda', 'Weather'), select('race-weather', values(['Sunny', 'Cloudy', 'Rainy', 'Snowy']), settings.weather ?? ['Sunny', 'Cloudy', 'Rainy', 'Snowy'][targetEvent?.weather - 1]))}
      ${field(t('Nawierzchnia', 'Going'), select('race-ground', values(['Good', 'Yielding', 'Soft', 'Heavy']), settings.groundCondition ?? ['Good', 'Yielding', 'Soft', 'Heavy'][targetEvent?.ground - 1]))}
      ${field(t('Seedy na konfigurację', 'Seeds per scenario'), select('race-count', values([8, 12, 24]), settings.count ?? 12))}
      ${field('Seed', input('race-seed', settings.seed ?? 100, 'number', 'min="0" max="2147483620" required'))}
    </div><button class="button primary" ${runners.length && courses.length ? '' : 'disabled'}>Run Race Lab</button>
    ${!runners.length || !courses.length ? warning(t('Potrzebujesz zapisanego veterana i toru obsługiwanego przez GlobalSim.',
      'Race Lab needs a saved veteran and a course covered by GlobalSim.')) : ''}
  </form>${raceResult ? raceReport(raceResult) + raceAB() : ''}`;
}

function insightFor(page, advice = state?.advice) {
  if (!advice || demo) return '';
  const pick = advice.selected;
  const title = t('Ostatni wybór AI dla konta', 'Last AI choice for your account');
  const why = ({
    'match-deadline': t('Priorytet to przygotowanie finalnej Umy przed zawodami.', 'The priority is preparing the final Uma before the event.'),
    'branch-quality': t('Ta ścieżka daje większy zysk na bieżącej gałęzi.', 'This route focuses on improving the current branch.'),
    'long-term': t('Ta ścieżka inwestuje w dawców na kolejne pokolenia.', 'This route invests in donors for future generations.'),
    'pursue-target': t('Ten run odpowiada obecnemu celowi konta.', 'This run serves the current account goal.'),
  })[advice.reason];
  const planLine = option => escape(option.trainee) + ' · ' + escape(roleName(option.role)) + ' · ' +
    n(option.careers) + ' ' + t('karier', 'careers') + (option.parents?.length ? ' · ' + escape(option.parents.join(' + ')) : '') +
    (option.donor ? ' · GP ' + n(option.slot) + ' · ' + escape((option.replace || '—') + ' → ' + option.donor) : '') +
    (option.scoreGain ? ' · Δ ' + n(option.scoreGain) : '');
  if (page === 'cards') {
    if (!advice.support) return '';
    return `<article class="panel ai-inline"><h2>${title}</h2><p>${escape(advice.support.name)} · Lv ${n(advice.support.level)}
      → ${n(advice.support.cap)} · LB ${n(advice.support.lb)} · ${escape(advice.goal)}</p></article>`;
  }
  if (page === 'roster' || page === 'analysis') {
    if (!advice.veteran) return '';
    return `<article class="panel ai-inline"><h2>${t('AI poleca test', 'AI recommends testing')}</h2>
      <p>${escape(advice.veteran.name)} · ${n(advice.veteran.rating)} · Aptitude ${escape(advice.veteran.aptitude)} · ${escape(advice.goal)}</p>
      ${advice.veteran.key ? `<button type="button" class="button" data-race-veteran="${escape(advice.veteran.key)}">${t('Otwórz Race Lab', 'Open Race Lab')}</button>` : ''}</article>`;
  }
  return `<article class="panel ai-inline"><div class="inline-title"><h2>${title}</h2>
    <a href="#study">${t('Konsola AI', 'AI console')}</a></div>
    <p><strong>${planLine(pick)}</strong></p><p>${escape(advice.goal)} · ${why ?? ''} · ${escape(ymd(advice.at))}</p>
    ${advice.options.length > 1 ? details(t('Porównane ścieżki Parent, GP i GGP', 'Compared Parent, GP and GGP paths'),
      '<ul>' + advice.options.map(option => '<li>' + planLine(option) + '</li>').join('') + '</ul>') : ''}
    </article>`;
}

const aiSlot = page => '<div data-ai-advice="' + page + '">' + insightFor(page) + '</div>';

function roadmapCard(roadmap) {
  if (!roadmap) return '';
  return `<section class="panel"><div class="inline-title"><h2>${t('Plan konta na 90 dni', '90-day account plan')}</h2>
    ${chip(t('Cele do sprawdzenia', 'Projects to review') + ' ' + n(roadmap.pending))}</div>
    ${roadmap.catalog !== state?.catalog?.version ? '<small>' + t('Zapisana analiza czeka na ponowne przeliczenie dla bieżącego katalogu.', 'The saved analysis is awaiting a review for the current catalog.') + '</small>' : ''}
    ${roadmap.entries.map(({ goal, result }) => details((goal.name ? goal.name + ' · ' : '') + goal.profile +
      (goal.date ? ' · ' + goal.date : ''), '<p><strong>' + escape(result.first ?? '—') + '</strong> · ' + n(result.careers) +
      ' ' + t('udanych karier', 'successful careers') + (result.gain != null ? ' · Δ ' + n(result.gain) : '') + '</p>' +
      (result.steps.length ? '<ol>' + result.steps.map(step => '<li>' + escape(roleName(step.role) + ' · ' + step.trainee) +
        '<small> · ' + escape([step.scenario, step.keep && step.keep.spark + ' ' + step.keep.stars + '★',
          step.aptitude && step.aptitude.name + ' ' + step.aptitude.old + ' → ' + step.aptitude.next].filter(Boolean).join(' · ')) + '</small>' +
        (step.matchingDeck?.matching ? '<small> · ' + t('Zapisane runy tej trainee w scenariuszu z tym zestawem ID', 'Saved runs for this trainee, scenario and card IDs') + ' ' + n(step.matchingDeck.matching) +
          ' · ' + t('nieznane historyczne poziomy i tryb', 'historical levels and mode unknown') + '</small>' : '') +
        (step.upgrades?.length ? '<ul>' + step.upgrades.map(upgrade => '<li>' + escape(upgrade.name) + ' · Lv ' + n(upgrade.level) + ' → ' + n(upgrade.cap) +
          ' · ' + escape(upgrade.change.map(row => row.name + ' +' + n(row.value)).join(' · ')) +
          (upgrade.unlocksUnique ? ' · Unique' : '') + '</li>').join('') + '</ul>' : '') + '</li>').join('') + '</ol>' :
        warning(t('Brakuje działającego setupu dla tego celu.', 'A usable setup is missing for this goal.'))) +
      (result.beneficiaries?.length ? '<p>' + t('Potencjalne zastosowania', 'Possible beneficiaries') + ' · ' +
        escape(result.beneficiaries.map(row => row.trainee + (row.gain != null ? ' Δ ' + n(row.gain) : '')).join(' · ')) + '</p>' : ''))).join('')}
    ${roadmap.watch.length ? details(t('Obserwowane terminy z JP', 'JP dates to watch'),
      '<ul>' + roadmap.watch.map(row => '<li>' + escape([row.date, row.name, row.profile].join(' · ')) + '</li>').join('') + '</ul>' +
      '<small>' + t('Przewidywane terminy Global na podstawie JP.', 'Estimated Global dates based on JP.') + '</small>') : ''}
  </section>`;
}

function studyReadout() {
  if (!study) return empty(t('Łączenie z lokalnym AI…', 'Connecting to the local AI…'));
  const phases = {
    starting: t('Rozruch', 'Starting'), reviewing: t('Porównuję ścieżki konta', 'Comparing account paths'),
    choosing: t('Wybieram kolejną hipotezę', 'Choosing a hypothesis'), simulating: t('GlobalSim rozgrywa próby', 'GlobalSim is running trials'),
    running: t('Gotowy do kolejnej próby', 'Ready for the next trial'), paused: t('Wstrzymano', 'Paused'),
    interpreting: t('Oceniam wynik prób', 'Interpreting the trials'),
    'reading-master': t('Sprawdzam rekordy klienta Steam', 'Reviewing Steam client records'),
    roadmap: t('Analizuję długoterminowy cel konta', 'Reviewing a long-term account goal'),
    retry: t('Ponowię próbę', 'Retry scheduled'), unavailable: t('GlobalSim niedostępny', 'GlobalSim unavailable'),
    'waiting-data': t('Czekam na katalog Global', 'Waiting for the Global catalog'),
    'queue-empty': t('Kolejka prób jest pusta', 'No new trials in the queue'),
    'engine-only': t('Automatyczne pomiary bez Qwen', 'Automatic measurements without Qwen'),
    'model-unavailable': t('Model niedostępny', 'Local model unavailable'),
  };
  const themes = {
    inheritance: t('Dziedziczenie', 'Inheritance'), synergy: t('Synergia', 'Synergy'), debuff: t('Presja debuffów', 'Debuff pressure'),
    course: t('Warunki toru', 'Course conditions'), coverage: t('Nowy obszar', 'New area'), verify: t('Weryfikacja', 'Verification'),
  };
  const experiment = item => escape(item.skills.join(' + ') + ' · ' + item.course + ' · ' + item.style + ' · ' + fieldName(item.field));
  const conclusions = {
    'test-on-veteran': t('Sprawdź na zapisanym veteranie', 'Test on a saved veteran'),
    'keep-for-this-context': t('Zachowaj wniosek dla tych warunków', 'Keep the finding for these conditions'),
    'keep-pair-hypothesis': t('Zachowaj hipotezę o synergii', 'Retain the synergy hypothesis'),
    'retest-with-other-conditions': t('Powtórz przy innych warunkach', 'Retest under different conditions'),
  };
  const question = ({
    'deadline-or-foundation': t('Co mam traktować jako priorytet, start w najbliższym Champions Meeting czy budowę mocniejszych gałęzi na przyszłość?',
      'Should I prioritize the next Champions Meeting or improve the long-term lineage?'),
    'prioritize-style': t('Który styl mam teraz badać w pierwszej kolejności?', 'Which style should I study first?'),
  })[study.advice?.question];
  const c = study.coverage;
  return `<section class="panel"><div class="inline-title"><h2>Qwen2.5 · GlobalSim</h2>
      ${chip(phases[study.status] ?? study.status, 'green')}${study.runtime?.backend ? chip(study.runtime.backend) : ''}</div>
    <div class="metrics">${metric(t('Ukończone hipotezy AI', 'AI hypotheses tested'), study.studies)}
    ${metric(t('Pomiary silnika', 'Engine measurements'), study.measurements)}
    ${metric(t('Seedy na wariant', 'Seeds per variant'), study.samples)}
    ${metric(t('Różne skille w próbach Qwen', 'Distinct skills in Qwen trials'), study.tested?.skills)}
    ${metric(t('Tory w próbach Qwen', 'Courses in Qwen trials'), study.tested?.courses)}</div>
    ${study.active ? '<p><strong>' + escape(themes[study.active.reason] ?? study.active.reason) + '</strong> · ' + experiment(study.active) + '</p>' : ''}
    ${study.remaining == null ? '' : '<p>' + t('Do automatycznej pauzy pozostało ', 'Trials remaining before automatic pause ') + n(study.remaining) + '</p>'}
    ${question ? '<p><strong>' + t('Pytanie AI', 'AI question') + '</strong><br>' + escape(question) + '</p>' : ''}
    <button class="button" type="button" id="study-toggle" data-paused="${study.status === 'paused'}"
      ${study.status === 'unavailable' ? 'disabled' : ''}>${study.status === 'paused' ? 'Resume' : 'Pause'}</button>
  </section>
  ${insightFor('plan', study.advice)}
  ${roadmapCard(study.roadmap)}
  ${c ? `<section class="panel"><h2>${t('Pokrycie danych', 'Data coverage')}</h2>
    <p>${escape(c.source ?? c.catalog)} · Steam ${escape(c.build ?? '—')} · ${n(c.tableCount)} ${t('tabel', 'tables')}</p>
    <p>${n(c.master.card_data)} ${t('wariantów', 'outfits')} · ${n(c.master.support_card_data)} Support Cards ·
      ${n(c.master.skill_data)} Skills · ${n(c.master.succession_factor)} Factors</p>
    <p>${n(c.matched)} ${t('nazwanych skilli z katalogu ma definicję w GlobalSim.', 'named catalog skills have a GlobalSim definition.')}</p>
    <p>${n(c.supportEffects)} ${t('kart Global z efektami odczytanymi z Steam.', 'Global cards with effects read from Steam.')}</p>
    <small>${t('Wiedza obejmuje rekordy dostępne lokalnie. Simulacja wymaga obsługiwanej wersji warunków i efektów.',
      'Knowledge is grounded in locally available records. Simulation requires supported conditions and effects.')}</small></section>` : ''}
  <section class="panel"><h2>${t('Przebieg badań', 'Research activity')}</h2><ol class="study-log">
    ${(study.activity ?? []).map(({ seq, kind, at, item }) => {
      if (kind === 'finding') return '<li data-entry="' + escape(seq) + '"><time>' + escape(ymd(at)) + '</time><strong>' + t('Zapisano pomiar', 'Measurement saved') + '</strong><p>' +
        escape([item.short.course, item.short.style, fieldName(item.short.field)].join(' · ')) + '</p>' +
        details(t('Aktywacje i dane próby', 'Activations and trial evidence'), table(['Skill',
          item.kind === 'pair' ? t('Aktywacje w parze', 'Activations in pair') : t('Aktywacje', 'Activations'),
          item.kind === 'pair' ? t('Δ s osobno', 'Δ s individually') : 'Δ s'],
          item.short.outcomes.map(row => [escape(row.name), n(row.activated) + '/' + n(item.short.n), n(row.gain)])) +
          '<small>Steam ' + escape(item.build ?? '—') + ' · GlobalSim ' + escape(item.engine ?? '—') + '</small>', Boolean(studyQuery.find)) +
        (item.result.synergy === undefined ? '' : '<small>Δ ' + n(item.short.gain) + ' s · ' + t('Synergia', 'Synergy') + ' ' + n(item.result.synergy) + ' s</small>') +
        (item.conclusion ? '<p>Qwen · ' + escape(conclusions[item.conclusion.type] + (item.conclusion.skill ? ' · ' + item.conclusion.skill : '')) + '</p>' : '') + '</li>';
      if (kind === 'decision') return '<li><time>' + escape(ymd(at)) + '</time><strong>Qwen · ' +
        escape(themes[item.reason] ?? item.reason) + '</strong><p>' + experiment(item) + '</p></li>';
      if (kind === 'advice') return '<li><time>' + escape(ymd(at)) + '</time><strong>' + t('Wybór dla konta', 'Account choice') +
        '</strong><p>' + escape(item.trainee + ' · ' + roleName(item.choice)) + '</p></li>';
      if (kind === 'roadmap') return '<li><time>' + escape(ymd(at)) + '</time><strong>' + t('Przeliczono cel długoterminowy', 'Long-term goal evaluated') +
        '</strong><p>' + escape(item.name + ' · ' + item.profile) + '</p></li>';
      if (kind === 'priority') return '<li><time>' + escape(ymd(at)) + '</time><strong>' + t('Priorytet od Ciebie', 'Owner priority') +
        '</strong><p>' + escape(item.text) + '</p></li>';
      if (kind === 'source') return '<li><time>' + escape(ymd(at)) + '</time><strong>Qwen · Steam master.mdb</strong><p>' +
        escape(item.name + ' · ' + item.topic + ' · ' + (themes[item.reason] ?? item.reason)) + '</p>' +
        (item.condition ? '<small>' + escape(item.condition) + '</small>' : '') + '</li>';
      return '<li><time>' + escape(ymd(at)) + '</time>' + t('Zaplanowano ponowienie zapytania', 'Model retry scheduled') + '</li>';
    }).join('')}
  </ol></section>`;
}

function studyView() {
  if (demo) return empty(t('Przełącz na Moje konto, aby zobaczyć konsolę i sterować badaniami.', 'Switch to My account to open and control research.'));
  return `<section class="stack"><h1>${t('Konsola AI', 'AI research console')}</h1>
    <form class="panel" id="study-note-form">${field(t('Priorytet badań lub odpowiedź dla AI', 'Research priority or reply to AI'),
      '<textarea id="study-note" maxlength="500" required></textarea>')}
      <button class="button primary">Send Priority</button></form>
    <form class="panel actions" id="study-budget-form">
      ${field(t('Liczba kolejnych hipotez (0 = bez limitu)', 'Number of next hypotheses (0 = unlimited)'),
        input('study-budget', '', 'number', 'min="0" max="5000" required'))}
      <button class="button">${t('Ustaw limit', 'Set limit')}</button></form>
    <form class="panel filters" id="study-search-form">
      ${field(t('Szukaj w historii', 'Search history'), input('study-find', studyQuery.find, 'search', 'maxlength="100"'))}
      ${field(t('Typ wpisu', 'Entry type'), select('study-kind', [['', t('Wszystkie', 'All')], ['finding', t('Pomiary', 'Measurements')],
        ['decision', t('Hipotezy', 'Hypotheses')], ['source', t('Dane gry', 'Game data')], ['advice', t('Rady', 'Advice')],
        ['roadmap', t('Plan konta', 'Account plan')]], studyQuery.kind))}
      ${field(t('Wpisy', 'Entries'), select('study-limit', values([16, 40, 120]), studyQuery.limit))}
      <button class="button">${t('Filtruj', 'Filter')}</button></form>
    <div class="stack" id="study-readout">${studyReadout()}</div></section>`;
}

function evaluations() {
  const list = state.runs.map(run => [run.key, fullName(run) + ' · ' + n(run.rating)]);
  const tabs = `<div class="actions">
    <button type="button" class="button" data-analysis-view="race" aria-pressed="${analysisView === 'race'}">Race Lab</button>
    <button type="button" class="button" data-analysis-view="evaluation" aria-pressed="${analysisView === 'evaluation'}">${t('Ocena veterana', 'Veteran evaluation')}</button>
    <button type="button" class="button" data-analysis-view="advanced" aria-pressed="${analysisView === 'advanced'}">A/B · JSON</button></div>`;
  return `<section class="stack"><h1>${t('Ocena i symulacja', 'Evaluation & simulation')}</h1>
    ${tabs}${aiSlot('analysis')}
    ${analysisView === 'race' ? raceLab() : analysisView === 'evaluation' ? `<form class="panel" id="veteran-form">${field('Veteran', select('veteran', list, evaluated?.run.key))}
    <button class="button primary" ${list.length ? '' : 'disabled'}>${t('Oceń', 'Evaluate')}</button>
    ${evaluated ? '<h2>' + name(evaluated.run) + '</h2>' +
      tags(evaluated.aptitudes.map(row => chip(row.name + ' ' + (row.grade ?? '—'), 'pink'))) +
      table([t('Stat', 'Stat'), t('Wynik', 'Observed'), t('Próg orientacyjny', 'Indicative target')],
        evaluated.stats.map(row => [escape(row.name), n(row.observed), n(row.benchmark)])) +
      table(['Skill', t('Dopasowanie', 'Fit')], evaluated.skills.map(row => [escape(row.name), escape(fitLabel(row.fit.evidence))])) : ''}
    </form>` : `<div class="panel"><form id="sim-form" class="stack"><h2>Race Simulation A/B · JSON</h2>
      ${field(t('Wyścig GlobalSim jako JSON lub pojedyncza linia JSONL', 'GlobalSim race as JSON or one JSONL line'), '<input type="file" id="sim-source" accept=".json,.jsonl">')}
      <div class="filters">
        ${field(t('Indeks zawodnika', 'Runner index'), input('sim-runner', 0, 'number', 'min="0" max="17"'))}
        ${field(t('ID skilla A', 'Skill A ID'), input('sim-a', '', 'number', 'min="1"'))}
        ${field(t('ID skilla B', 'Skill B ID'), input('sim-b', '', 'number', 'min="1"'))}
        ${field('Seed', input('sim-seed', 100, 'number', 'min="0"'))}
        ${field(t('Próbki', 'Samples'), input('sim-count', 25, 'number', 'min="10" max="100"'))}
      </div>
      <button class="button primary" ${state.simulator ? '' : 'disabled'}>Run A/B</button>
      ${abResults(simResult)}</form></div>`}</section>`;
}

const tierRoles = () => [['racer', t('Build wyścigowy', 'Race build')], ['parent', 'Parent Farming'], ['debuffer', 'Debuffer']];
const tierScopes = () => [['owned', t('Moja kolekcja', 'My collection')], ['global', 'Global'], ['jp', 'JP'],
  ['jp-only', t('JP poza Global', 'JP outside Global')]];

function tierResults(result, limit = Infinity) {
  if (!result) return empty(t('Liczenie rankingu…', 'Calculating tiers…'));
  if (!result.version) return empty(t('Katalog JP czeka na pierwszą synchronizację.', 'The JP catalog is waiting for its first sync.'));
  if (!result.rows.length) return empty(t('Brak kart tego typu w wybranej puli.', 'There are no cards of this type in the selected pool.'));
  const { settings } = result;
  return `<section class="stack"><div class="panel tier-summary"><div class="inline-title"><h2>${escape(settings.type)} · ${escape(settings.surface + ' ' + settings.distance)}</h2>
    ${chip(result.region)}${chip(n(result.rows.length) + ' ' + t('kart', 'cards'))}</div>
    <p>${escape(tierRoles().find(row => row[0] === settings.role)?.[1])} · ${escape(settings.style)} · ${escape(result.asOf)}</p>
    <small>${t('Wynik względny dla tej puli i profilu. Wagi Trening / Skille / Wyścigi', 'Relative score for this pool and profile. Weights Training / Skills / Racing')}
      ${result.weights.map(value => n(value * 100) + '%').join(' / ')}. ${t('Ranking heurystyczny.', 'Heuristic ranking.')}</small></div>
    <div class="tier-board">${result.rows.slice(0, limit).map((card, i) => `<article class="tier-row panel">
      <span class="tier-badge" data-tier="${escape(card.tier)}">${escape(card.tier)}<small>#${i + 1}</small></span>
      ${visualAsset('support', card.id, card.type, 'tier-art')}
      <div class="tier-card-info"><h3>${escape(card.name)}</h3><div class="tag-row">${chip('Lv ' + n(card.level) + ' · LB ' + n(card.limitBreak))}
        ${settings.scope !== 'owned' && card.owned ? chip(t('Posiadana', 'Owned'), 'green') : ''}${!card.onGlobal ? chip('JP','pink') : ''}</div>
        ${(card.jpRelease || card.globalRelease) ? `<small>JP ${escape(card.jpRelease ?? '—')} · Global ${escape(card.globalRelease ?? '—')}</small>` : ''}
        <div class="tier-skills">${card.skills.map(skill => `<span class="skill-chip" title="${skill.event ? 'Event' : 'Hint'}">${artThumb('skill', skill.iconId)}${escape(skill.name)}</span>`).join('')}</div></div>
      <dl class="tier-metrics"><div><dt>${t('Wynik', 'Score')}</dt><dd>${n(card.relative)}</dd></div>
        <div><dt>${t('Trening', 'Training')}</dt><dd>${n(card.training)}</dd></div><div><dt>Skills</dt><dd>${n(card.hints)}</dd></div>
        <div><dt>${t('Wyścigi', 'Racing')}</dt><dd>${n(card.race)}</dd></div></dl></article>`).join('')}</div></section>`;
}

function tierView() {
  const filters = tierSettings;
  return `<section class="stack"><h1>${t('Tier lista kart', 'Support tiers')}</h1>
    <form class="panel" id="tier-form"><div class="filters tier-filters">
      ${field(t('Pula kart', 'Card pool'), select('tier-scope', tierScopes(), filters.scope))}
      ${field(t('Typ karty', 'Card type'), select('tier-type', values(['Speed', 'Stamina', 'Power', 'Guts', 'Wit', 'Friend', 'Group']), filters.type))}
      ${field(t('Rola', 'Role'), select('tier-role', tierRoles(), filters.role))}
      ${field(t('Styl', 'Style'), select('tier-style', values(styles), filters.style))}
      ${field(t('Dystans', 'Distance'), select('tier-distance', values(distances), filters.distance))}
      ${field(t('Nawierzchnia', 'Surface'), select('tier-surface', values(['Turf', 'Dirt']), filters.surface))}
      ${field(t('Tor', 'Course'), select('tier-course', [['', t('Dowolny', 'Any')], ...state.courses.map(course => [course.id, course.name])], filters.courseId))}
      ${filters.scope === 'owned' ? '' : field('Limit Break', select('tier-lb', [[4, 'MLB'], ...[0, 1, 2, 3].map(i => [i, 'LB ' + i])], filters.lb))}
    </div><button class="button primary">${t('Przelicz ranking', 'Calculate tiers')}</button></form>
    <div id="tier-results">${tierResults(tiers)}</div></section>`;
}

async function loadTiers() {
  const serial = ++tierRequest;
  const result = await post('support-tiers', { tier: tierSettings });
  if (serial !== tierRequest || active() !== 'tiers') return;
  tiers = result;
  $('#tier-results').innerHTML = tierResults(result);
}

function ask() {
  const content = answer ? `<div class="panel"><h2>${answer.mode === 'model' ? t('Wyjaśnienie modelu', 'Model explanation') : t('Dane z silnika', 'Engine findings')}</h2>
    ${answer.modelError ? warning(t('Model niedostępny. Wyświetlam dane silnika.', 'Model unavailable. Showing engine results.')) : ''}
    ${answer.answer ? '<p class="answer">' + escape(answer.answer) + '</p>' : ''}
    ${answer.tierList ? tierResults(answer.tierList, 10) : ''}
    ${answer.recentStudy?.length ? table([t('Próba AI', 'AI trial'), 'Skill', t('Aktywacje', 'Triggers'), 'Δ s'],
      answer.recentStudy.flatMap(trial => trial.outcomes.map(row => [escape(trial.course + ' · ' + trial.style), escape(row.name),
        n(row.activated) + '/' + n(trial.n), n(row.gain)]))) : ''}
    ${answer.facts.choices && (answer.mode === 'engine' || /g1|affinity|rodow/i.test(conversation.at(-1)?.question ?? '')) ?
      table([t('Patrząc na rodowód', 'Lineage'), 'Base affinity', 'G1'], answer.facts.choices.map(pair =>
      [escape(pair.parents.join(' + ')), n(pair.affinity), n(pair.sharedG1Points)])) : ''}
    ${answer.facts.scenarioEvidence?.rows?.length && (answer.mode === 'engine' || /ss|ura|scenar/i.test(conversation.at(-1)?.question ?? '')) ?
      table([t('Scenariusz', 'Scenario'), 'SS+ / N', t('Mediana', 'Median')], answer.facts.scenarioEvidence.rows.map(row =>
        [escape(row.name), n(row.account.reached) + ' / ' + n(row.account.count), n(row.account.median)])) : ''}
    ${answer.facts.steps?.length ? '<ul>' + answer.facts.steps.map(step => '<li>' + escape(step.trainee + ' · ' +
      step.parents.map(parent => parent.name + ' ' + n(parent.rating)).join(' + ')) + '</li>').join('') + '</ul>' : ''}
    <small>${escape(answer.knowledgeVersion)}</small>
    <ul>${answer.sources.map(source => `<li><a href="${escape(source.url)}" target="_blank" rel="noopener noreferrer">${escape(source.title)}</a></li>`).join('')}</ul></div>` : '';
  return `<section class="stack"><h1>${t('Zapytaj o wynik', 'Ask about the result')}</h1>
    <form class="panel" id="ask-form"><label class="sr" for="question">${t('Pytanie', 'Question')}</label>
      <textarea id="question" maxlength="1000" required placeholder="${t('Np. tier lista Wit JP, Front Runner, Medium', 'E.g. Wit support tier list JP, Front Runner, Medium')}"></textarea>
      <label><input id="use-model" type="checkbox" ${state.model ? 'checked' : 'disabled'}> ${t('Lokalny model llama.cpp', 'Local llama.cpp model')}</label>
      <button class="button primary">${t('Wyjaśnij', 'Explain')}</button>
    </form>${conversation.slice(0, -1).map(entry => details(entry.question,
      '<p class="answer">' + escape(entry.answer ?? t('Obliczenia silnika', 'Engine findings')) + '</p>')).join('')}${content}</section>`;
}

function liveStatus() {
  const statuses = {
    ok: t('Automatyczny odczyt kolekcji działa.', 'Automatic collection sync is active.'),
    partial: t('Część kolekcji została odczytana. Companion ponowi próbę w grze.', 'Some collection data was read. Companion will check the game again.'),
    waiting: t('Oczekiwanie na wczytanie konta w grze.', 'Waiting for the game to load your account.'),
    offline: t('Gra jest zamknięta. Companion sprawdza ponownie automatycznie.', 'The game is closed. Companion will check again automatically.'),
    denied: t('Windows odmówił odczytu. Automatyczne próby zostały wstrzymane.', 'Windows denied the read. Automatic attempts have paused.'),
    incompatible: t('Czytnik nie potwierdził zgodności z aktualnym klientem. Zapisane dane pozostają dostępne.', 'The reader could not validate the current client. Saved data is still available.'),
    'different-account': t('Wykryto inne konto. Automatyczne próby zostały wstrzymane.', 'A different account was detected. Automatic attempts have paused.'),
  };
  const live = state?.live;
  return statuses[live?.status] ?? t('Lokalny czytnik jest niedostępny w tej instalacji.', 'The local reader is unavailable in this installation.');
}

function artStatus(info = state.gameArt) {
  const label = ({
    unavailable: t('Brakuje lokalnego czytnika grafik.', 'The local art reader is unavailable.'),
    waiting: t('Czekam na katalog i pliki gry.', 'Waiting for the catalog and game files.'),
    reading: t('Sprawdzam lokalne pakiety grafik.', 'Checking local art bundles.'),
    'steam-updating': t('Steam aktualizuje grę.', 'Steam is updating the game.'),
    'manifest-missing': t('Brak czytelnego manifestu grafik.', 'No readable art manifest was found.'),
    'assets-missing': t('Manifest jest czytelny. Brakuje pasujących pakietów na dysku.', 'The manifest is readable. Matching bundles are missing on disk.'),
    'not-readable': t('Pakiety są na dysku. Standardowy czytnik nie zdekodował tekstur.', 'The files are on disk. The standard reader did not decode the textures.'),
    'reader-error': t('Czytnik nie ukończył sprawdzania pakietów.', 'The reader could not finish checking the bundles.'),
    partial: t('Część grafik jest gotowa.', 'Some artwork is available.'),
    cached: t('Wyświetlam grafiki z ostatniego odczytu.', 'Showing graphics from the last read.'),
    ok: t('Grafiki z gry są gotowe.', 'Game artwork is ready.'),
  })[info?.status] ?? t('Sprawdzanie grafik niedostępne.', 'Artwork status is unavailable.');
  const errorLabel = ({ 'lz4-block': 'LZ4', 'size-mismatch': t('Rozmiar pliku', 'File size'),
    'unsupported-header': t('Format nagłówka', 'Header format'), 'texture-missing': t('Brak tekstury', 'Missing texture'),
    'texture-unreadable': t('Odczyt tekstury', 'Texture read'), 'bundle-unreadable': t('Odczyt pakietu', 'Bundle read') });
  const coverage = info?.coverage;
  return `${info?.public ? `<p>${t('GameTora · lokalnie zapisane obrazy', 'GameTora · images in local cache')} <strong>${n(info.public.cached)}</strong> ·
      <a href="https://gametora.com/umamusume" target="_blank" rel="noopener noreferrer">GameTora</a> · © Cygames</p>` : ''}
    <p id="art-status-label">Steam · ${escape(label)}</p>${coverage ? table([t('Typ', 'Type'), t('Na dysku', 'On disk'),
    t('Gotowe', 'Ready'), t('Błędy odczytu pakietów', 'Bundle read failures')],
  [['trainee', t('Portrety', 'Portraits')], ['support', t('Karty', 'Cards')], ['skill', t('Ikony skilli', 'Skill icons')]].map(([key, title]) => {
    const row = coverage[key];
    const issues = Object.entries(row.errors ?? {}).map(([kind, count]) => (errorLabel[kind] ?? kind) + ' · ' + n(count));
    return [escape(title), n(row.onDisk) + ' / ' + n(row.requested), n(row.images), escape(issues.join(', ') || '—')];
  })) : ''}${info?.decoder ? '<small>UnityPy ' + escape(info.decoder) + ' · Steam ' + escape(info.build) +
    ' · ' + escape(ymd(info.checkedAt)) + '</small>' : ''}`;
}

function dataPage() {
  const ingested = Object.entries(state.imports).map(([file, info]) =>
    [escape(file), escape(ymd(info.at)), n(info.rows), n(info.skipped), info.source === 'live' ? 'Live' : 'JSON']);
  const missing = ['trained_chara_data.json', 'support_card_data.json', 'card_data.json'].filter(file => !state.imports[file]);
  return `<section class="stack"><h1>${t('Import konta', 'Account import')}</h1>
    ${!demo ? '<section class="panel"><h2>Live Collection</h2><p id="live-status" role="status">' +
      escape(liveStatus()) + '</p><button class="button" type="button" id="refresh-live">Sync Now</button></section>' : ''}
    <article class="panel"><h2>${t('Ostatni zapis danych', 'Last saved data')}</h2>
      ${ingested.length ? table([t('Zbiór', 'Dataset'), t('Data importu', 'Imported'), t('Rekordy', 'Rows'), t('Pominięte', 'Skipped'), t('Źródło', 'Source')], ingested) : ''}
      ${missing.length ? warning(t('Brak plików', 'Missing files') + ' · ' + missing.join(', ')) : ''}
      ${Object.keys(state.issues).length ? warning(t('Uszkodzone lub niezgodne pliki', 'Invalid or mismatched files') + ' · ' + Object.keys(state.issues).join(', ')) : ''}</article>
    <details class="panel"><summary>${t('Zaawansowane źródła i pliki ręczne', 'Advanced sources and manual files')}</summary>
    <form id="folder-form" class="panel"><h2>${t('Folder umadump', 'umadump folder')}</h2>
      <p class="muted">${t('Companion obserwuje pliki w folderze. Po zapisie nowego eksportu odświeża lokalne dane.', 'Companion watches files in this folder and updates local data when a new export is saved.')}</p>
      ${field(t('Folder', 'Folder'), input('folder', state.settings.folder))}
      <label><input type="checkbox" id="auto" ${state.settings.auto ? 'checked' : ''}> ${t('Automatyczne odświeżanie tego folderu', 'Automatically refresh this folder')}</label>
      <div class="actions"><button class="button primary">${t('Zapisz folder', 'Save folder')}</button>
        <button class="button" type="button" id="refresh">${t('Wczytaj teraz', 'Read now')}</button></div>
    </form>
    <form class="panel" id="import-form"><h2>${t('Wczytaj pliki', 'Import files')}</h2>
      <p class="muted">trained_chara_data.json · support_card_data.json · card_data.json</p>
      <div class="actions"><input id="import-files" type="file" accept=".json" multiple required><button class="button primary">Import</button></div>
    </form>
    </details>
    <form class="panel" id="catalog-form"><h2>${t('Katalog Global', 'Global catalog')}</h2>
      <p>${escape(state.catalog.version)} · ${escape(state.catalog.asOf)} · ${t('build gry', 'game build')} ${escape(state.catalog.gameVersion ?? t('nieznany', 'unknown'))}</p>
      <small>${t('Katalog odświeża się po zmianie buildu Steam lub wykryciu nowych danych konta.',
        'The catalog refreshes when the Steam build changes or new account data is detected.')}</small>
      ${demo ? '' : `<section class="game-art-report"><h3>${t('Grafiki z gry', 'Game artwork')}</h3>
        <div id="art-status" aria-live="polite">${artStatus()}</div></section>`}
      <details><summary>${t('Ręczne źródło katalogu', 'Manual catalog source')}</summary>
      <div class="cols">${field(t('Dostępność na dzień', 'Content cutoff'), input('catalog-date', state.catalog.version === 'unconfigured' ?
        new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date()) : state.catalog.asOf, 'date', 'required'))}
        ${field(t('Build gry (jeśli znany)', 'Game build (if known)'), input('catalog-version', state.catalog.gameVersion ?? ''))}</div>
      ${field(t('Opcjonalny lokalny JSON katalogu', 'Optional local catalog JSON'), '<input type="file" id="catalog-file" accept=".json">')}
      ${field(t('Opcjonalna ścieżka do Steam master.mdb', 'Optional path to Steam master.mdb'), input('master-path'))}
      ${state.master ? '<small>master.mdb · ' + n(state.master.programs) + ' ' + t('programów', 'programs') + '</small>' : ''}
      <label><input id="catalog-download" type="checkbox"> ${t('Pobierz świeże tabele GameTora', 'Fetch fresh GameTora tables')}</label>
      <button class="button primary">${t('Zaktualizuj katalog', 'Update catalog')}</button>
      <small>${t('Bez lokalnego katalogu pobiera publiczne tabele GameTora.', 'Fetches public GameTora tables if a local catalog is unavailable.')}</small></details>
      ${state.warnings.length ? details(t('Nierozpoznane identyfikatory', 'Unknown identifiers') + ' · ' + state.warnings.length,
        '<p class="code muted">' + escape(state.warnings.join(' · ')) + '</p>') : ''}
    </form>
  </section>`;
}

function futurePage() {
  const date = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date());
  const upcoming = state.events.filter(event => (event.end ?? event.start) >= date);
  const data = state.future;
  const names = [t('Nazwa', 'Name'), t('Data w JP', 'JP date'), t('Szacunek Global', 'Estimated Global')];
  const timeline = list => table(names, list.map(row => [escape(row.name), escape(row.jpStart ?? '—'), escape(row.estimatedStart ?? '—')]));
  const courses = new Map(state.courses.map(course => [course.id, course]));
  return `<section class="stack"><h1>${t('Kalendarz i zawartość JP', 'Calendar & JP content')}</h1>
    ${state.japan ? `<article class="panel"><div class="inline-title"><h2>${t('Wydane na JP', 'Released in JP')} · ${escape(state.japan.date)}</h2>
      <a class="button" href="#tiers">${t('Tier lista kart', 'Support tiers')}</a></div>
      <div class="metrics">${metric(t('Warianty trainee', 'Trainee variants'), state.japan.characters)}
      ${metric('Support Cards', state.japan.supports)}${metric(t('Skille z przypisanym źródłem', 'Skills with a linked source'), state.japan.skills)}
      ${metric(t('Scenariusze', 'Scenarios'), state.japan.scenarios)}</div></article>` : ''}
    <article class="panel"><h2>${t('Nadchodzące Champions Meeting Global', 'Upcoming Global Champions Meeting')}</h2>
      ${upcoming.length ? table(['Champions Meeting', 'Round 1', t('Tor', 'Course')], upcoming.map(row => [
        escape(row.name), escape(row.startAt ? ymd(row.startAt) : row.start), escape(courses.get(row.courseId)?.name ?? '—'),
      ])) : empty(t('Brak nowych potwierdzonych terminów w katalogu.', 'No new confirmed dates in this catalog.'))}
    </article>
    ${data ? `<article class="panel"><h2>${t('Prognozy CM na podstawie JP', 'CM projections from JP')}</h2>
      <p>${t('Daty Global w tej sekcji są prognozami. Ustawienia toru pochodzą z odpowiednich edycji JP.', 'Global dates in this section are projections. Course settings come from the corresponding JP editions.')}</p>
      ${table([...names, t('Tor', 'Course'), t('Plan', 'Plan')], data.cm.map(row => [
        escape(row.name), escape(row.jpStart ?? '—'), escape(row.estimatedStart ?? '—'), escape(courses.get(row.race?.courseId)?.name ?? '—'),
        courses.has(row.race?.courseId) ? '<button type="button" class="button" data-forecast="' + row.id + '">' + t('Użyj toru', 'Use course') + '</button>' : '',
      ]))}
      ${details(t('Historia CM w JP', 'JP CM history'), timeline(data.historical))}
    </article>
    <article class="panel"><h2>${t('Scenariusze, trainee i karty', 'Scenarios, trainees and supports')}</h2>
    ${timeline(data.scenarios)}
    ${details(t('Przyszłe warianty trainee', 'Future trainee variants') + ' · ' + n(data.trainee.length), timeline(data.trainee))}
    ${details('Support Cards · ' + n(data.support.length), timeline(data.support))}
    <p><a href="${escape(data.source)}" target="_blank" rel="noopener noreferrer">GameTora</a></p></article>` :
      empty(t('Zaktualizuj katalog Global, aby dołączyć dane JP.', 'Update the Global catalog to include the JP data.'))}
  </section>`;
}

const views = { plan: home, roster, cards, lineage: lines, analysis: evaluations, tiers: tierView, ask, study: studyView, future: futurePage, data: dataPage };
function render() {
  shell();
  if (!state) return;
  filterBar();
  $('#view').innerHTML = views[active()]();
  $('#view').setAttribute('aria-busy', 'false');
  if ($('#race-canvas') && raceResult) {
    mountReplay(raceResult.replay, t, n, state.portraits, state.gameArt?.keys, Boolean(state.gameArt?.public));
    showRaceFreshness();
  }
}

function preserveView(selector, html) {
  const view = $(selector);
  const key = summary => (summary.closest('[data-entry]')?.dataset.entry ?? '') + '/' + summary.textContent;
  const open = new Set([...view.querySelectorAll('details[open] > summary')].map(key));
  view.innerHTML = html;
  for (const summary of view.querySelectorAll('details > summary')) if (open.has(key(summary))) summary.parentElement.open = true;
}

async function loadPlan(background = false) {
  const current = ++serial;
  if (active() === 'tiers') { render(); return loadTiers(); }
  if (!['plan', 'lineage'].includes(active())) return render();
  if (!plan && !background) render();
  $('#view').setAttribute('aria-busy', 'true');
  let next;
  try { next = await post('plan'); }
  catch (error) {
    if (current === serial) $('#view').setAttribute('aria-busy', 'false');
    throw error;
  }
  if (current !== serial) return;
  plan = next;
  if (next.trainee && target.purpose !== 'parent') target.traineeId = next.trainee.id;
  if (!background) return render();
  preserveView('#view', views[active()]());
  $('#view').setAttribute('aria-busy', 'false');
}

async function refreshState(reset = false, draw = true) {
  const response = await fetch('/api/state' + (demo ? '?demo=1' : ''));
  if (!response.ok) throw new Error(t('Nie udało się odczytać danych.', 'Unable to load local data.'));
  state = await response.json();
  if (state.variants.length && !state.variants.some(variant => variant.id === Number(target.traineeId))) delete target.traineeId;
  if (reset) {
    plan = compared = evaluated = answer = simResult = raceResult = raceSettings = raceInsight = veteranAB = study = null;
    pairDraft = {};
    tiers = null;
    conversation = [];
  }
  if (draw) await loadPlan();
  else renderFreshness();
}

const showError = error => status(error.message, true);
const targetKeys = ['purpose', 'traineeId', 'style', 'surface', 'distance', 'focus', 'courseId', 'eventId', 'scenarioId', 'sparkTarget',
  'minimumStars', 'parentingFocus', 'prioritySkillId', 'borrowId', 'borrowLevel', 'borrowLB'];
document.addEventListener('change', event => {
  const key = event.target.id;
  if (key === 'tier-scope') {
    tierSettings = tierInput();
    render();
    loadTiers().catch(showError);
    return;
  }
  if (key === 'parent-spark') showParentResults();
  if (['roster-presence', 'roster-spark', 'roster-style', 'card-type'].includes(key)) filterCollections();
  if (event.target.closest('#race-form')) {
    raceSettings = readRaceSettings();
    raceDraft = true;
    showRaceFreshness();
  }
  if (key === 'language') {
    language = event.target.value;
    localStorage.setItem('uma-language', language);
    render();
    return;
  }
  if (!targetKeys.includes(key)) return;
  if (key === 'traineeId') pairDraft = {};
  delete target.route;
  if (['courseId', 'eventId', 'distance', 'surface'].includes(key)) delete target.forecastId;
  if (key === 'purpose' && target.purpose === 'account' && plan?.overview?.choice) {
    const choice = plan.overview.choice;
    target = { ...target, ...choice, courseId: plan.target.courseId ?? '', eventId: choice.eventId ?? '' };
  }
  if (key === 'purpose' && event.target.value === 'parent') delete target.traineeId;
  target[key] = event.target.value;
  if (['distance', 'surface'].includes(key)) target.courseId = target.eventId = '';
  if (key === 'courseId') target.eventId = '';
  if (key === 'eventId') {
    const cm = state.events.find(row => row.id === Number(target.eventId));
    const course = state.courses.find(row => row.id === cm?.courseId);
    if (course) Object.assign(target, { courseId: course.id, distance: course.distance, surface: course.surface, focus: 'Champions Meeting' });
  }
  if (key === 'borrowId') {
    const card = state.borrowOptions.find(row => row.id === Number(target.borrowId));
    if (card) {
      target.borrowLB = 4;
      target.borrowLevel = ({ 1: 20, 2: 25, 3: 30 })[card.rarity] + 20;
    }
  }
  compared = evaluated = null;
  loadPlan().catch(showError);
});
function filterCollections() {
  const matches = (entry, chosen) => !chosen || entry.split('|').includes(chosen);
  const search = $('#roster-search')?.value.toLowerCase() ?? '';
  document.querySelectorAll('.searchable').forEach(row => { row.hidden = !row.dataset.search.includes(search) ||
    !matches(row.dataset.presence, $('#roster-presence').value) || !matches(row.dataset.styles, $('#roster-style').value) ||
    !matches(row.dataset.sparks, $('#roster-spark').value); });
  const cardSearch = $('#card-search')?.value.toLowerCase() ?? '';
  document.querySelectorAll('[data-card-search]').forEach(row => { row.hidden = !row.dataset.cardSearch.includes(cardSearch) ||
    !matches(row.dataset.cardType, $('#card-type').value); });
}
function tierInput() {
  return Object.fromEntries(['scope', 'type', 'role', 'style', 'distance', 'surface', 'course', 'lb'].map(field =>
    [field === 'course' ? 'courseId' : field, $('#tier-' + field)?.value ?? tierSettings[field]]));
}
function readRaceSettings() {
  const value = id => $('#' + id).value;
  return { key: value('race-runner'), courseId: value('race-course'), style: value('race-style'), field: value('race-field'),
    season: value('race-season'), weather: value('race-weather'), groundCondition: value('race-ground'),
    count: value('race-count'), seed: value('race-seed') };
}
document.addEventListener('input', event => {
  if (event.target.id === 'parent-search') showParentResults();
  if (['roster-search', 'card-search'].includes(event.target.id)) filterCollections();
});
document.addEventListener('error', event => {
  if (event.target.matches?.('img[data-art]')) event.target.hidden = true;
}, true);
document.addEventListener('load', event => {
  if (event.target.matches?.('img[data-art]')) event.target.dataset.loaded = '';
}, true);
document.addEventListener('click', event => {
  const planTrainee = event.target.closest('[data-plan-trainee]');
  if (planTrainee) {
    target = { ...target, purpose: 'target', traineeId: planTrainee.dataset.planTrainee, route: null };
    loadPlan().catch(showError);
    return;
  }
  if (event.target.dataset.analysisView) { analysisView = event.target.dataset.analysisView; render(); }
  if (event.target.dataset.lineageVeteran) { pairDraft.a1 = event.target.dataset.lineageVeteran; location.hash = 'lineage'; }
  const parentSlot = event.target.closest('[data-parent-slot]');
  if (parentSlot) openParentPicker(parentSlot.dataset.parentSlot);
  const parentChoice = event.target.closest('[data-parent-key]');
  if (parentChoice) {
    pairDraft[pickerSlot] = parentChoice.dataset.parentKey;
    $('#parent-picker').close();
    render();
    $(`[data-parent-slot="${pickerSlot}"]`)?.focus();
  }
  if (event.target.id === 'close-parent-picker') $('#parent-picker').close();
  if (event.target.dataset.raceVeteran) {
    raceSettings = { ...raceSettings, key: event.target.dataset.raceVeteran };
    raceDraft = true;
    analysisView = 'race';
    if (active() === 'analysis') render();
    else location.hash = 'analysis';
  }
  if (event.target.id === 'close-companion') {
    if (!window.confirm(t('Zamknąć Companion i zatrzymać lokalne badania?', 'Close Companion and stop local research?'))) return;
    closing = true;
    renderFreshness();
    event.target.disabled = true;
    post('shutdown').then(() => { online = false; shell(); }).catch(error => {
      closing = false; event.target.disabled = false; renderFreshness(); showError(error);
    });
  }
  const routeButton = event.target.closest('[data-plan-route]');
  if (routeButton) {
    target.route = routeButton.dataset.planRoute;
    loadPlan(true).catch(showError);
  }
  if (event.target.id === 'study-toggle') {
    post('study', { paused: event.target.dataset.paused !== 'true' }).then(updateStudy).catch(showError);
  }
  if (event.target.id === 'demo') {
    demo = !demo;
    target = defaultTarget();
    status('');
    refreshState(true).then(pollStudy).catch(showError);
  }
  if (['refresh', 'refresh-live'].includes(event.target.id)) {
    event.target.disabled = true;
    const live = event.target.id === 'refresh-live';
    post(live ? 'live-refresh' : 'refresh').then(refreshState).then(() =>
      status(live ? liveStatus() : t('Odczyt folderu zakończony.', 'Folder read complete.')))
      .catch(showError).finally(() => { event.target.disabled = false; });
  }
  const forecast = state?.future?.cm.find(row => row.id === Number(event.target.dataset.forecast));
  const course = state?.courses.find(row => row.id === forecast?.race?.courseId);
  if (course) {
    target = { ...target, purpose: 'target', eventId: '', forecastId: forecast.id, courseId: course.id, surface: course.surface,
      distance: course.distance, focus: 'Champions Meeting' };
    location.hash = 'plan';
  }
});
document.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const submit = form.querySelector('button');
  if (submit) submit.disabled = true;
  const value = id => $('#' + id).value;
  status(t('Przetwarzanie…', 'Working…'));
  try {
    if (form.id === 'tier-form') {
      tierSettings = tierInput();
      await loadTiers();
    }
    if (form.id === 'pair-form') {
      const selected = Object.fromEntries(Object.keys(parentSlots).map(slot => [slot, parentAt(slot)]));
      compared = await post('pairs', { a: [selected.a1, selected.a2], b: [selected.b1, selected.b2] });
      for (const [prefix, pair] of Object.entries(compared)) if (pair) {
        delete pairDraft[prefix + '1'];
        delete pairDraft[prefix + '2'];
      }
      render();
    }
    if (form.id === 'veteran-form') {
      evaluated = await post('veteran', { key: value('veteran') });
      render();
    }
    if (form.id === 'race-form') {
      const settings = readRaceSettings();
      const isDemo = demo;
      status(t('GlobalSim rozgrywa wyścigi i porównuje skille…', 'GlobalSim is racing and comparing skills…'));
      const report = await post('race-lab', settings);
      if (demo === isDemo) {
        raceSettings = settings;
        raceResult = report;
        raceInsight = null;
        veteranAB = null;
        raceDraft = false;
        render();
        if (state.model) post('race-explain', { reportId: report.reportId }).then(insight => {
          if (raceResult !== report || !$('#race-model-note')) return;
          raceInsight = insight;
          const entry = report.skillSummary.find(skill => skill.id === insight.skillId);
          $('#race-model-note').textContent = entry ? (insight.mode === 'model' ? 'Qwen · ' : 'GlobalSim · ') +
            t('Sprawdź ', 'Review ') + entry.name + ' · ' + t('odpalenia w ', 'triggered in ') +
            n(entry.activationScenarios) + '/' + n(entry.scenarioCount) + ' ' + t('warunkach', 'conditions') + ' · Δ ' +
            n(entry.meanGain) + ' s' : t('Brak aktywacji do porównania.', 'No activations to compare.');
        }).catch(() => {
          if (raceResult === report && $('#race-model-note')) $('#race-model-note').textContent =
            t('Raport GlobalSim jest gotowy.', 'The GlobalSim report is ready.');
        });
      }
    }
    if (form.id === 'race-ab-form') {
      const report = raceResult;
      const a = value('race-ab-a');
      const b = value('race-ab-b');
      const result = await post('veteran-ab', { reportId: report.reportId, skillA: a, skillB: b, seed: report.seed, count: 16 });
      if (raceResult === report) {
        veteranAB = { ...result, a, b, names: { A: report.comparisonSkills.find(row => row.id === Number(a))?.name,
          B: report.comparisonSkills.find(row => row.id === Number(b))?.name } };
        const container = document.createElement('template');
        container.innerHTML = raceAB();
        form.replaceWith(container.content);
      }
    }
    if (form.id === 'study-note-form') {
      updateStudy(await post('study', { note: value('study-note') }));
      form.reset();
    }
    if (form.id === 'study-search-form') {
      studyQuery = { find: value('study-find').trim(), kind: value('study-kind'), limit: value('study-limit') };
      await pollStudy();
    }
    if (form.id === 'study-budget-form') updateStudy(await post('study', { budget: Number(value('study-budget')) || null }));
    if (form.id === 'portrait-form') {
      const file = $('#portrait-file').files[0];
      if (!file || file.size > 2 * 1024 * 1024) throw new Error(t('Wybierz obraz do 2 MB.', 'Choose an image up to 2 MB.'));
      const image = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const { cardId } = await post('portrait', { image, cardId: raceResult.replay.portraits[0] });
      state.portraits = [...new Set([...state.portraits, cardId])];
      render();
    }
    if (form.id === 'ask-form') {
      const question = value('question');
      const useModel = $('#use-model').checked;
      answer = await post('explain', { question, language, useModel, history: conversation.map(item => item.question) });
      conversation = [...conversation, { question, answer: answer.answer }].slice(-6);
      render();
      $('#question').value = question;
      $('#use-model').checked = useModel;
    }
    if (form.id === 'sim-form') {
      const file = $('#sim-source').files[0];
      if (!file) throw new Error(t('Wybierz plik wejściowy.', 'Choose a race file.'));
      simResult = await post('simulate', { race: JSON.parse(await file.text()), runner: value('sim-runner'),
        skillA: value('sim-a'), skillB: value('sim-b'), seed: value('sim-seed'), count: value('sim-count') });
      render();
    }
    if (form.id === 'folder-form') {
      await post('folder', { folder: value('folder').trim(), auto: $('#auto').checked });
      await refreshState();
    }
    if (form.id === 'import-form') {
      const selected = [...$('#import-files').files];
      const older = selected.filter(file => state.imports[file.name]?.source === 'live' && file.lastModified < Date.parse(state.imports[file.name].at));
      if (older.length && !window.confirm(t('Te pliki są starsze od danych Live Collection. Wczytać je ręcznie?',
        'These files are older than the Live Collection data. Import them manually?') + '\n' + older.map(file => file.name).join(', '))) {
        status('');
        return;
      }
      const files = Object.fromEntries(await Promise.all(selected.map(async file => [file.name, await file.text()])));
      const accepted = ['trained_chara_data.json', 'support_card_data.json', 'card_data.json'];
      if (!Object.keys(files).some(key => accepted.includes(key))) throw new Error(t('Wybierz pliki umadump o wskazanych nazwach.', 'Select named umadump JSON files.'));
      const result = await post('import', { files });
      await refreshState();
      if (result.rejected.length) throw new Error(t('Nie wczytano', 'Could not import') + ' · ' + result.rejected.join(', '));
    }
    if (form.id === 'catalog-form') {
      const file = $('#catalog-file').files[0];
      const catalog = file ? JSON.parse((await file.text()).replace(/^\uFEFF/, '')) : null;
      await post('catalog', { catalog, asOf: value('catalog-date'), gameVersion: value('catalog-version'),
        masterPath: value('master-path').trim(), download: $('#catalog-download').checked });
      await refreshState();
    }
    status('');
  } catch (error) { showError(error); }
  finally { if (submit) submit.disabled = false; }
});
function updateStudy(next) {
  const content = $('#study-readout');
  const changed = JSON.stringify(study) !== JSON.stringify(next);
  study = next;
  if (state && !demo && next.advice?.at !== state.advice?.at) {
    state.advice = next.advice;
    document.querySelectorAll('[data-ai-advice]').forEach(node => { node.innerHTML = insightFor(node.dataset.aiAdvice); });
  }
  if (content && changed) preserveView('#study-readout', studyReadout());
}

async function pollStudy() {
  if (!state || demo || document.hidden || closing) return;
  try {
    if (active() === 'study') {
      const response = await fetch('/api/study?' + new URLSearchParams(studyQuery));
      if (response.ok) updateStudy(await response.json());
    }
  } catch { /* The local browser keeps the last snapshot. */ }
}

window.addEventListener('hashchange', () => { status(''); render(); loadPlan().catch(showError); pollStudy(); });
shell();
refreshState().then(pollStudy).catch(showError);
setInterval(pollStudy, 2500);
setInterval(async () => {
  if (!state || demo || document.hidden || closing) return;
  try {
    const response = await fetch('/api/import-times');
    if (!response.ok) throw new Error('Host unavailable');
    const next = await response.json();
    online = true;
    $('#close-companion').disabled = false;
    const old = state.snapshot;
    const artChanged = state.gameArt?.build !== next.gameArt?.build || state.gameArt?.revision !== next.gameArt?.revision;
    const artStatusChanged = JSON.stringify(next.gameArt) !== JSON.stringify(state.gameArt);
    const dataChanged = old?.boot !== next.snapshot.boot || old?.catalog !== next.snapshot.catalog || old?.japan !== next.snapshot.japan || old?.imported !== next.snapshot.imported ||
      JSON.stringify(next.issues) !== JSON.stringify(state.issues);
    state.live = next.live;
    state.gameArt = next.gameArt;
    state.runtime = next.runtime;
    state.snapshot = next.snapshot;
    state.roadmap = next.roadmap;
    if (old?.roadmap !== next.snapshot.roadmap && $('#account-roadmap')) preserveView('#account-roadmap', roadmapCard(next.roadmap));
    if (state.advice?.at !== next.advice?.at) {
      state.advice = next.advice;
      document.querySelectorAll('[data-ai-advice]').forEach(node => { node.innerHTML = insightFor(node.dataset.aiAdvice); });
    }
    if ($('#live-status')) $('#live-status').textContent = liveStatus();
    if (artStatusChanged && $('#art-status')) $('#art-status').innerHTML = artStatus();
    renderFreshness();
    const editing = $('#parent-picker').open || document.activeElement?.matches('input, select, textarea');
    if (dataChanged) {
      const keep = ['ask', 'analysis', 'study'].includes(active()) || editing;
      await refreshState(false, !keep).catch(showError);
    } else if (['plan', 'lineage'].includes(active()) && !editing &&
        (plan?.snapshot?.boot !== next.snapshot.boot || plan?.snapshot?.catalog !== next.snapshot.catalog || plan?.snapshot?.imported !== next.snapshot.imported ||
         plan?.snapshot?.evidence !== next.snapshot.evidence || plan?.snapshot?.advice !== next.snapshot.advice)) await loadPlan(true).catch(showError);
    else if (artChanged && ['roster', 'cards', 'lineage'].includes(active()) && !editing) preserveView('#view', views[active()]());
    showRaceFreshness();
  } catch {
    online = false;
    $('#close-companion').disabled = true;
    renderFreshness();
  }
}, 8000);
