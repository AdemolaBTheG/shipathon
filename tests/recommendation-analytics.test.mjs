import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const source = ts.transpileModule(readFileSync(new URL("../services/game-recommendations.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const game = { id: 42, name: "Private game", slug: null, coverUrl: null, releaseDate: null, platforms: [], genres: [], gameModes: [] };

function harness({ insertError = null, responseError = null, status = "pending", updated = true, saveError = null, badgeError = false } = {}) {
  const events = [];
  const saves = [];
  const badgeCalls = [];
  let cloudCalls = 0;
  let updateCalls = 0;
  class BacklogSaveCancelledError extends Error {}
  const table = () => {
    let updating = false;
    const query = {
      insert: async () => ({ error: insertError }),
      update: () => { updating = true; updateCalls++; return query; },
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({ data: { display_name: "Private sender", avatar_url: null }, error: null }),
      single: async () => ({ data: { sender_id: "private-sender-id", id: "private-recommendation-id", igdb_id: 42, game_name: game.name, note: "Private recommendation note", status }, error: null }),
      then: (resolve, reject) => Promise.resolve(updating ? { data: updated ? [{ id: "private-recommendation-id" }] : [], error: responseError } : { data: [], error: null }).then(resolve, reject),
    };
    return query;
  };
  const exports = {};
  const modules = {
    "@/db/badges": { unlockRecommendationBadge: async () => { badgeCalls.push(true); if (badgeError) throw Error("disk failure"); return [{ badgeId: "passed-it-on", key: "passed-it-on:standard", tier: "standard" }]; } },
    "@/constants/friend-preview": { isPreviewFriend: id => id.startsWith("preview") },
    "@/constants/recommendation-preview": { isPreviewRecommendation: id => id.startsWith("preview"), respondToPreviewRecommendation: () => ({ added: false }), RECOMMENDATION_DEMO_ENABLED: false },
    "@/lib/backlog-save-limit": { BacklogSaveCancelledError },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties = {}) => events.push({ name, properties }) },
    "@/db/repository": { getBacklog: async () => [], saveGameToBacklog: async (...args) => { if (saveError) throw saveError === "cancelled" ? new BacklogSaveCancelledError() : Error("disk failure"); saves.push(args); } },
    "@/lib/game-recommendation": { normalizeRecommendationNote: note => note.trim(), getRecommendationAvailability: () => "available" },
    "@/lib/supabase": { getSupabaseClient: () => ({ from: table }) },
    "@/services/sharing": { ensureCloudUser: async () => { cloudCalls++; return { id: "me" }; }, syncSharedBacklog: async () => {} },
  };
  runInNewContext(source, { exports, console, require: name => { assert.ok(modules[name], name); return modules[name]; } });
  return { ...exports, events, saves, badgeCalls, get cloudCalls() { return cloudCalls; }, get updateCalls() { return updateCalls; } };
}

test("recommendation send confirms success once and never captures recipient identity or note", async () => {
  const h = harness();
  await h.sendGameRecommendation({ game, friendId: "private-friend-id", note: "Private recommendation note" });
  assert.deepEqual(h.events.map(e => e.name), ["game_recommendation_send_started", "game_recommendation_sent"]);
  assert.equal(h.events[1].properties.has_note, true);
  const captured = JSON.stringify(h.events);
  assert.equal(captured.includes("Private"), false);
  assert.equal(captured.includes("private-friend-id"), false);
});

test("a duplicate or failed send never inflates sent conversions", async () => {
  const duplicate = harness({ insertError: { code: "23505" } });
  assert.equal((await duplicate.sendGameRecommendation({ game, friendId: "friend", note: "" })).alreadySent, true);
  assert.equal(duplicate.events.at(-1).name, "game_recommendation_already_sent");
  const failed = harness({ insertError: Error("private provider response") });
  await assert.rejects(failed.sendGameRecommendation({ game, friendId: "friend", note: "" }));
  assert.equal(failed.events.at(-1).name, "game_recommendation_send_failed");
  assert.equal(JSON.stringify(failed.events).includes("provider"), false);
});

test("demo recommendations and recipients never touch cloud or analytics", async () => {
  const h = harness();
  await h.respondToGameRecommendation({ recommendationId: "preview-id", accept: true });
  await assert.rejects(h.sendGameRecommendation({ game, friendId: "preview-friend", note: "" }));
  assert.equal(h.events.length, 0);
  assert.equal(h.cloudCalls, 0);
  assert.equal(h.saves.length, 0);
});

test("acceptance is measured after acknowledgment and carries the canonical library source", async () => {
  const h = harness();
  await h.respondToGameRecommendation({ recommendationId: "real", accept: true });
  assert.equal(h.events.at(-1).name, "game_recommendation_accepted");
  assert.equal(h.events.at(-1).properties.added_to_library, true);
  assert.equal(h.saves[0][1].analyticsSource, "incoming_recommendation");
  assert.equal(h.saves[0][1].recommendation.senderId, "private-sender-id");
  assert.equal(h.saves[0][1].recommendation.name, "Private sender");
  assert.equal(h.saves[0][1].recommendation.note, "Private recommendation note");
  assert.equal(JSON.stringify(h.events).includes("Private"), false);
});

test("failed or raced acknowledgment does not claim recommendation accepted", async () => {
  const failed = harness({ responseError: Error("offline") });
  await assert.rejects(failed.respondToGameRecommendation({ recommendationId: "real", accept: true }));
  assert.equal(failed.saves.length, 1); // Local save survives failed cloud acknowledgment.
  assert.equal(failed.events.at(-1).name, "game_recommendation_response_failed");
  const raced = harness({ updated: false });
  await raced.respondToGameRecommendation({ recommendationId: "real", accept: true });
  assert.equal(raced.events.at(-1).name, "game_recommendation_response_unchanged");
});

test("paywall cancellation is distinct from failure and leaves recommendation pending", async () => {
  const h = harness({ saveError: "cancelled" });
  await assert.rejects(h.respondToGameRecommendation({ recommendationId: "real", accept: true }));
  assert.equal(h.events.at(-1).name, "game_recommendation_response_cancelled");
  assert.equal(h.updateCalls, 0);
});

test("dismissal and already handled recommendations never save a library game", async () => {
  const dismissed = harness();
  await dismissed.respondToGameRecommendation({ recommendationId: "real", accept: false });
  assert.equal(dismissed.events.at(-1).name, "game_recommendation_dismissed");
  assert.equal(dismissed.saves.length, 0);
  const handled = harness({ status: "accepted" });
  await handled.respondToGameRecommendation({ recommendationId: "real", accept: true });
  assert.equal(handled.events.at(-1).name, "game_recommendation_response_unchanged");
  assert.equal(handled.updateCalls, 0);
  assert.equal(handled.saves.length, 0);
});

test("only confirmed new sends unlock the recommendation badge", async () => {
  const success = harness();
  const result = await success.sendGameRecommendation({ game, friendId: "friend", note: "" });
  assert.equal(result.badgeUnlocks[0].badgeId, "passed-it-on");
  for (const insertError of [{ code: "23505" }, Error("offline")]) {
    const h = harness({ insertError });
    await h.sendGameRecommendation({ game, friendId: "friend", note: "" }).catch(() => {});
    assert.equal(h.badgeCalls.length, 0);
  }
  const failedBadge = harness({ badgeError: true });
  const sent = await failedBadge.sendGameRecommendation({ game, friendId: "friend", note: "" });
  assert.equal(sent.alreadySent, false);
  assert.equal(sent.badgeUnlocks.length, 0);
  assert.equal(failedBadge.events.at(-1).name, "game_recommendation_sent");
});
