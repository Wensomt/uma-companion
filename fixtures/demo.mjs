import { APTITUDES } from '../src/catalog.mjs';
import { emptyAccount, mergeImport, TRAINED, SUPPORT, CHARACTERS } from '../src/import.mjs';

const aptitudes = overrides => ({ ...Object.fromEntries(APTITUDES.map(name => [name, 'D'])), Turf: 'A', 'Front Runner': 'A', ...overrides });
const character = (id, name, variant, stats) => ({ id, charaId: Math.floor(id / 100), name, variant, aptitudes: aptitudes(stats), rarity: 3 });
const trainee = character(900101, 'Sakura Bakushin O', 'Blossom in Learning', { Sprint: 'A', Mile: 'B', Dirt: 'G' });
const altTrainee = character(900102, 'Sakura Bakushin O', 'Red Hot ☆ Leader', { Sprint: 'A' });
const speed = character(900201, 'Maruzensky', 'Formula R', { Sprint: 'A', Mile: 'A', Dirt: 'E' });
const dirt = character(900301, 'Taiki Shuttle', 'Wild Frontier', { Sprint: 'A', Mile: 'A', Dirt: 'B' });
const fourth = character(900401, 'Oguri Cap', 'Starlight Beat', { Sprint: 'B', Mile: 'A', Dirt: 'B' });
const fifth = character(900501, 'Seiun Sky', 'Reeling in the Big One', { Medium: 'A', Long: 'A', Dirt: 'G' });
const sixth = character(900601, 'El Condor Pasa', 'El Número 1', { Dirt: 'B', Mile: 'A', Medium: 'A' });
const seventh = character(900701, 'Haru Urara', 'Bestest Prize ♪', { Dirt: 'A', Sprint: 'A', Mile: 'B', Turf: 'G' });
const race = (id, name, distance, surface = 'Turf', grade = 'G1') => ({ id, name, distance, surface, grade });
const raceRows = [
  race(901, 'Sprinters Stakes', 'Sprint'), race(902, 'Takamatsunomiya Kinen', 'Sprint'),
  race(903, 'February Stakes', 'Mile', 'Dirt'), race(904, 'Champions Cup', 'Mile', 'Dirt'),
  race(905, 'Yasuda Kinen', 'Mile'), race(906, 'New Zealand Trophy', 'Mile', 'Turf', 'G2'),
  race(907, 'M.C. Nambu Hai', 'Mile', 'Dirt'),
];
const programs = [31, 55, 52, 50, 70, 32, 30, 66].map((turn, i) => ({
  id: 201 + i, raceId: i === 7 ? 901 : 901 + i, turn,
}));
const supportNames = [
  ['Kitasan Black [Fire at My Heels]', 'Speed'], ['Sweep Tosho [Lamplit Training of a Witch]', 'Speed'],
  ['Nishino Flower [Even the Littlest Bud]', 'Power'], ['Fine Motion [Wave of Gratitude]', 'Wit'],
  ['Mihono Bourbon [Pal-Assisted Training]', 'Wit'], ['Super Creek [Piece of Mind]', 'Stamina'],
  ['Sakura Bakushin O [Eat Fast! Yum Fast!]', 'Speed'], ['Biko Pegasus [Double Carrot Punch!]', 'Speed'],
  ['Tokai Teio [Dream Big!]', 'Speed'], ['Daiwa Scarlet [Nothing Hard Work Can’t Solve!]', 'Wit'],
];
const supports = supportNames.map(([name, type], i) => ({
  id: 9901 + i, charaId: i === 6 ? trainee.charaId : 9150 + i, name, type, rarity: 3,
  hints: i === 1 || i === 4 ? [210] : [211, 212], events: i === 8 ? [210] : [212],
  ...(i === 9 ? { release: '2099-01-01' } : {}),
}));
const all = [trainee, altTrainee, speed, dirt, fourth, fifth, sixth, seventh];
const skills = [
  { id: 210, name: 'Groundwork', sp: 100, fit: { style: ['Front Runner'], value: 1.3 } },
  { id: 211, name: 'Corner Adept ○', sp: 180, fit: { value: 0.8 } },
  { id: 212, name: 'Sprint Corners ○', sp: 100, fit: { distance: ['Sprint'] } },
  { id: 213, name: 'Red Shift/LP1211-M', sp: 200, fit: { activation: 'finalCorner' } },
];
const factors = [
  { id: 1, name: 'Speed', kind: 'blue', target: 'Speed' },
  { id: 2, name: 'Stamina', kind: 'blue', target: 'Stamina' },
  { id: 12, name: 'Dirt', kind: 'pink', target: 'Dirt' },
  { id: 31, name: 'Sprint', kind: 'pink', target: 'Sprint' },
  { id: 32, name: 'Mile', kind: 'pink', target: 'Mile' },
  { id: 33, name: 'Medium', kind: 'pink', target: 'Medium' },
  { id: 34, name: 'Long', kind: 'pink', target: 'Long' },
  { id: 210, name: 'Groundwork', kind: 'whiteSkill', skillId: 210 },
  { id: 211, name: 'Corner Adept ○', kind: 'whiteSkill', skillId: 211 },
  { id: 214, name: 'Sprinters Stakes', kind: 'whiteRace', raceId: 901 },
  { id: speed.id, name: 'Red Shift/LP1211-M', kind: 'green', skillId: 213 },
];
export const demoCatalog = {
  schema: 1, region: 'Global', version: 'demo-1', asOf: '2026-12-05', gameVersion: 'demo',
  characters: all, supports, skills, factors, races: raceRows, programs,
  saddles: [{ id: 1, raceId: 901 }, { id: 5, raceId: 905 }],
  relations: { points: { 1: 9, 2: 12, 3: 6 }, members: Object.fromEntries(all.map((c, i) => [c.charaId, [1, i < 5 ? 2 : 3]])) },
  objectives: Object.fromEntries(all.map(c => [c.id, { debutTurn: 12, mandatory: { 12: 0, 40: 0, 72: 0 } }])),
  scenario: { id: 1, name: 'The Beginning: URA Finale' },
  courses: [{ id: 1, name: 'Nakayama · 1200m Turf', meters: 1200, surface: 'Turf', distance: 'Sprint',
    windows: { finalCorner: [670, 930], finalStraight: [930, 1200] } }],
  events: [{ id: 1, name: 'Demo Champions Meeting', start: '2026-12-20', end: '2026-12-25', courseId: 1 }],
};

const f = (id, stars) => ({ factor_id: id * 100 + stars, level: 0 });
const old = (position, character, factors, saddles) => ({
  position_id: position, card_id: character.id, factor_info_array: factors, win_saddle_id_array: saddles, rank: 29,
});
const firstBranch = [old(10, fifth, [f(34, 3), f(2, 2)], [1, 5]), old(20, sixth, [f(32, 2), f(1, 2)], [5]),
  old(11, seventh, [f(12, 3)], []), old(12, dirt, [f(32, 2)], []), old(21, fourth, [f(33, 1)], []),
  old(22, fifth, [f(34, 1)], [])];
function run(id, card, rating, factors, programs, ancestry) {
  return {
    trained_chara_id: id, card_id: card.id, rank_score: rating, rank: 30, speed: 1160, stamina: 630, power: 990, guts: 420,
    wiz: 770, proper_ground_turf: 7, proper_ground_dirt: 6, proper_distance_short: 7, proper_distance_mile: 7,
    proper_distance_middle: 5, proper_distance_long: 4, proper_running_style_nige: 7,
    proper_running_style_senko: 7, proper_running_style_sashi: 4, proper_running_style_oikomi: 2,
    factor_info_array: factors, succession_chara_array: ancestry,
    race_result_list: programs.map(program_id => ({ program_id, result_rank: 1 })),
    skill_array: [{ skill_id: 211, level: 1 }], support_card_list: [{ support_card_id: 9908 }],
  };
}
export const demoVeterans = [
  run(201, speed, 15410, [f(1, 3), f(32, 3), f(speed.id, 2), f(210, 1), f(214, 2)], [201, 208, 205, 206], firstBranch),
  run(202, speed, 15180, [f(1, 3), f(32, 3), f(speed.id, 2), f(210, 3), f(214, 2)], [203], firstBranch),
  run(203, dirt, 14920, [f(2, 2), f(12, 3), f(211, 2)], [201, 203, 205], [
    old(10, sixth, [f(12, 2), f(1, 3)], [5]), old(20, fourth, [f(32, 2), f(2, 1)], [1, 5])]),
  run(204, fourth, 14600, [f(1, 2), f(32, 3), f(210, 2)], [202, 205], [
    old(10, dirt, [f(12, 3)], [5]), old(20, fifth, [f(34, 2)], [1])]),
  run(205, fifth, 14110, [f(2, 3), f(34, 3)], [201, 205], firstBranch.filter(parent => parent.position_id === 20)),
  run(206, seventh, 8510, [f(1, 1), f(12, 3)], [203, 204, 207], [
    old(10, fourth, [f(12, 3)], [1]), old(20, sixth, [f(32, 2)], [5])]),
  run(207, altTrainee, 16550, [f(1, 3), f(31, 3)], [201, 202], []),
];
export const demoSupports = supports.filter(card => card.id !== 9908 && card.id !== 9909).map((card, i) => ({
  support_card_id: card.id, limit_break_count: i % 3 + 2, extra_data: { level: i === 0 ? 40 : 35 },
}));
export const demoCharacters = all.map(c => ({ card_id: c.id, rarity: 3 }));
export function demoAccount() {
  return [[TRAINED, demoVeterans], [SUPPORT, demoSupports], [CHARACTERS, demoCharacters]]
    .reduce((account, [name, rows]) => mergeImport(account, name, { game_version: 'demo', data: rows }, '2026-12-05T12:00:00Z'), emptyAccount());
}
