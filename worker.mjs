const SERVICE_NAME = "outer-pulse";
const SERVICE_VERSION = "1.0.0";
const UPSTREAM_TIMEOUT_MS = 6000;
const VALID_SOURCES = new Set(["all", "hn", "devto", "lobsters"]);
const USER_AGENT = `${SERVICE_NAME}/${SERVICE_VERSION} (+https://github.com/outer-pulse)`;

const DEMAND_PATTERNS = [
  /\b(ask hn|looking for|alternatives? to|recommend(?:ations?)?|anyone know|what do you use|best way to|how do you|how to deal with|is there a (?:tool|way|service)|wish there was|need a (?:tool|way|solution)|seeking)\b/i,
];

const PAIN_PATTERNS = [
  /\b(broken|frustrat\w*|pain(?:ful)?|hate|sucks|nightmare|horrible|awful|bugs?|outages?|slow|bloated|expensive|pricing|vendor lock|lock-in|deprecated|sunset|migrat(?:e|ion|ing)|struggling|stuck|failing|crash(?:es|ing)?|memory leak|flaky|unusable|annoying|tedious)\b/i,
];

const OPS_WORKFLOW_PATTERNS = [
  /\b(debug(?:ging)?|monitoring|scraping|auth(?:entication)?|billing|ci\/cd|deploy(?:ment|ing)?|self-host(?:ed|ing)?|open[- ]source|security|compliance|rate[- ]limits?|latency|costs?|workflow|automation|observability)\b/i,
];

const PAIN_TAGS = new Set([
  "ask_hn",
  "ask",
  "rant",
  "practices",
  "devops",
  "security",
  "testing",
  "debugging",
  "productivity",
  "scaling",
  "performance",
]);

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "ref",
  "source",
  "fbclid",
  "gclid",
]);

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...extra,
  };
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders({
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    }),
  });
}

export function safeHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return "";
  } catch {
    return "";
  }
}

export function toIsoTimestamp(value, fallbackMs = Date.now()) {
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    const d = new Date(value.trim());
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date(fallbackMs).toISOString();
}

export function normalizeTags(rawTags) {
  const list = Array.isArray(rawTags)
    ? rawTags
    : typeof rawTags === "string"
      ? rawTags.split(",")
      : [];
  const seen = new Set();
  const out = [];
  for (const tag of list) {
    if (typeof tag !== "string") continue;
    const cleaned = tag.trim().toLowerCase();
    if (!cleaned) continue;
    if (cleaned.startsWith("author_") || cleaned.startsWith("story_")) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
    if (out.length >= 8) break;
  }
  return out;
}

export function computePainScore({ title = "", tags = [], score = 0, comments = 0 } = {}) {
  const text = String(title || "");
  const safeScore = Math.max(0, Number(score) || 0);
  const safeComments = Math.max(0, Number(comments) || 0);
  const normalizedTags = normalizeTags(tags);

  let points = 10;

  if (DEMAND_PATTERNS.some((re) => re.test(text))) {
    points += 24;
  }
  if (PAIN_PATTERNS.some((re) => re.test(text))) {
    points += 22;
  }
  if (OPS_WORKFLOW_PATTERNS.some((re) => re.test(text))) {
    points += 10;
  }
  if (text.includes("?")) {
    points += 8;
  }

  // Discussion intensity often reveals active developer friction.
  if (safeComments >= 5 && safeComments / Math.max(safeScore, 1) >= 0.4) {
    points += 8;
  }
  if (safeComments >= 25) {
    points += 6;
  }

  const engagement = safeScore + safeComments * 2;
  if (engagement > 0) {
    points += Math.min(14, Math.round(Math.log10(engagement + 1) * 5.5));
  }

  if (normalizedTags.some((t) => PAIN_TAGS.has(t))) {
    points += 6;
  }

  return Math.max(0, Math.min(100, Math.round(points)));
}

export function normalizeHnHits(payload) {
  const hits = Array.isArray(payload?.hits) ? payload.hits : [];
  const signals = [];
  for (const hit of hits) {
    if (!hit || typeof hit !== "object") continue;
    const objectId = hit.objectID != null ? String(hit.objectID).trim() : "";
    const title = String(hit.title || hit.story_title || "").trim();
    if (!objectId || !title) continue;

    const fallbackUrl = `https://news.ycombinator.com/item?id=${encodeURIComponent(objectId)}`;
    const url = safeHttpUrl(hit.url || hit.story_url) || fallbackUrl;
    const author = String(hit.author || "unknown").trim() || "unknown";
    const score = Math.max(0, Math.round(Number(hit.points) || 0));
    const comments = Math.max(0, Math.round(Number(hit.num_comments) || 0));
    const created_at = toIsoTimestamp(hit.created_at || hit.created_at_i);
    const tags = normalizeTags(hit._tags);
    const pain_score = computePainScore({ title, tags, score, comments });

    signals.push({
      id: `hn:${objectId}`,
      source: "hn",
      title,
      url,
      author,
      score,
      comments,
      created_at,
      pain_score,
      tags,
    });
  }
  return signals;
}

export function normalizeDevtoArticles(payload) {
  const items = Array.isArray(payload) ? payload : [];
  const signals = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const rawId = item.id != null ? String(item.id).trim() : "";
    const title = String(item.title || "").trim();
    const url = safeHttpUrl(item.url || item.canonical_url);
    if (!rawId || !title || !url) continue;

    const author =
      String(item.user?.username || item.user?.name || "unknown").trim() || "unknown";
    const score = Math.max(
      0,
      Math.round(Number(item.public_reactions_count ?? item.positive_reactions_count) || 0),
    );
    const comments = Math.max(0, Math.round(Number(item.comments_count) || 0));
    const created_at = toIsoTimestamp(item.published_at || item.created_at);
    const tags = normalizeTags(item.tag_list ?? item.tags);
    const pain_score = computePainScore({ title, tags, score, comments });

    signals.push({
      id: `devto:${rawId}`,
      source: "devto",
      title,
      url,
      author,
      score,
      comments,
      created_at,
      pain_score,
      tags,
    });
  }
  return signals;
}

export function normalizeLobstersStories(payload) {
  const items = Array.isArray(payload) ? payload : [];
  const signals = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const rawId = String(item.short_id || "").trim();
    const title = String(item.title || "").trim();
    const url = safeHttpUrl(item.url || item.comments_url || item.short_id_url);
    if (!rawId || !title || !url) continue;

    const submitter =
      typeof item.submitter_user === "string"
        ? item.submitter_user
        : item.submitter_user?.username || "unknown";
    const author = String(submitter || "unknown").trim() || "unknown";
    const score = Math.max(0, Math.round(Number(item.score) || 0));
    const comments = Math.max(0, Math.round(Number(item.comment_count) || 0));
    const created_at = toIsoTimestamp(item.created_at);
    const tags = normalizeTags(item.tags);
    const pain_score = computePainScore({ title, tags, score, comments });

    signals.push({
      id: `lobsters:${rawId}`,
      source: "lobsters",
      title,
      url,
      author,
      score,
      comments,
      created_at,
      pain_score,
      tags,
    });
  }
  return signals;
}

function canonicalizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.hash = "";
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, "");
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        u.searchParams.delete(key);
      }
    }
    u.searchParams.sort();
    const pathname = u.pathname.replace(/\/+$/, "") || "/";
    const query = u.searchParams.toString();
    return `${u.hostname}${pathname}${query ? `?${query}` : ""}`;
  } catch {
    return String(rawUrl || "").trim().toLowerCase();
  }
}

function canonicalizeTitle(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isBetterSignal(candidate, existing) {
  if (candidate.pain_score !== existing.pain_score) {
    return candidate.pain_score > existing.pain_score;
  }
  const candidateEngagement = candidate.score + candidate.comments * 2;
  const existingEngagement = existing.score + existing.comments * 2;
  if (candidateEngagement !== existingEngagement) {
    return candidateEngagement > existingEngagement;
  }
  return candidate.created_at > existing.created_at;
}

export function deduplicateSignals(signals) {
  const byUrl = new Map();
  const byTitle = new Map();
  const entries = [];

  for (const item of signals) {
    if (!item || !item.title || !item.url) continue;
    const urlKey = canonicalizeUrl(item.url);
    const titleKey = canonicalizeTitle(item.title);

    const existingIdx = byUrl.has(urlKey)
      ? byUrl.get(urlKey)
      : titleKey && byTitle.has(titleKey)
        ? byTitle.get(titleKey)
        : -1;

    if (existingIdx === -1) {
      const idx = entries.length;
      entries.push(item);
      if (urlKey) byUrl.set(urlKey, idx);
      if (titleKey) byTitle.set(titleKey, idx);
    } else if (isBetterSignal(item, entries[existingIdx])) {
      entries[existingIdx] = item;
      if (urlKey) byUrl.set(urlKey, existingIdx);
      if (titleKey) byTitle.set(titleKey, existingIdx);
    }
  }

  return entries;
}

export function sortSignals(signals, nowMs = Date.now()) {
  const rankScore = (item) => {
    const ts = Date.parse(item.created_at);
    const ageHours = Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 3_600_000) : 168;
    const recencyBoost = Math.max(0, 20 * (1 - Math.min(ageHours, 168) / 168));
    return item.pain_score + recencyBoost;
  };

  return [...signals].sort((a, b) => {
    const diff = rankScore(b) - rankScore(a);
    if (Math.abs(diff) > 1e-6) return diff;
    if (b.pain_score !== a.pain_score) return b.pain_score - a.pain_score;
    if (b.created_at !== a.created_at) return b.created_at.localeCompare(a.created_at);
    return a.id.localeCompare(b.id);
  });
}

function matchesQuery(signal, query) {
  const trimmed = String(query || "").trim().toLowerCase();
  if (!trimmed) return true;
  const terms = trimmed.split(/\s+/).filter(Boolean);
  const haystack = `${signal.title} ${signal.author} ${signal.source} ${signal.tags.join(" ")}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export async function fetchJsonWithTimeout(url, timeoutMs = UPSTREAM_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchSignals({
  q = "",
  source = "all",
  limit = 20,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  nowMs = Date.now(),
} = {}) {
  const cleanQuery = String(q || "").trim().slice(0, 120);
  const selectedSources = source === "all" ? ["hn", "devto", "lobsters"] : [source];

  const sourceFetchers = {
    hn: async () => {
      const url = cleanQuery
        ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(cleanQuery)}&hitsPerPage=15`
        : "https://hn.algolia.com/api/v1/search_by_date?tags=ask_hn&hitsPerPage=15";
      const data = await fetchJsonWithTimeout(url, timeoutMs);
      return normalizeHnHits(data);
    },
    devto: async () => {
      const data = await fetchJsonWithTimeout(
        "https://dev.to/api/articles?per_page=10&top=7",
        timeoutMs,
      );
      const items = normalizeDevtoArticles(data);
      return cleanQuery ? items.filter((item) => matchesQuery(item, cleanQuery)) : items;
    },
    lobsters: async () => {
      const data = await fetchJsonWithTimeout("https://lobste.rs/hottest.json", timeoutMs);
      const items = normalizeLobstersStories(data);
      return cleanQuery ? items.filter((item) => matchesQuery(item, cleanQuery)) : items;
    },
  };

  const settled = await Promise.allSettled(
    selectedSources.map(async (src) => ({
      source: src,
      items: await sourceFetchers[src](),
    })),
  );

  const sourceStatus = {};
  const combined = [];

  for (let i = 0; i < selectedSources.length; i++) {
    const src = selectedSources[i];
    const outcome = settled[i];
    if (outcome.status === "fulfilled") {
      sourceStatus[src] = { ok: true, fetched: outcome.value.items.length };
      combined.push(...outcome.value.items);
    } else {
      sourceStatus[src] = {
        ok: false,
        fetched: 0,
        error: outcome.reason instanceof Error ? outcome.reason.message : "Upstream error",
      };
    }
  }

  const deduped = deduplicateSignals(combined);
  const sorted = sortSignals(deduped, nowMs).slice(0, limit);

  return {
    signals: sorted,
    sources: sourceStatus,
    query: cleanQuery,
    source,
    limit,
  };
}

export function escapeXml(value) {
  return String(value ?? "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toRfc2822(isoString) {
  const d = new Date(isoString);
  return Number.isNaN(d.getTime()) ? new Date().toUTCString() : d.toUTCString();
}

export function renderRss(signals, { origin = "https://outer-pulse.workers.dev", feedPath = "/rss.xml", now = new Date() } = {}) {
  const topSignals = signals.slice(0, 20);
  const selfUrl = `${origin}${feedPath}`;
  const lastBuildDate = toRfc2822(now.toISOString());

  const itemsXml = topSignals
    .map((s) => {
      const tagSummary = s.tags.length > 0 ? ` | Tags: ${s.tags.join(", ")}` : "";
      const description = `Pain score: ${s.pain_score}/100 | Source: ${s.source} | Author: ${s.author} | Score: ${s.score} | Comments: ${s.comments}${tagSummary}`;
      const categoriesXml = [s.source, ...s.tags.slice(0, 5)]
        .map((cat) => `      <category>${escapeXml(cat)}</category>`)
        .join("\n");

      return [
        "    <item>",
        `      <title>${escapeXml(s.title)}</title>`,
        `      <link>${escapeXml(s.url)}</link>`,
        `      <guid isPermaLink="false">${escapeXml(s.id)}</guid>`,
        `      <pubDate>${escapeXml(toRfc2822(s.created_at))}</pubDate>`,
        `      <description>${escapeXml(description)}</description>`,
        categoriesXml,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    "    <title>Outer Pulse — Live Developer &amp; Tech Demand Signals</title>",
    `    <link>${escapeXml(origin)}/</link>`,
    "    <description>Real-time normalized tech pain points and builder demand signals aggregated from Hacker News, Dev.to, and Lobsters.</description>",
    "    <language>en-us</language>",
    `    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml" />`,
    itemsXml,
    "  </channel>",
    "</rss>",
  ]
    .filter(Boolean)
    .join("\n");
}

export function renderSkillMd(origin = "https://outer-pulse.workers.dev") {
  return `# Outer Pulse — Live Developer & Tech Demand Sensing Skill

Use **Outer Pulse** to pull live, deduplicated outer-world developer pain points and demand signals in a single HTTP call, then pivot into Reddit or X/Twitter via verified Monid endpoints when you need deeper thread validation.

## 1. Query Normalized JSON Signals

\`GET ${origin}/api/signals\`

Query parameters:
- \`q\` (optional): keyword filter (e.g. \`q=postgres\`, \`q=scraping\`, \`q=ci\`). Triggers HN Algolia search and filters Dev.to/Lobsters.
- \`source\` (optional): \`all\` (default), \`hn\`, \`devto\`, or \`lobsters\`.
- \`limit\` (optional): \`1\`–\`30\` (default \`20\`).

Example:
\`\`\`bash
curl -sS "${origin}/api/signals?q=self-hosted&source=all&limit=10" | jq '.signals[] | {pain_score, source, title, url}'
\`\`\`

Each item in \`.signals\` has the normalized schema:
\`{ id, source, title, url, author, score, comments, created_at, pain_score, tags }\`

- \`pain_score\` (\`0..100\`): heuristic score combining demand phrasing ("Ask HN", "looking for", "alternative to"), frustration terms ("broken", "slow", "lock-in"), question marks, comment intensity, and engagement.
- Responses include \`Cache-Control: public, max-age=120\` and \`Access-Control-Allow-Origin: *\`.
- Slow or failing upstreams time out after 6s via \`Promise.allSettled\` without breaking the remaining sources (see \`.sources\` in the response).

## 2. Subscribe via RSS 2.0

\`GET ${origin}/rss.xml\`

Returns the top 20 live demand signals as valid RSS 2.0 XML (also accepts optional \`?q=\` and \`?source=\` filters):
\`\`\`bash
curl -sS "${origin}/rss.xml"
\`\`\`

## 3. Verified Monid Recipes (Deep Social Demand Validation)

Pair Outer Pulse with these verified low-cost Monid endpoints for live Reddit and X/Twitter demand discovery:

1. **Reddit Search — \`sft /free/reddit/search\` ($0.00 / call)**
   - Use to cross-check pain points across subreddits (\`r/devops\`, \`r/selfhosted\`, \`r/webdev\`, \`r/LocalLLaMA\`).
   - Discover via \`monid_discover\`, then run \`sft /free/reddit/search\` with your query and sort by \`new\` or \`top\`.

2. **X / Twitter Live Search — \`anyapi /twitter.search\` ($0.00055 / call)**
   - Use to capture real-time founder/developer complaints, tool requests, and launch sentiment on X.
   - Discover via \`monid_discover\`, then run \`anyapi /twitter.search\` with targeted boolean queries (e.g. \`"looking for an alternative to" OR "wish there was a tool"\`).

## 4. Health Check

\`GET ${origin}/health\` -> \`{"ok":true,"service":"outer-pulse","version":"1.0.0"}\`
`;
}

export function renderDashboardHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Outer Pulse — Live Tech &amp; Developer Demand Signals</title>
  <link rel="alternate" type="application/rss+xml" title="Outer Pulse RSS" href="/rss.xml" />
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b0f17;
      --surface: #121826;
      --surface-2: #182032;
      --border: #253047;
      --text: #e6edf7;
      --muted: #93a3bd;
      --accent: #38bdf8;
      --high: #f87171;
      --high-bg: rgba(248, 113, 113, 0.14);
      --mid: #fbbf24;
      --mid-bg: rgba(251, 191, 36, 0.14);
      --low: #94a3b8;
      --low-bg: rgba(148, 163, 184, 0.14);
      --ok: #34d399;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
      background: radial-gradient(circle at top, #121b2e 0%, var(--bg) 52%);
      color: var(--text);
      min-height: 100vh;
      line-height: 1.5;
    }
    .container {
      max-width: 1040px;
      margin: 0 auto;
      padding: 28px 20px 56px;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      margin-bottom: 24px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 18px;
    }
    .brand h1 {
      margin: 0;
      font-size: 1.75rem;
      letter-spacing: -0.02em;
    }
    .brand p {
      margin: 6px 0 0;
      color: var(--muted);
      font-size: 0.95rem;
    }
    .nav-links {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .nav-links a {
      color: var(--accent);
      text-decoration: none;
      font-size: 0.875rem;
      padding: 6px 11px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .nav-links a:hover {
      border-color: var(--accent);
      background: var(--surface-2);
    }
    .controls {
      display: grid;
      grid-template-columns: 1fr auto auto auto;
      gap: 10px;
      margin-bottom: 16px;
    }
    @media (max-width: 720px) {
      .controls { grid-template-columns: 1fr 1fr; }
      .controls input[type="search"] { grid-column: 1 / -1; }
    }
    input, select, button {
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 13px;
      font-size: 0.95rem;
    }
    input:focus, select:focus, button:focus {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    button.primary {
      background: #0ea5e9;
      color: #06131f;
      border-color: #38bdf8;
      font-weight: 600;
      cursor: pointer;
    }
    button.primary:hover { background: #38bdf8; }
    .meta-bar {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-bottom: 18px;
      font-size: 0.85rem;
      color: var(--muted);
    }
    .source-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .pill {
      padding: 3px 9px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 0.78rem;
    }
    .pill.ok { border-color: rgba(52, 211, 153, 0.45); color: var(--ok); }
    .pill.err { border-color: rgba(248, 113, 113, 0.45); color: var(--high); }
    .feed {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px 18px;
      transition: border-color 0.15s ease;
    }
    .card:hover { border-color: #3b4c6e; }
    .card-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }
    .badge {
      font-size: 0.75rem;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 6px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      letter-spacing: 0.02em;
    }
    .pain-high { background: var(--high-bg); color: var(--high); border: 1px solid rgba(248, 113, 113, 0.35); }
    .pain-mid { background: var(--mid-bg); color: var(--mid); border: 1px solid rgba(251, 191, 36, 0.35); }
    .pain-low { background: var(--low-bg); color: var(--low); border: 1px solid rgba(148, 163, 184, 0.3); }
    .src-badge {
      background: var(--surface-2);
      color: var(--accent);
      border: 1px solid var(--border);
      text-transform: uppercase;
    }
    .card-title {
      display: block;
      color: var(--text);
      text-decoration: none;
      font-size: 1.06rem;
      font-weight: 600;
      margin-bottom: 8px;
    }
    .card-title:hover { color: var(--accent); text-decoration: underline; }
    .card-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      color: var(--muted);
      font-size: 0.84rem;
      margin-bottom: 8px;
    }
    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .tag {
      background: #101726;
      color: #b4c2d9;
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 2px 8px;
      font-size: 0.76rem;
      cursor: pointer;
    }
    .tag:hover { border-color: var(--accent); color: var(--accent); }
    .empty {
      text-align: center;
      padding: 42px 20px;
      color: var(--muted);
      border: 1px dashed var(--border);
      border-radius: 12px;
      background: var(--surface);
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand">
        <h1>Outer Pulse</h1>
        <p>Live developer pain points &amp; outer-world demand signals across HN, Dev.to, and Lobsters.</p>
      </div>
      <nav class="nav-links" aria-label="API and feeds">
        <a href="/api/signals">/api/signals</a>
        <a href="/rss.xml">/rss.xml</a>
        <a href="/skill.md">/skill.md</a>
        <a href="/health">/health</a>
      </nav>
    </header>

    <form id="filter-form" class="controls">
      <input id="q" name="q" type="search" placeholder="Search pain points (e.g. postgres, scraping, auth, pricing)..." maxlength="120" />
      <select id="source" name="source" aria-label="Source filter">
        <option value="all">All Sources</option>
        <option value="hn">Hacker News</option>
        <option value="devto">Dev.to</option>
        <option value="lobsters">Lobsters</option>
      </select>
      <select id="limit" name="limit" aria-label="Result limit">
        <option value="15">15 signals</option>
        <option value="20" selected>20 signals</option>
        <option value="30">30 signals</option>
      </select>
      <button type="submit" class="primary">Scan Live</button>
    </form>

    <div class="meta-bar">
      <span id="status-text">Loading live demand signals...</span>
      <div id="source-pills" class="source-pills"></div>
    </div>

    <main id="feed" class="feed" aria-live="polite"></main>
  </div>

  <script>
    const form = document.getElementById("filter-form");
    const qInput = document.getElementById("q");
    const sourceSelect = document.getElementById("source");
    const limitSelect = document.getElementById("limit");
    const feedEl = document.getElementById("feed");
    const statusText = document.getElementById("status-text");
    const sourcePills = document.getElementById("source-pills");

    function painClass(score) {
      if (score >= 65) return ["pain-high", "HIGH PAIN"];
      if (score >= 40) return ["pain-mid", "DEMAND"];
      return ["pain-low", "WATCH"];
    }

    function timeAgo(iso) {
      const diffMs = Date.now() - Date.parse(iso);
      if (!Number.isFinite(diffMs) || diffMs < 0) return "just now";
      const mins = Math.floor(diffMs / 60000);
      if (mins < 60) return mins + "m ago";
      const hrs = Math.floor(mins / 60);
      if (hrs < 48) return hrs + "h ago";
      return Math.floor(hrs / 24) + "d ago";
    }

    function renderSourcePills(sources) {
      sourcePills.textContent = "";
      for (const [name, info] of Object.entries(sources || {})) {
        const pill = document.createElement("span");
        pill.className = "pill " + (info.ok ? "ok" : "err");
        pill.textContent = info.ok ? name + ": " + info.fetched : name + ": timeout/err";
        sourcePills.appendChild(pill);
      }
    }

    function renderSignals(signals) {
      feedEl.textContent = "";
      if (!signals.length) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.textContent = "No matching demand signals right now. Try broadening your query or switching sources.";
        feedEl.appendChild(empty);
        return;
      }

      for (const sig of signals) {
        const card = document.createElement("article");
        card.className = "card";

        const top = document.createElement("div");
        top.className = "card-top";

        const [cls, label] = painClass(sig.pain_score);
        const painBadge = document.createElement("span");
        painBadge.className = "badge " + cls;
        painBadge.textContent = label + " " + sig.pain_score;
        top.appendChild(painBadge);

        const srcBadge = document.createElement("span");
        srcBadge.className = "badge src-badge";
        srcBadge.textContent = sig.source;
        top.appendChild(srcBadge);

        card.appendChild(top);

        const titleLink = document.createElement("a");
        titleLink.className = "card-title";
        titleLink.href = sig.url;
        titleLink.target = "_blank";
        titleLink.rel = "noopener noreferrer";
        titleLink.textContent = sig.title;
        card.appendChild(titleLink);

        const meta = document.createElement("div");
        meta.className = "card-meta";
        const parts = [
          "by " + sig.author,
          sig.score + " pts",
          sig.comments + " comments",
          timeAgo(sig.created_at),
        ];
        for (const text of parts) {
          const span = document.createElement("span");
          span.textContent = text;
          meta.appendChild(span);
        }
        card.appendChild(meta);

        if (Array.isArray(sig.tags) && sig.tags.length) {
          const tagsEl = document.createElement("div");
          tagsEl.className = "tags";
          for (const tag of sig.tags) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "tag";
            btn.textContent = "#" + tag;
            btn.addEventListener("click", () => {
              qInput.value = tag;
              loadSignals();
            });
            tagsEl.appendChild(btn);
          }
          card.appendChild(tagsEl);
        }

        feedEl.appendChild(card);
      }
    }

    async function loadSignals() {
      const params = new URLSearchParams();
      if (qInput.value.trim()) params.set("q", qInput.value.trim());
      params.set("source", sourceSelect.value);
      params.set("limit", limitSelect.value);

      statusText.textContent = "Fetching live signals...";
      try {
        const res = await fetch("/api/signals?" + params.toString());
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Request failed");
        }
        renderSourcePills(data.sources);
        renderSignals(data.signals || []);
        const highCount = (data.signals || []).filter((s) => s.pain_score >= 65).length;
        statusText.textContent =
          "Showing " + data.count + " live signals (" + highCount + " high-pain) · Updated " + new Date(data.generated_at).toLocaleTimeString();
      } catch (err) {
        statusText.textContent = "Failed to load signals: " + err.message;
        feedEl.textContent = "";
      }
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      loadSignals();
    });
    sourceSelect.addEventListener("change", loadSignals);
    limitSelect.addEventListener("change", loadSignals);

    loadSignals();
  </script>
</body>
</html>
`;
}

export const TOPIC_PRESETS = Object.freeze({
  agents: "ai agent",
  "open-weights": "open weights llm",
  mcp: "mcp model context protocol",
  security: "security vulnerability cve",
  benchmarks: "llm benchmark eval",
  "llm-infra": "llm inference vllm gpu",
});

function parseSignalParams(searchParams, defaultLimit = 20) {
  const rawTopic = (searchParams.get("topic") || "").trim().toLowerCase();
  let topic = null;
  if (rawTopic) {
    if (!Object.prototype.hasOwnProperty.call(TOPIC_PRESETS, rawTopic)) {
      return {
        error: `Invalid topic "${rawTopic}". Expected one of: ${Object.keys(TOPIC_PRESETS).join(", ")}.`,
      };
    }
    topic = rawTopic;
  }

  const explicitQ = (searchParams.get("q") || "").trim().slice(0, 120);
  const q = explicitQ || (topic ? TOPIC_PRESETS[topic] : "");
  const rawSource = (searchParams.get("source") || "all").trim().toLowerCase();
  if (!VALID_SOURCES.has(rawSource)) {
    return {
      error: `Invalid source "${rawSource}". Expected one of: all, hn, devto, lobsters.`,
    };
  }

  const rawLimit = searchParams.get("limit");
  let limit = defaultLimit;
  if (rawLimit !== null && rawLimit !== "") {
    const parsed = Number.parseInt(rawLimit, 10);
    if (!Number.isFinite(parsed) || String(parsed) !== rawLimit.trim()) {
      return { error: `Invalid limit "${rawLimit}". Expected an integer between 1 and 30.` };
    }
    limit = Math.min(30, Math.max(1, parsed));
  }

  return { q, topic, source: rawSource, limit };
}

export default {
  async fetch(request) {
    const method = request.method.toUpperCase();

    if (method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders({ "Cache-Control": "public, max-age=86400" }),
      });
    }

    if (method !== "GET" && method !== "HEAD") {
      return jsonResponse({ ok: false, error: "Method not allowed" }, 405, {
        Allow: "GET, HEAD, OPTIONS",
      });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    if (pathname === "/health") {
      return jsonResponse(
        { ok: true, service: SERVICE_NAME, version: SERVICE_VERSION },
        200,
        { "Cache-Control": "no-store" },
      );
    }

    if (pathname === "/" || pathname === "") {
      return new Response(renderDashboardHtml(), {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (pathname === "/skill.md") {
      return new Response(renderSkillMd(url.origin), {
        status: 200,
        headers: corsHeaders({
          "Content-Type": "text/markdown; charset=utf-8",
          "Cache-Control": "public, max-age=300",
        }),
      });
    }

    if (pathname === "/api/topics") {
      return jsonResponse(
        {
          ok: true,
          topics: Object.entries(TOPIC_PRESETS).map(([slug, query]) => ({
            slug,
            query,
            signals_url: `${url.origin}/api/signals?topic=${encodeURIComponent(slug)}`,
            rss_url: `${url.origin}/rss.xml?topic=${encodeURIComponent(slug)}`,
          })),
        },
        200,
        { "Cache-Control": "public, max-age=300" },
      );
    }

    if (pathname === "/api/signals") {
      const parsed = parseSignalParams(url.searchParams, 20);
      if (parsed.error) {
        return jsonResponse({ ok: false, error: parsed.error }, 400);
      }

      const result = await fetchSignals(parsed);
      return jsonResponse(
        {
          ok: true,
          topic: parsed.topic,
          query: result.query,
          source: result.source,
          limit: result.limit,
          count: result.signals.length,
          generated_at: new Date().toISOString(),
          sources: result.sources,
          signals: result.signals,
        },
        200,
        { "Cache-Control": "public, max-age=120" },
      );
    }

    if (pathname === "/rss.xml") {
      const parsed = parseSignalParams(url.searchParams, 20);
      if (parsed.error) {
        return jsonResponse({ ok: false, error: parsed.error }, 400);
      }

      const result = await fetchSignals({ ...parsed, limit: 20 });
      const xml = renderRss(result.signals, {
        origin: url.origin,
        feedPath: `${url.pathname}${url.search}`,
      });
      return new Response(xml, {
        status: 200,
        headers: corsHeaders({
          "Content-Type": "application/rss+xml; charset=utf-8",
          "Cache-Control": "public, max-age=120",
        }),
      });
    }

    return jsonResponse({ ok: false, error: "Not found" }, 404);
  },
};
