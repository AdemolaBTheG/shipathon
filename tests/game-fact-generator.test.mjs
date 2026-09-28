import assert from "node:assert/strict";
import test from "node:test";
import { generateFactsFromSources, loadFactSources } from "../server/game-fact-generator.ts";

const text = "The developers built several prototypes and tested them with players before choosing the final puzzle mechanics. These tests helped them simplify the environment and reduce distractions.";
const sources = [{ id: "source-1", title: "Example · Development", url: "https://en.wikipedia.org/w/index.php?oldid=1", text }];
const draft = { facts: [{ title: "Playtesting the prototypes", text: "The team used player tests to choose the game's final puzzle mechanics and simplify the environment.", sourceId: "source-1", evidence: text, spoiler: false }] };
function modelResponse(data, reason = "STOP") { return Response.json({ candidates: [{ finishReason: reason, content: { parts: [{ text: JSON.stringify(data) }] } }] }); }

test("source loading works with worker redirect modes and rejects source redirects", async (t) => {
  for (const name of ["TWITCH_CLIENT_ID", "TWITCH_CLIENT_SECRET"]) {
    const previous = process.env[name];
    process.env[name] = "test-not-real";
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  let redirectSource = false;
  let sourceRequests = 0;
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    if (url.hostname === "id.twitch.tv") return Response.json({ access_token: "test-token", expires_in: 3600 });
    if (url.hostname === "api.igdb.com") return Response.json([{ name: "Example", websites: [{ url: "https://en.wikipedia.org/wiki/Example" }] }]);
    assert.equal(url.hostname, "en.wikipedia.org");
    // Match the worker's rejection of redirect: "error", which Node accepts.
    if (!["follow", "manual"].includes(init.redirect)) throw new TypeError("Unsupported worker redirect mode");
    assert.equal(init.redirect, "manual");
    sourceRequests += 1;
    return redirectSource
      ? new Response(null, { status: 302, headers: { Location: "https://example.com/untrusted" } })
      : Response.json({ query: { pages: [{ ns: 0, title: "Example", revisions: [{ revid: 1 }], extract: `Introduction.\n\n== Development ==\n${text}` }] } });
  });
  const game = await loadFactSources(71, AbortSignal.timeout(1000));
  assert.equal(game.name, "Example");
  assert.equal(game.sources.length, 1);
  redirectSource = true;
  await assert.rejects(() => loadFactSources(71, AbortSignal.timeout(1000)), /source_http_302/);
  assert.equal(sourceRequests, 2);
});

test("plain Gemini generation only publishes cards approved by a separate review", async (t) => {
  const oldKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-key-not-real";
  t.after(() => { if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey; });
  let requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    assert.ok(url.endsWith(":generateContent"));
    assert.equal(body.tools, undefined); // No Google Search grounding/cache reuse.
    return requests.length === 1 ? modelResponse(draft) : modelResponse({ decisions: [{ index: 0, supported: true, spoilerFree: true, distinct: true }] });
  });
  const facts = await generateFactsFromSources("Example", sources, "de", AbortSignal.timeout(1000));
  assert.equal(facts.length, 1);
  assert.equal(requests.length, 2);
  assert.match(requests[0].systemInstruction.parts[0].text, /German/);
  assert.equal(facts[0].sourceUrl, sources[0].url);
});

test("no source means no model call; rejected reviews never become published facts", async (t) => {
  process.env.GEMINI_API_KEY ??= "test-key-not-real";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls === 1 ? modelResponse(draft) : modelResponse({ decisions: [{ index: 0, supported: false, spoilerFree: true, distinct: true }] }));
  assert.deepEqual(await generateFactsFromSources("Example", [], "en", AbortSignal.timeout(1000)), []);
  assert.equal(calls, 0);
  assert.deepEqual(await generateFactsFromSources("Example", sources, "en", AbortSignal.timeout(1000)), []);
});

test("provider errors and truncated outputs fail rather than getting cached as trusted cards", async (t) => {
  process.env.GEMINI_API_KEY ??= "test-key-not-real";
  const mock = t.mock.method(globalThis, "fetch", async () => new Response("Forbidden", { status: 403 }));
  await assert.rejects(() => generateFactsFromSources("Example", sources, "en", AbortSignal.timeout(1000)), /model_http_403/);
  mock.mock.mockImplementation(async () => modelResponse(draft, "MAX_TOKENS"));
  await assert.rejects(() => generateFactsFromSources("Example", sources, "en", AbortSignal.timeout(1000)), /model_incomplete/);
});
