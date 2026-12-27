import test from "node:test";
import assert from "node:assert/strict";
import worker, {
  computePainScore,
  deduplicateSignals,
  escapeXml,
  normalizeHnHits,
  renderRss,
  TOPIC_PRESETS,
} from "./worker.mjs";

test("computePainScore boosts pain keywords and engagement", () => {
  const low = computePainScore({ title: "Release notes v1.2", score: 1, comments: 0 });
  const high = computePainScore({
    title: "Ask HN: I wish there was a tool to fix broken MCP auth",
    score: 120,
    comments: 85,
  });
  assert.ok(high > low, `expected ${high} > ${low}`);
  assert.ok(high <= 100 && low >= 0);
});

test("escapeXml escapes all XML special characters", () => {
  const out = escapeXml(`A & B <tag attr="x"> 'quote'`);
  assert.equal(out, "A &amp; B &lt;tag attr=&quot;x&quot;&gt; &apos;quote&apos;");
});

test("normalizeHnHits and deduplicateSignals produce clean normalized records", () => {
  const hits = normalizeHnHits({
    hits: [
      {
        objectID: "123",
        title: "Ask HN: Struggle with agent evals",
        url: "https://example.com/post?a=1",
        author: "alice",
        points: 42,
        num_comments: 15,
        created_at: "2026-12-27T00:00:00Z",
      },
      {
        objectID: "124",
        title: "Ask HN: Struggle with agent evals",
        url: "https://example.com/post?a=1",
        author: "alice",
        points: 10,
        num_comments: 2,
        created_at: "2026-12-27T00:00:00Z",
      },
    ],
  });
  assert.equal(hits.length, 2);
  const deduped = deduplicateSignals(hits);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].source, "hn");
});

test("renderRss outputs valid RSS 2.0 with escaped titles", () => {
  const xml = renderRss([
    {
      id: "hn:1",
      source: "hn",
      title: "MCP & Agents <v2>",
      url: "https://example.com/1",
      author: "bob",
      score: 10,
      comments: 5,
      created_at: "2026-12-27T00:00:00Z",
      pain_score: 65,
      tags: ["mcp"],
    },
  ]);
  assert.ok(xml.includes("<rss version=\"2.0\""));
  assert.ok(xml.includes("MCP &amp; Agents &lt;v2&gt;"));
});

test("Worker routes: /health, /api/topics, /skill.md, and 400 validation", async () => {
  const hRes = await worker.fetch(new Request("https://outer-pulse.test/health"));
  assert.equal(hRes.status, 200);
  const hJson = await hRes.json();
  assert.equal(hJson.ok, true);

  const tRes = await worker.fetch(new Request("https://outer-pulse.test/api/topics"));
  assert.equal(tRes.status, 200);
  const tJson = await tRes.json();
  assert.equal(tJson.topics.length, Object.keys(TOPIC_PRESETS).length);

  const badSource = await worker.fetch(new Request("https://outer-pulse.test/api/signals?source=invalid"));
  assert.equal(badSource.status, 400);

  const badTopic = await worker.fetch(new Request("https://outer-pulse.test/api/signals?topic=nonexistent"));
  assert.equal(badTopic.status, 400);

  const badLimit = await worker.fetch(new Request("https://outer-pulse.test/api/signals?limit=abc"));
  assert.equal(badLimit.status, 400);

  const badMethod = await worker.fetch(new Request("https://outer-pulse.test/api/signals", { method: "POST" }));
  assert.equal(badMethod.status, 405);
});

test("Worker /api/signals mocks upstream fetch and returns schema-validated JSON", async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes("hn.algolia.com")) {
      return new Response(
        JSON.stringify({
          hits: [
            {
              objectID: "999",
              title: "Ask HN: Wish there was a better MCP auditor",
              url: "https://news.ycombinator.com/item?id=999",
              author: "dev1",
              points: 55,
              num_comments: 20,
              created_at: "2026-12-27T00:00:00Z",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(JSON.stringify([]), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const res = await worker.fetch(new Request("https://outer-pulse.test/api/signals?topic=mcp&source=hn&limit=5"));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.topic, "mcp");
    assert.equal(data.count, 1);
    assert.equal(data.signals[0].source, "hn");
  } finally {
    globalThis.fetch = origFetch;
  }
});
