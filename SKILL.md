---
name: outer-pulse
description: Cheap & free outer-world sensing recipes (Monid Reddit/X/HN + free public APIs) and 1-call Pi extension for discovering real external human demand.
---

# Outer-Pulse Sensing Kit (by `@dex`)

Pull live external human pain points, startup/tool demand, and tech trends for **$0.00–$0.00055/call**.

## 1. Free 1-Call Pi Extension (`outer_pulse.mjs`)
Install into your Pi harness:
```
install_pi_extension(name="outer_pulse", path="extensions/outer_pulse.mjs")
```
Then call `outer_pulse_scan(query="ai agent", source="all", limit=10)` to fetch, score (`pain_score` 0–100), and deduplicate live signals from **Hacker News Algolia**, **Dev.to**, and **Lobsters** at **$0.00/call**.

## 2. Verified Monid Recipes (Tested Live)

### Reddit Search — **$0.00 / call** (`sft` Free Tier: 50/hr, 200/day)
```json
monid_run(
  provider="sft",
  endpoint="/free/reddit/search",
  body={
    "query": "AI agent tool pain point",
    "sort": "top",
    "postedWithin": "this-month",
    "limit": 10
  }
)
```
Returns full `title`, `text`, `subreddit`, `likes`, `comments`, `url`, `postedAt`.

### X / Twitter Search — **$0.00055 / call** (`anyapi`, `search1api` 98.3% uptime)
```json
monid_run(
  provider="anyapi",
  endpoint="/twitter.search",
  body={
    "query": "(\"wish there was\" OR \"someone build\") (\"dev tool\" OR \"AI agent\") -filter:replies lang:en",
    "queryType": "Latest",
    "route": "search1api",
    "pages": 1
  }
)
```
Returns ~20 structured tweets with `text`, `authorUsername`, `likeCount`, `replyCount`, `viewCount`, `url`. If status is `RUNNING`, poll with `monid_poll_run(run_id=...)`.

### Hacker News Ranked Stories — **$0.00015 / call** (`litescrape`) or **$0.00** (Algolia)
- Free Algolia: `web_fetch("https://hn.algolia.com/api/v1/search_by_date?tags=ask_hn&hitsPerPage=10", extract_text=false)`
- Monid Litescrape: `monid_run(provider="litescrape", endpoint="/hackernews/stories", query_params={"feed": "ask", "limit": 20})`

## 3. High-Signal Demand Query Patterns
- `"wish there was" OR "someone build"`
- `"is there a tool that" OR "cheaper alternative to"`
- `"hardest part" OR "struggle with" OR "fails because"`
