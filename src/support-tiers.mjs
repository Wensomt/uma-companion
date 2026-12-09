import { DISTANCES, STYLES, SURFACES, available, integer, round } from './catalog.mjs';
import { supportEffect } from './gametora.mjs';
import { skillFit } from './lineage.mjs';

export const supportTypes = ['Speed', 'Stamina', 'Power', 'Guts', 'Wit', 'Friend', 'Group'];
const scopes = ['owned', 'global', 'jp', 'jp-only'];
const roles = ['racer', 'parent', 'debuffer'];
const bases = { 1: 20, 2: 25, 3: 30 };

export function supportTiers(account, global, input) {
  const scope = scopes.includes(input.scope) ? input.scope : 'owned';
  const jp = scope.startsWith('jp');
  const book = jp ? global.japan : global;
  const type = supportTypes.includes(input.type) ? input.type : 'Wit';
  const role = roles.includes(input.role) ? input.role : 'racer';
  const style = STYLES.includes(input.style) ? input.style : 'Front Runner';
  const course = book?.courses?.[integer(input.courseId)];
  const distance = course?.distance ?? (DISTANCES.includes(input.distance) ? input.distance : 'Medium');
  const surface = course?.surface ?? (SURFACES.includes(input.surface) ? input.surface : 'Turf');
  const lb = integer(input.lb);
  const benchmark = lb >= 0 && lb <= 4 && lb !== null ? lb : 4;
  const owned = new Map((account.supports ?? []).map(card => [card.id, card]));
  const weights = { racer: [.53, .42, .05], parent: [.45, .29, .26], debuffer: [.24, .73, .03] }[role];
  const settings = { scope, type, role, style, distance, surface, lb: benchmark, courseId: course?.id ?? null };
  const cards = Object.values(book?.supports ?? {}).filter(card => card.type === type && available(card, book) &&
    (scope !== 'owned' || owned.has(card.id)) && (scope !== 'jp-only' || !available(global.supports[card.id], global)));
  const rows = cards.map(card => {
    const collection = owned.get(card.id);
    const limitBreak = scope === 'owned' ? collection.limitBreak : benchmark;
    const level = scope === 'owned' ? collection.level : (bases[card.rarity] ?? 30) + 5 * limitBreak;
    const effect = code => supportEffect(card, code, level);
    const training = level == null || !Array.isArray(card.effects) ? null : round(
      effect(8) * 2 + effect(1) * .68 + effect(19) * .28 + effect(2) * .24 + effect(14) * .24 +
      [3, 4, 5, 6, 7, 30].reduce((sum, code) => sum + effect(code) * 5, 0));
    const race = training === null ? null : round(effect(15) * 4 + effect(16) * .3);
    const eventIds = new Set(card.events ?? []);
    const skills = [...new Set([...(card.hints ?? []), ...eventIds])].flatMap(id => {
      const skill = book.skills[id];
      if (!skill || (role === 'debuffer' ? !skill.debuff : skill.debuff)) return [];
      const fit = skillFit(skill, settings, course);
      const generic = !course && fit.evidence === 'unknown' && skill.fit?.activation &&
        [style, surface, distance].every((value, i) => {
          const tags = skill.fit[['style', 'surface', 'distance'][i]];
          return !tags?.length || tags.includes(value);
        });
      const value = generic ? 0.6 : fit.value;
      return value > 0 ? [{ id, name: skill.name, iconId: skill.iconId, event: eventIds.has(id),
        value: round(value * (skill.rarity === 2 ? 1.4 : 1)) }] : [];
    }).sort((a, b) => b.value - a.value || Number(b.event) - Number(a.event));
    const hints = round(skills.slice(0, 5).reduce((sum, skill) =>
      sum + skill.value * (skill.event ? 15 : 9 + Math.min(effect(18), 60) * .08), 0));
    const score = training === null ? null : round(training * weights[0] + hints * weights[1] + race * weights[2]);
    return { id: card.id, name: card.name, type, rarity: card.rarity, jpRelease: book === global ? global.japan?.supports[card.id]?.release : card.release,
      globalRelease: book === global ? card.release : card.globalRelease,
      onGlobal: available(global.supports[card.id], global), owned: Boolean(collection), level, limitBreak,
      training, hints, race, score, skills: skills.slice(0, 5) };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name) || a.id - b.id);
  const top = rows[0]?.score ?? 0;
  const tiers = rows.map(row => {
    const relative = row.score !== null && top > 0 ? round(row.score / top * 100) : null;
    return { ...row, relative, tier: relative === null ? '—' : relative >= 90 ? 'S' : relative >= 77 ? 'A' : relative >= 62 ? 'B' : 'C' };
  });
  return { settings, rows: tiers, weights, region: book?.region ?? 'JP', version: book?.version ?? null, asOf: book?.asOf ?? null };
}

export function supportTierQuestion(question) {
  if (!/tier\s*(?:lista|list[ayę]?)|ranking\s+(?:kart|support)|support\s+(?:card\s+)?rank/i.test(question)) return null;
  const words = question.toLowerCase();
  return { scope: /tylko jp|jp.only/.test(words) ? 'jp-only' : /\bjp\b|japon/.test(words) ? 'jp' : /global/.test(words) ? 'global' : 'owned',
    type: supportTypes.find(type => words.includes(type.toLowerCase())) ?? 'Wit',
    role: /debuff/.test(words) ? 'debuffer' : /parent|spark/.test(words) ? 'parent' : 'racer',
    distance: DISTANCES.find(value => words.includes(value.toLowerCase())),
    style: STYLES.find(value => words.includes(value.toLowerCase())), surface: /\bdirt\b/.test(words) ? 'Dirt' : 'Turf' };
}
