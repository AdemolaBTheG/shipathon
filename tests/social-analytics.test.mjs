import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

function loadModule(path, modules, globals = {}) {
  const source = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const exports = {};
  runInNewContext(source, {
    exports, console, ...globals,
    require: name => { assert.ok(modules[name], name); return modules[name]; },
  });
  return exports;
}

function sharingHarness({ rpcData = "existing-private-request", rpcError = null, apiResponse } = {}) {
  const events = [];
  const operations = [];
  let resolveRpc;
  const rpcPending = new Promise(resolve => { resolveRpc = resolve; });
  const supabase = {
    auth: { getSession: async () => ({ data: { session: { user: { id: "private-self" }, access_token: "private-access" } }, error: null }) },
    rpc: async name => { operations.push(name); await rpcPending; return { data: rpcData, error: rpcError }; },
  };
  const methods = loadModule("../services/sharing.ts", {
    "@/db/repository": {},
    "@/constants/friend-preview": {},
    "@/lib/supabase": { getSupabaseClient: () => supabase },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties = {}) => events.push({ name, properties }) },
  }, {
    process: { env: { EXPO_PUBLIC_API_URL: apiResponse ? "https://api.example.com" : undefined } },
    fetch: async () => { operations.push("api"); await rpcPending; return { ok: true, json: async () => apiResponse }; },
  });
  return { ...methods, events, operations, finish: resolveRpc };
}

test("friend request completion never calls a returned existing ID a new send", async () => {
  const h = sharingHarness();
  const pending = h.sendFriendRequest("private-invite-token");
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.events.map(event => event.name), ["friend_request_started"]);
  h.finish();
  assert.equal(await pending, "existing-private-request");
  assert.deepEqual(h.events.map(event => event.name), ["friend_request_started", "friend_request_resolved"]);
  assert.equal(h.events[1].properties.outcome, "pending");
  assert.equal(h.events[1].properties.creation_status, "unknown");
  assert.equal(JSON.stringify(h.events).includes("private"), false);
});

test("already-friends and failed request outcomes are explicit without fake conversions", async () => {
  const existing = sharingHarness({ rpcData: null });
  const request = existing.sendFriendRequest("token");
  existing.finish();
  assert.equal(await request, null);
  assert.equal(existing.events.at(-1).properties.outcome, "already_friends");
  const failed = sharingHarness({ rpcError: Error("private server message") });
  const rejected = failed.sendFriendRequest("token");
  failed.finish();
  await assert.rejects(rejected);
  assert.equal(failed.events.at(-1).name, "friend_request_failed");
  assert.equal(JSON.stringify(failed.events).includes("private"), false);
});

test("friend response success is emitted after the pending-row operation and failure never accepts", async () => {
  for (const accept of [true, false]) {
    const h = sharingHarness({ rpcData: accept });
    const pending = h.respondToFriendRequest("private-request", accept);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(h.events.map(event => event.name), ["friend_request_response_started"]);
    h.finish();
    assert.equal(await pending, accept);
    assert.equal(h.events.at(-1).name, accept ? "friend_request_accepted" : "friend_request_declined");
    assert.equal(JSON.stringify(h.events).includes("private"), false);
  }
  const handled = sharingHarness({ rpcError: Error("Pending friend request not found") });
  const pending = handled.respondToFriendRequest("private-request", true);
  handled.finish();
  await assert.rejects(pending);
  assert.equal(handled.events.at(-1).name, "friend_request_response_failed");
});

test("HTTP-backed requests retain one owner and do not fall through to the RPC", async () => {
  const h = sharingHarness({ apiResponse: { friendRequestId: null } });
  const pending = h.sendFriendRequest("private-token");
  h.finish();
  assert.equal(await pending, null);
  assert.deepEqual(h.operations, ["api"]);
  assert.deepEqual(h.events.map(event => event.name), ["friend_request_started", "friend_request_resolved"]);
  const response = sharingHarness({ apiResponse: { accepted: false } });
  const decline = response.respondToFriendRequest("private-request", false);
  response.finish();
  assert.equal(await decline, false);
  assert.deepEqual(response.operations, ["api"]);
  assert.equal(response.events.at(-1).name, "friend_request_declined");
});

test("focused impressions defer preloaded data, dedupe rerenders, exclude demos and keep local IDs private", () => {
  let focused = false;
  let effect;
  let reference;
  const events = [];
  const { useFocusedAnalyticsEvent } = loadModule("../hooks/use-focused-analytics-event.ts", {
    "expo-router": { useIsFocused: () => focused },
    react: {
      useRef: value => reference ??= { current: value },
      useEffect: callback => { effect = callback; },
    },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties = {}) => events.push({ name, properties }) },
  });
  const render = (event, key = "private-route-token", enabled = true) => {
    useFocusedAnalyticsEvent(event, key, { game_count: 3 }, enabled);
    effect();
  };
  render("friends_ready");
  assert.equal(events.length, 0);
  focused = true;
  render(null);
  render("friends_ready", "preview-id", false);
  assert.equal(events.length, 0);
  render("friends_ready");
  render("friends_ready");
  focused = false;
  render("friends_load_failed");
  assert.deepEqual(events.map(event => event.name), ["friends_ready"]);
  focused = true;
  render("friends_load_failed");
  render("friends_ready", "second-private-token");
  assert.deepEqual(events.map(event => event.name), ["friends_ready", "friends_load_failed", "friends_ready"]);
  assert.equal(JSON.stringify(events).includes("private"), false);
});

function onboardingHarness({ failCompletion = false } = {}) {
  let state = { currentStep: "platforms", notificationPreference: "unknown", onboardingCompletedAt: null, selectedPlatformIds: ["pc"] };
  let stateIndex = 0;
  let refIndex = 0;
  let writes = 0;
  const events = [];
  let finishCompletion;
  const completionPending = new Promise(resolve => { finishCompletion = resolve; });
  const { OnboardingProvider } = loadModule("../providers/onboarding-provider.tsx", {
    "expo-splash-screen": {},
    "react/jsx-runtime": { jsx: (_type, props) => props },
    react: {
      createContext: () => ({ Provider: "Provider" }),
      useState: () => [stateIndex++ === 0 ? null : state, () => {}],
      useRef: () => ({ current: refIndex++ === 0 ? state : null }),
      useEffect: () => {},
      useCallback: fn => fn,
      useMemo: fn => fn(),
    },
    "react-i18next": { useTranslation: () => ({ t: value => value }) },
    "react-native": {},
    "@/db/onboarding": {
      updateOnboardingState: async patch => {
        writes++;
        if (patch.currentStep === "completed") {
          await completionPending;
          if (failCompletion) throw Error("disk unavailable");
        }
        state = { ...state, ...patch };
        return state;
      },
    },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties = {}) => events.push({ name, properties }) },
  });
  return { context: OnboardingProvider({ children: null }).value, events, finishCompletion, writes: () => writes };
}

test("onboarding completion coalesces competing callers and emits once after durable state", async () => {
  const h = onboardingHarness();
  const first = h.context.completeOnboarding();
  const second = h.context.completeOnboarding();
  assert.equal(h.writes(), 1);
  assert.equal(h.events.length, 0);
  h.finishCompletion();
  await Promise.all([first, second]);
  await h.context.completeOnboarding();
  assert.equal(h.writes(), 1);
  assert.equal(h.events.filter(event => event.name === "onboarding_completed").length, 1);
});

test("failed onboarding persistence never completes and unchanged preferences do not inflate selections", async () => {
  const failed = onboardingHarness({ failCompletion: true });
  const result = failed.context.completeOnboarding();
  failed.finishCompletion();
  await assert.rejects(result);
  assert.deepEqual(failed.events.map(event => event.name), ["onboarding_step_failed"]);
  const h = onboardingHarness();
  await h.context.savePlatforms(["pc"]);
  assert.equal(h.events.length, 0);
  await h.context.savePlatforms(["pc", "switch"], "settings");
  await h.context.savePlatforms(["switch", "pc"], "settings");
  assert.deepEqual(h.events.map(event => event.name), ["platform_preferences_updated"]);
  await h.context.saveNotificationPreference("enabled");
  await h.context.saveNotificationPreference("enabled");
  assert.equal(h.events.filter(event => event.name === "onboarding_notifications_enabled").length, 1);
  assert.equal(h.events.filter(event => event.name === "onboarding_step_changed").length, 1);
});

function syncHarness({ error = null } = {}) {
  const events = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const query = {
    select: () => query,
    eq: () => query,
    then: (resolve, reject) => pending.then(() => ({ data: [], error })).then(resolve, reject),
  };
  const methods = loadModule("../services/sharing.ts", {
    "@/db/repository": { getBacklog: async () => [] },
    "@/constants/friend-preview": {},
    "@/lib/supabase": { getSupabaseClient: () => ({
      auth: { getSession: async () => ({ data: { session: { user: { id: "private-owner" } } } }) },
      from: () => query,
    }) },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties = {}) => events.push({ name, properties }) },
  });
  return { ...methods, events, finish };
}

test("sharing sync measures actual work once, skipping coalesced and throttled callers", async () => {
  const h = syncHarness();
  const first = h.syncSharedBacklog();
  const second = h.syncSharedBacklog();
  assert.equal(first, second);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.events.map(event => event.name), ["shared_backlog_sync_started"]);
  h.finish();
  await first;
  await h.syncSharedBacklog();
  assert.deepEqual(h.events.map(event => event.name), ["shared_backlog_sync_started", "shared_backlog_synced"]);
  assert.equal(h.events.at(-1).properties.game_count, 0);
  assert.equal(h.events.at(-1).properties.removed_count, 0);
  assert.equal(JSON.stringify(h.events).includes("private"), false);
});

test("failed snapshot sync never reports success and permits a new attempt", async () => {
  const h = syncHarness({ error: Error("private server response") });
  const first = h.syncSharedBacklog();
  h.finish();
  await assert.rejects(first);
  await assert.rejects(h.syncSharedBacklog());
  assert.deepEqual(h.events.map(event => event.name), [
    "shared_backlog_sync_started", "shared_backlog_sync_failed",
    "shared_backlog_sync_started", "shared_backlog_sync_failed",
  ]);
  assert.equal(JSON.stringify(h.events).includes("private"), false);
});
