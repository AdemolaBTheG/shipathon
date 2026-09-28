import assert from "node:assert/strict";
import test from "node:test";
import { GET, POST } from "../app/api/games/facts/[id]/[locale]+api.ts";

const params = { id: "71", locale: "en" };
const url = "https://joylogue.example/api/games/facts/71/en";
const row = {
  status: "ready", review_status: "ai-reviewed", generated_at: "2026-09-06T12:00:00Z",
  facts: [{ id: "fact-1", title: "A sourced title", text: "A short, sourced development fact about this game.", sourceId: "source-1", evidence: "Private review evidence", sourceUrl: "https://en.wikipedia.org/w/index.php?oldid=1", sourceTitle: "Example", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/", spoiler: false }],
};

function configure(t) {
  const values = { SUPABASE_URL: "https://database.example", SUPABASE_SECRET_KEY: "server-test-key", SUPABASE_PUBLISHABLE_KEY: "public-test-key", GEMINI_API_KEY: "model-test-key" };
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
}

test("API validates parameters before calling any provider", async (t) => {
  const network = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected network request"); });
  assert.equal((await GET(new Request(url), { id: "1;drop", locale: "en" })).status, 400);
  assert.equal((await POST(new Request(url, { method: "POST" }), { id: "71", locale: "xx" })).status, 400);
  assert.equal(network.mock.callCount(), 0);
});

test("GET only reads the shared cache and never exposes evidence or starts generation", async (t) => {
  configure(t);
  const network = t.mock.method(globalThis, "fetch", async (input) => {
    assert.match(String(input), /database\.example\/rest\/v1\/game_fact_sets/);
    assert.match(String(input), /game_id=eq.71/);
    assert.match(String(input), /locale=eq.en/);
    return Response.json([row]);
  });
  const response = await GET(new Request(url), params);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const body = await response.json();
  assert.equal(body.status, "ready");
  assert.equal(body.facts.length, 1);
  assert.equal(body.facts[0].evidence, undefined);
  assert.equal(body.facts[0].sourceId, undefined);
  assert.equal(network.mock.callCount(), 1);
});

test("unreviewed and rejected sets are not public, and missing tables fail gracefully", async (t) => {
  configure(t);
  const network = t.mock.method(globalThis, "fetch", async () => Response.json([{ ...row, review_status: "rejected" }]));
  assert.deepEqual(await (await GET(new Request(url), params)).json(), { status: "empty", facts: [] });
  network.mock.mockImplementation(async () => Response.json([{ ...row, review_status: "unreviewed", attempts: 3 }]));
  assert.equal((await (await GET(new Request(url), params)).json()).facts.length, 0);
  network.mock.mockImplementation(async () => Response.json({ code: "42P01", message: "Missing table" }, { status: 404 }));
  assert.equal((await GET(new Request(url), params)).status, 503);
});

test("POST requires a validated anonymous cloud session, not just a supplied user ID", async (t) => {
  configure(t);
  const network = t.mock.method(globalThis, "fetch", async (input) => {
    assert.match(String(input), /\/auth\/v1\/user/);
    return Response.json({ message: "Invalid token" }, { status: 401 });
  });
  assert.equal((await POST(new Request(url, { method: "POST" }), params)).status, 401);
  assert.equal(network.mock.callCount(), 0);
  assert.equal((await POST(new Request(url, { method: "POST", headers: { Authorization: "Bearer forged-token" } }), params)).status, 401);
  assert.equal(network.mock.callCount(), 1);
});
