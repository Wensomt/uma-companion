import { parentPort, workerData } from 'node:worker_threads';
import { recommend } from './planner.mjs';
import { summarizeRoadmap } from './account-roadmap.mjs';

const { goal, account, catalog } = workerData;
parentPort.postMessage(summarizeRoadmap(goal, recommend(account, goal.input, catalog), account, catalog));
