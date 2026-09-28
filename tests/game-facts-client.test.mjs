import assert from "node:assert/strict";
import test from "node:test";
import { fetchGameFacts } from "../lib/game-facts-client.ts";

const url = "https://example.com/api/games/facts/71/de";
const response = (status) => Response.json({ status, facts: [] });
function options(overrides = {}) {
  return { url, signal: new AbortController().signal, getAccessToken: async () => "test-session", pollIntervalMs: 1, pollTimeoutMs: 100, ...overrides };
}

test("cached cards, empty results and unavailable content never sign in or generate", async (t) => {
  for (const status of ["ready", "empty", "unavailable"]) {
    const network = t.mock.method(globalThis, "fetch", async (_, init) => {
      assert.equal(init.method, "GET");
      assert.equal(init.headers, undefined);
      return response(status);
    });
    const result = await fetchGameFacts(options({ getAccessToken: () => { throw Error("Unexpected authentication"); } }));
    assert.equal(result.status, status);
    assert.equal(network.mock.callCount(), 1);
    network.mock.restore();
  }
});

test("an uncached game makes only one authenticated POST then polls without sending the token", async (t) => {
  const methods = [];
  let signIns = 0;
  const statuses = ["missing", "pending", "pending", "ready"];
  t.mock.method(globalThis, "fetch", async (target, init) => {
    assert.equal(target, url); // Language is a route segment, not a stripped query parameter.
    methods.push(init.method);
    assert.deepEqual(init.headers, init.method === "POST" ? { Authorization: "Bearer test-session" } : undefined);
    return response(statuses.shift());
  });
  const result = await fetchGameFacts(options({ getAccessToken: async () => { signIns++; return "test-session"; } }));
  assert.equal(result.status, "ready");
  assert.equal(signIns, 1);
  assert.deepEqual(methods, ["GET", "POST", "GET", "GET"]);
});

test("someone else's pending job is polled without claiming a second generation", async (t) => {
  const statuses = ["pending", "pending", "ready"];
  t.mock.method(globalThis, "fetch", async (_, init) => {
    assert.equal(init.method, "GET");
    return response(statuses.shift());
  });
  assert.equal((await fetchGameFacts(options({ getAccessToken: () => { throw Error("Unexpected authentication"); } }))).status, "ready");
});

test("an expired job does not start an automatic generation retry loop", async (t) => {
  const statuses = ["missing", "pending", "missing"];
  const network = t.mock.method(globalThis, "fetch", async () => response(statuses.shift()));
  assert.equal((await fetchGameFacts(options())).status, "unavailable");
  assert.equal(network.mock.callCount(), 3);
});

test("quota denial stops requests immediately rather than repeatedly retrying", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls === 1 ? response("missing") : new Response("", { status: 429 }));
  assert.equal((await fetchGameFacts(options())).status, "unavailable");
  assert.equal(calls, 2);
});

test("navigation cancellation aborts polling without caching an unavailable result", async (t) => {
  const controller = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; setTimeout(() => controller.abort(), 1); return response("pending"); });
  await assert.rejects(fetchGameFacts(options({ signal: controller.signal, pollIntervalMs: 30 })), { name: "AbortError" });
  assert.equal(calls, 1);
});

test("the loading deadline aborts a stuck poll, not just future polling attempts", async (t) => {
  let calls = 0;
  let aborted = false;
  t.mock.method(globalThis, "fetch", async (_, init) => {
    if (++calls === 1) return response("pending");
    return new Promise((_, reject) => init.signal.addEventListener("abort", () => { aborted = true; reject(init.signal.reason); }, { once: true }));
  });
  // Node's AbortSignal.timeout is unref'ed; keep this isolated test alive until the assertion.
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    assert.equal((await fetchGameFacts(options({ pollTimeoutMs: 20 }))).status, "unavailable");
    assert.equal(aborted, true);
    assert.equal(calls, 2);
  } finally { clearTimeout(keepAlive); }
});
