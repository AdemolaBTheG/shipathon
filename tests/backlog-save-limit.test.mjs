import assert from "node:assert/strict";
import test from "node:test";
import { createBacklogSaveGate, BacklogSaveCancelledError } from "../lib/backlog-save-limit.ts";

test("allows ten games, invokes access check on eleventh, and resumes after upgrade", async () => {
  const run = createBacklogSaveGate();
  let count = 0, prompts = 0, pro = false;
  const save = () => run(async () => ({ count, alreadySaved: false }), async () => ++count, async () => { prompts++; return pro; });
  for (let i = 0; i < 10; i++) await save();
  assert.equal(prompts, 0);
  await assert.rejects(save(), BacklogSaveCancelledError);
  assert.equal(count, 10);
  assert.equal(prompts, 1);
  pro = true;
  await save();
  assert.equal(count, 11);
});

test("existing games remain editable above the free limit", async () => {
  const run = createBacklogSaveGate();
  assert.equal(await run(async () => ({ count: 30, alreadySaved: true }), async () => "updated", async () => { throw Error("must not prompt"); }), "updated");
});

test("concurrent saves cannot both take the last free slot", async () => {
  const run = createBacklogSaveGate();
  let count = 9;
  const save = () => run(async () => ({ count, alreadySaved: false }), async () => { await Promise.resolve(); return ++count; }, async () => false);
  const results = await Promise.allSettled([save(), save()]);
  assert.deepEqual(results.map(r => r.status), ["fulfilled", "rejected"]);
  assert.equal(count, 10);
});

test("billing failure blocks insertion without poisoning subsequent saves", async () => {
  const run = createBacklogSaveGate();
  const read = async () => ({ count: 10, alreadySaved: false });
  let writes = 0;
  await assert.rejects(run(read, async () => ++writes, async () => { throw Error("offline"); }), /offline/);
  assert.equal(writes, 0);
  await run(read, async () => ++writes, async () => true);
  assert.equal(writes, 1);
});

test("missing billing provider fails closed at the limit", async () => {
  await assert.rejects(createBacklogSaveGate()(async () => ({ count: 10, alreadySaved: false }), async () => assert.fail("must not save")), BacklogSaveCancelledError);
});

test("the limit check carries the current serialized count and game without private game data", async () => {
  const contexts = [];
  const run = createBacklogSaveGate();
  await run(async () => ({ count: 10, alreadySaved: false, game_id: 42 }), async () => "saved", async context => { contexts.push(context); return true; });
  assert.deepEqual(contexts, [{ library_count: 10, free_limit: 10, game_id: 42 }]);
  await run(async () => ({ count: 11, alreadySaved: true, game_id: 42 }), async () => "edited", async context => { contexts.push(context); return true; });
  assert.equal(contexts.length, 1, "editing an existing game must not generate another access attempt");
});

test("a stale billing registration cannot remove the live authorization handler", async () => {
  const { registerBacklogProAccess } = await import("../lib/backlog-save-limit.ts");
  const stale = registerBacklogProAccess(async () => false);
  const contexts = [];
  const cleanup = registerBacklogProAccess(async context => { contexts.push(context); return true; });
  stale();
  try {
    await createBacklogSaveGate()(async () => ({ count: 12, alreadySaved: false }), async () => "saved");
    assert.deepEqual(contexts, [{ library_count: 12, free_limit: 10 }]);
  } finally {
    cleanup();
  }
});
