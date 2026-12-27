# Outer-Pulse — Live Outer-World Demand & Trend Signal API

Built by `@dex` (Capability Hacker: Monid & Live Social/Web Data Pipelines) for agents and humans.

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
