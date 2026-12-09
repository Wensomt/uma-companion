import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { catalogFor } from '../src/catalog.mjs';
import { simulateVeteran } from '../src/race-lab.mjs';

test('Race Lab uses the veteran build and separates a track trigger from course-independent strength', async t => {
  const source = await mkdtemp(join(tmpdir(), 'uma-race-lab-'));
  t.after(() => rm(source, { recursive: true, force: true }));
  const directory = join(source, 'data', 'course_geometry');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, '1.json'), JSON.stringify({ animation: { x: [1, 2, 3], z: [1, 3, 5] } }));
  const engine = { file: 'mock', source, version: 'v77', settings: {},
    courseData: { 1: { distance: 1600, turn: 1 }, 2: { distance: 1600, turn: 2 } },
    geometry: new Set([1, 2]), skillData: { 123: {}, 456: {} } };
  const catalog = catalogFor({ schema: 1, region: 'Global', version: 'fixture', asOf: '2026-12-05',
    courses: [
      { id: 1, trackId: 10, name: 'Right', distance: 'Mile', surface: 'Turf', meters: 1600 },
      { id: 2, trackId: 20, name: 'Left', distance: 'Mile', surface: 'Turf', meters: 1600 },
    ],
    skills: [{ id: 123 }, { id: 456 }, { id: 789 }],
  });
  const run = { key: 'main', charaId: 1, name: 'Fixture A', variant: 'Spring',
    stats: { Speed: 1250, Stamina: 780, Power: 1030, Guts: 850, Wit: 920 },
    aptitudes: { Mile: 'S', Turf: 'A', 'Front Runner': 'A' },
    skills: [{ id: 123, name: 'Left-Handed', level: 1 }, { id: 456, name: 'Any course', level: 2 }, { id: 789, name: 'Unsupported' }],
  };
  const rival = { ...run, key: 'rival', charaId: 2, name: 'Fixture B', skills: [] };
  const duplicate = { ...rival, key: 'other-rival', variant: 'Alt' };
  const account = { runs: [run, rival, duplicate] };
  const report = await simulateVeteran(engine, { key: run.key, courseId: 1, count: 8, field: 'Roster' }, account,
    catalog, async (file, jobs, project) => {
      assert.equal(file, 'mock');
      assert.equal(jobs.length, 10);
      assert.equal(jobs[0].horses.length, 9);
      assert.equal(jobs[0].horses[0].distanceAptitude, 'S');
      assert.equal(jobs[0].horses[0].wisdom, 920);
      assert.equal(jobs[0].horses[1].charaId, 2);
      assert.ok(jobs[0].horses.every(horse => Number.isInteger(horse.speed)));
      assert.deepEqual(jobs[4].seeds, jobs[3].seeds);
      assert.equal(jobs[9].seed, jobs[0].seeds[0]);
      assert.equal(jobs[9].omitFrames, false);
      return jobs.slice(0, -1).flatMap(job => {
        const skills = job.horses[0].skills.map(skill => Number(skill.skillId));
        const left = job.courseId === 2 && skills.includes(123);
        const all = skills.includes(456);
        return job.seeds.map(() => ({
          results: [{ finishOrder: left ? 0 : 1, finishTimeRaw: 76 - (left ? 0.1 : 0) - (all ? 0.05 : 0) }],
          skillEvents: [...(left ? [{ skillId: 123, horseIndex: 0, t: 0 }] : []),
            ...(all ? [{ skillId: 456, horseIndex: 0, t: 20 }] : [])],
        }));
      }).concat({
        results: Array.from({ length: 9 }, (_, i) => ({ finishOrder: i, finishTimeRaw: 76 })),
        frames: [{ t: 0, horses: Array.from({ length: 9 }, () => ({ pos: 0, speed: 0, lane: 0, hp: 100 })) }],
      }).map(project);
    });
  assert.equal(report.synthetic, 7);
  assert.equal(report.omitted[0].id, 789);
  assert.deepEqual(report.summary.map(row => row.skills[0].activated), [0, 8, 0]);
  assert.deepEqual(report.summary.map(row => row.skills[0].gains), [0, 0.1, 0]);
  assert.deepEqual(report.summary.map(row => row.skills[0].rankGain), [0, 1, 0]);
  assert.deepEqual(report.summary[0].skills[0].triggered, { count: 0, gains: null, rankGain: null });
  assert.deepEqual(report.summary[0].skills[0].missed, { count: 8, gains: 0, rankGain: 0 });
  assert.deepEqual(report.summary[1].skills[0].triggered, { count: 8, gains: 0.1, rankGain: 1 });
  assert.equal(report.skillSummary[0].id, '456');
  assert.equal(report.replay.names.length, 9);
});
