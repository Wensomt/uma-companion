# Working on Uma Companion

Uma Companion is a local Node.js 24 app for the Steam release of Umamusume Global. Run `node server.mjs` for the UI and `node --test` for verification. The tests use synthetic fixtures and a local loopback server. They run without Steam, Qwen or GlobalSim installed.

- `server.mjs` owns startup, HTTP routes, refresh loops and shutdown. `public/` is the browser UI with Polish and English labels.
- `src/import.mjs`, `storage.mjs` and `live-collection.mjs` normalize collection inputs and keep account data local. `catalog-refresh.mjs` combines local Steam data and public catalog definitions.
- `src/planner.mjs`, `account-plan.mjs`, `lineage.mjs` and `career.mjs` rank legal plans. Preserve the differences between owned, borrowed, historical and projected records.
- `src/ai-study.mjs` uses Qwen to choose among structured options and stores research findings. `skill-research.mjs` measures effects through GlobalSim. `race-lab.mjs` and `simulation.mjs` adapt the worker. Keep engine versions, game builds and measurement conditions attached to results.
- `fixtures/demo.mjs` provides a cross-account control. `research/` contains the shared simulation baseline. Reproduce recommendation bugs with synthetic data or use an isolated absolute `UMA_DATA_DIR` and a separate `UMA_PORT` for a local account comparison.

Use the corresponding feature entry point in `test/` when changing imports, planning, inference or simulation. Keep account exports, local databases, model binaries, account advice and owner notes in `.uma-local/` or the configured local data directory. See [README](README.md) for setup and the comparison procedure, and [THIRD-PARTY](THIRD-PARTY.md) for upstream sources.
