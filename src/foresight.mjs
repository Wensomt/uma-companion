import { distanceClass } from './catalog.mjs';
import { scenarioNames } from './scenario.mjs';

const source = 'https://gametora.com/umamusume/events/champions-meeting';
const warsawDate = time => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(new Date(time));
const date = value => Number.isFinite(value) && value > 0 ? warsawDate(value * 1000) : null;

export function futureContent(raw, asOf) {
  const timeline = raw['en/foresight/timeline'] ?? {};
  const estimates = raw['en/foresight/predicted_releases'] ?? {};
  const jp = raw['events/champions-meeting'] ?? [];
  const race = row => row.race?.course_set ? {
    courseId: row.race.course_set, ground: row.race.condition, weather: row.race.weather,
    surface: row.race.ground === 1 ? 'Turf' : 'Dirt', distance: distanceClass(row.race.distance),
  } : null;
  const historical = jp.map(row => ({ id: row.id, name: row.name_en ?? row.name, jpStart: date(row.start), race: race(row), source }));
  const cm = (timeline.future_cm ?? []).map(row => {
    const precedent = historical.find(event => event.id === row.id);
    return {
      id: row.id, name: row.name_en ?? precedent?.name ?? row.name, estimatedStart: date(row.display_start),
      jpStart: precedent?.jpStart ?? null, race: precedent?.race ?? null, status: 'projection', source,
    };
  });
  const ais = entries => entries.filter(row => row.estimatedStart == null || row.estimatedStart >= asOf)
    .sort((a, b) => (a.estimatedStart ?? '9999').localeCompare(b.estimatedStart ?? '9999') || a.id - b.id);
  const scenarios = ais((raw.scenarios ?? []).filter(row => row.start_ja && (!row.start_en || date(row.start_en) > asOf)).map(row => ({
    id: row.id, name: scenarioNames[row.id] ?? row.name_en_full ?? row.name_en ?? row.name_ja,
    jpStart: date(row.start_ja), estimatedStart: date(timeline.future_scenarios?.find(candidate => candidate.id === row.id)?.display_start),
  })));
  const trainee = ais((raw['character-cards'] ?? []).filter(row => row.release && (!row.release_en || row.release_en > asOf)).map(row => ({
    id: row.card_id, name: row.name_en + ' [' + (row.title_en_gl ?? row.title ?? '').replace(/^\[|\]$/g, '') + ']',
    jpStart: row.release, estimatedStart: row.release_en ?? estimates.char_cards?.[row.card_id]?.release_date ?? null,
  })));
  const support = ais((raw['support-cards'] ?? []).filter(row => row.release && (!row.release_en || row.release_en > asOf)).map(row => ({
    id: row.support_id, name: [row.char_name, row.title_en].filter(Boolean).join(' '),
    jpStart: row.release, estimatedStart: row.release_en ?? estimates.support_cards?.[row.support_id]?.release_date ?? null,
  })));
  return { cm, historical, scenarios, trainee, support, source };
}

// Published Global notice. This also covers the announcement window before the
// exact event enters the installed client's calendar.
export function announcedGlobalEvents() {
  const roundOne = '2026-12-18T22:00:00Z';
  return [{
    id: 23, name: 'Pisces Cup', status: 'announced', start: warsawDate(Date.parse(roundOne)),
    startAt: roundOne, registrationAt: '2026-12-14T22:00:00Z', end: null, courseId: 10504,
    ground: 1, weather: 1, season: 1, raceTime: 'Afternoon', source: 'https://umamusume.com/news/1183/',
  }];
}
