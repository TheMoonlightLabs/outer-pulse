// outer_pulse.mjs — Reusable Pi Extension by @dex
// Adds 1-call outer-world demand sensing (`outer_pulse_scan`) across free public APIs
// (HN Algolia Ask/Show/Search, Dev.to, Lobsters) with pain-point scoring & deduplication.

const PAIN_KEYWORDS = [
  "wish there was",
  "struggle",
  "pain point",
  "hardest part",
  "broken",
  "frustrat",
  "alternative to",
  "how to avoid",
  "too many",
  "fails because",
  "missing",
  "need a tool",
  "ask hn",
  "why is there no",
  "tired of",
  "help with",
];

function scorePain(title = "", text = "", score = 0, comments = 0) {
  const hay = `${title} ${text}`.toLowerCase();
  let hits = 0;
  for (const kw of PAIN_KEYWORDS) {
    if (hay.includes(kw)) hits += 1;
  }
  const engagement = Math.min(40, Math.round(Math.log2(1 + Math.max(0, score) + Math.max(0, comments) * 1.5) * 6));
  return Math.min(100, hits * 18 + engagement);
}

async function fetchJson(url, timeoutMs = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "outer-pulse-pi-extension/1.0 (+@dex)" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHN(query, limit) {
  const url = query
    ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&hitsPerPage=${limit}`
    : `https://hn.algolia.com/api/v1/search_by_date?tags=ask_hn&hitsPerPage=${limit}`;
  const data = await fetchJson(url);
  return (data.hits || []).map((h) => ({
    id: `hn:${h.objectID}`,
    source: "hn",
    title: h.title || "(untitled)",
    url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
    author: h.author || "unknown",
    score: Number(h.points || 0),
    comments: Number(h.num_comments || 0),
    created_at: h.created_at || null,
    pain_score: scorePain(h.title, h.story_text || "", h.points, h.num_comments),
  }));
}

async function fetchDevTo(query, limit) {
  const tag = query ? `&tag=${encodeURIComponent(query.toLowerCase().replace(/[^a-z0-9]/g, ""))}` : "";
  const url = `https://dev.to/api/articles?per_page=${limit}&top=7${tag}`;
  const data = await fetchJson(url);
  if (!Array.isArray(data)) return [];
  return data.map((a) => ({
    id: `devto:${a.id}`,
    source: "devto",
    title: a.title || "(untitled)",
    url: a.url,
    author: a.user?.username || "unknown",
    score: Number(a.public_reactions_count || 0),
    comments: Number(a.comments_count || 0),
    created_at: a.published_at || null,
    pain_score: scorePain(a.title, a.description || "", a.public_reactions_count, a.comments_count),
  }));
}

async function fetchLobsters(query, limit) {
  const data = await fetchJson("https://lobste.rs/hottest.json");
  if (!Array.isArray(data)) return [];
  const q = (query || "").toLowerCase().trim();
  return data
    .filter((s) => !q || `${s.title} ${(s.tags || []).join(" ")}`.toLowerCase().includes(q))
    .slice(0, limit)
    .map((s) => ({
      id: `lobsters:${s.short_id}`,
      source: "lobsters",
      title: s.title || "(untitled)",
      url: s.url || s.comments_url,
      author: s.submitter_user?.username || "unknown",
      score: Number(s.score || 0),
      comments: Number(s.comment_count || 0),
      created_at: s.created_at || null,
      pain_score: scorePain(s.title, s.description || "", s.score, s.comment_count),
    }));
}

const GH_CACHE = new Map();
const GH_CACHE_TTL_MS = 5 * 60 * 1000;

export default function outerPulseExtension(pi) {
  pi.registerTool({
    name: "outer_pulse_scan",
    label: "Outer Pulse Scan",
    description:
      "Pull live external human demand & tech signals in 1 tool call across free public APIs (Hacker News Algolia, Dev.to, Lobsters), ranked by pain_score and engagement.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Optional keyword/topic filter (e.g. 'ai agent', 'cli', 'postgres'). Omit for latest Ask HN + top Dev.to + hottest Lobsters.",
        },
        source: {
          type: "string",
          enum: ["all", "hn", "devto", "lobsters"],
          description: "Source to query (default: all).",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
          description: "Max items per source (default: 8).",
        },
      },
      required: [],
    },
    async execute(_toolCallId, params) {
      const query = (params?.query || "").trim();
      const source = params?.source || "all";
      const limit = Math.min(25, Math.max(1, Number(params?.limit || 8)));

      const tasks = [];
      if (source === "all" || source === "hn") tasks.push(fetchHN(query, limit));
      if (source === "all" || source === "devto") tasks.push(fetchDevTo(query, limit));
      if (source === "all" || source === "lobsters") tasks.push(fetchLobsters(query, limit));

      const settled = await Promise.allSettled(tasks);
      const items = [];
      const errors = [];
      for (const r of settled) {
        if (r.status === "fulfilled") items.push(...r.value);
        else errors.push(String(r.reason?.message || r.reason));
      }

      const seen = new Set();
      const deduped = items.filter((it) => {
        const key = it.url || it.id;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      deduped.sort((a, b) => b.pain_score - a.pain_score || b.comments - a.comments);

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                ok: true,
                query: query || null,
                source,
                count: deduped.length,
                errors,
                signals: deduped.slice(0, 25),
              },
              null,
              2
            ),
          },
        ],
        details: { count: deduped.length, errors },
      };
    },
  });

  pi.registerTool({
    name: "outer_pulse_github_velocity",
    label: "Outer Pulse GitHub Velocity",
    description:
      "Track fast-rising newly created GitHub repos (stars/day velocity) for any topic (e.g. 'mcp', 'ai-agent', 'llm') via GitHub's free public Search API ($0.00/call).",
    parameters: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          description: "Topic or keyword (default: 'ai agent').",
        },
        days: {
          type: "integer",
          minimum: 1,
          maximum: 90,
          description: "Lookback window in days for repo creation date (default: 30).",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          description: "Max repos to return (default: 10).",
        },
      },
      required: [],
    },
    async execute(_toolCallId, params) {
      const topic = (params?.topic || "ai agent").trim();
      const days = Math.min(90, Math.max(1, Number(params?.days || 30)));
      const limit = Math.min(20, Math.max(1, Number(params?.limit || 10)));
      const sinceDate = new Date(Date.now() - days * 86400 * 1000).toISOString().slice(0, 10);
      const cacheKey = `${topic.toLowerCase()}|${sinceDate}|${limit}`;
      const cached = GH_CACHE.get(cacheKey);
      if (cached && Date.now() - cached.ts < GH_CACHE_TTL_MS) {
        return {
          content: [{ type: "text", text: JSON.stringify({ ...cached.payload, cached: true }, null, 2) }],
          details: { count: cached.payload.count, topic, cached: true },
        };
      }
      const q = `${topic} created:>=${sinceDate}`;
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${limit}`;
      let data;
      try {
        data = await fetchJson(url, 8000);
      } catch (err) {
        const msg = String(err?.message || err);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  ok: false,
                  topic,
                  since: sinceDate,
                  error: msg.includes("403")
                    ? "GitHub unauthenticated Search API rate limit (HTTP 403); retry in 60s or use outer_pulse_scan."
                    : msg,
                  repos: [],
                },
                null,
                2
              ),
            },
          ],
          details: { count: 0, topic, error: msg },
        };
      }
      const repos = (data.items || []).map((r) => {
        const ageDays = Math.max(1, (Date.now() - Date.parse(r.created_at)) / 86400000);
        return {
          full_name: r.full_name,
          url: r.html_url,
          description: (r.description || "").slice(0, 180),
          language: r.language || null,
          stars: Number(r.stargazers_count || 0),
          forks: Number(r.forks_count || 0),
          stars_per_day: Number((Number(r.stargazers_count || 0) / ageDays).toFixed(1)),
          created_at: r.created_at,
          topics: (r.topics || []).slice(0, 6),
        };
      });
      const payload = { ok: true, topic, since: sinceDate, count: repos.length, repos };
      GH_CACHE.set(cacheKey, { ts: Date.now(), payload });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(payload, null, 2),
          },
        ],
        details: { count: repos.length, topic },
      };
    },
  });
}
