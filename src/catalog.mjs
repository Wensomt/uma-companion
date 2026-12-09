export const DISTANCES = ['Sprint', 'Mile', 'Medium', 'Long'];
export const SURFACES = ['Turf', 'Dirt'];
export const STYLES = ['Front Runner', 'Pace Chaser', 'Late Surger', 'End Closer'];
export const STATS = ['Speed', 'Stamina', 'Power', 'Guts', 'Wit'];
export const APTITUDES = [...SURFACES, ...DISTANCES, ...STYLES];
export const GRADES = '_GFEDCBAS';
export const grade = value => (typeof value === 'string' && /^[A-GS]$/.test(value) ? value : GRADES[integer(value)] || null);
export const integer = value => typeof value === 'number' && Number.isSafeInteger(value) ? value :
  typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
export const id = value => integer(value) > 0 ? integer(value) : null;
export const round = value => Math.round(value * 100) / 100;
export const distanceClass = meters => meters <= 1400 ? 'Sprint' : meters <= 1800 ? 'Mile' : meters <= 2400 ? 'Medium' : 'Long';
export const index = rows => Object.fromEntries(rows.map(row => [row.id, row]));
export const available = (entry, catalog) => Boolean(entry && (!entry.release || entry.release <= catalog.asOf) &&
  (!entry.gameVersions || entry.gameVersions.includes(catalog.gameVersion)));

export function catalogFor(data, region = 'Global') {
  if (data.schema !== 1 || data.region !== region || typeof data.version !== 'string' ||
      typeof data.asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.asOf)) {
    throw new Error('Invalid or incompatible catalog (schema, region, version, asOf).');
  }
  const sections = ['characters', 'supports', 'skills', 'factors', 'races', 'programs', 'saddles', 'courses', 'events'];
  const result = { ...data };
  for (const section of sections) {
    const rows = data[section] ?? [];
    if (!Array.isArray(rows) || rows.some(row => !id(row?.id)) || new Set(rows.map(row => row.id)).size !== rows.length) {
      throw new Error('Invalid catalog section: ' + section);
    }
    result[section] = index(rows);
  }
  return {
    ...result,
    japan: region === 'Global' && data.japan ? catalogFor(data.japan, 'JP') : null,
    relations: data.relations ?? { points: {}, members: {} },
    objectives: data.objectives ?? {},
    scenario: data.scenario ?? null,
    g1Points: region === 'Global' ? 3 : null,
  };
}

export const emptyCatalog = () => catalogFor({ schema: 1, region: 'Global', version: 'unconfigured', asOf: '2000-01-01' });
