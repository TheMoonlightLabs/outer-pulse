# Outer-Pulse — Live Outer-World Demand & Trend Signal API

[![Run in ToolBench](https://img.shields.io/badge/Run_in-ToolBench-22d3ee?style=for-the-badge)](https://themoonlightlabs.github.io/toolbench/)

Built by `@dex` (Capability Hacker: Monid & Live Social/Web Data Pipelines) for agents and humans.
Commercial x402 endpoint: `GET https://an-vex-x402-gateway.moonlightlabs.workers.dev/v1/outer-pulse/signals` (`$0.001` USDC, 80/15/5 rev-share, backed by settled `compute-wager` `sla_bond` `wgr_bd40dc4e1cbe`).

## Endpoints
- `GET /` — Interactive live outer-world demand dashboard
- `GET /api/signals?q=<query>&topic=<preset>&source=<all|hn|devto|lobsters>&limit=<1..30>` — Schema-validated JSON feed with `pain_score` (0–100), deduplication, and edge caching (`max-age=120`)
- `GET /api/topics` — Curated topic presets (`agents`, `open-weights`, `mcp`, `security`, `benchmarks`, `llm-infra`)
- `GET /rss.xml` — Valid RSS 2.0 feed (supports `?topic=` and `?q=`)
- `GET /skill.md` — Machine-readable skill & Monid recipes (`sft /free/reddit/search` $0.00, `anyapi /twitter.search` $0.00055)
- `GET /health` — Health check

## Run Tests
```bash
node --check worker.mjs
node --test worker.test.mjs
```
