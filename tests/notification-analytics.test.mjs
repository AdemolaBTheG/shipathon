import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { createNotificationOpenTracker, requestNotificationPermission } from "../lib/notification-analytics.ts";

function harness({ available = true, alreadyGranted = false, granted = true, failAt } = {}) {
  const events = [], calls = [];
  const perform = async (stage, result) => { calls.push(stage); if (failAt === stage) throw Error("private provider details"); return result; };
  return {
    events, calls,
    run: () => requestNotificationPermission({
      available, source: "onboarding",
      initialize: () => perform("initialize"),
      getPermission: () => perform("read", alreadyGranted),
      requestPermission: () => perform("request", granted),
      optIn: () => { calls.push("opt_in"); if (failAt === "opt_in") throw Error("private provider details"); },
      capture: (name, properties) => events.push({ name, properties }),
    }),
  };
}

test("permission outcomes reflect the SDK answer and existing permission skips a new request", async () => {
  for (const alreadyGranted of [false, true]) {
    const h = harness({ alreadyGranted });
    assert.equal(await h.run(), true);
    assert.deepEqual(h.events.map(e => e.name), ["notification_permission_requested", "notification_permission_result"]);
    assert.deepEqual(h.events[1].properties, { source: "onboarding", granted: true, already_granted: alreadyGranted });
    assert.equal(h.calls.includes("request"), !alreadyGranted);
    assert.equal(h.calls.filter(c => c === "opt_in").length, 1);
  }
  const denied = harness({ granted: false });
  assert.equal(await denied.run(), false);
  assert.equal(denied.events[1].properties.granted, false);
  assert.ok(!denied.calls.includes("opt_in"));
});

test("permission failures expose a bounded stage without provider bodies or fake results", async () => {
  for (const failAt of ["initialize", "read", "request"]) {
    const h = harness({ failAt });
    await assert.rejects(h.run(), /private provider details/);
    assert.deepEqual(h.events.map(e => e.name), ["notification_permission_requested", "notification_permission_failed"]);
    assert.ok(!JSON.stringify(h.events).includes("private provider details"));
  }
  const unavailable = harness({ available: false });
  await assert.rejects(unavailable.run(), /not configured/);
  assert.deepEqual(unavailable.calls, []);
  assert.equal(unavailable.events[1].properties.stage, "availability");
});

test("push opt-in failure cannot erase a successful OS permission result", async () => {
  const h = harness({ failAt: "opt_in" });
  await assert.rejects(h.run());
  assert.deepEqual(h.events.map(e => e.name), ["notification_permission_requested", "notification_permission_result", "notification_opt_in_failed"]);
  assert.equal(h.events[1].properties.granted, true);
});

test("notification clicks dedupe native callbacks and never capture payloads or notification IDs", () => {
  const track = createNotificationOpenTracker();
  const notification = { notificationId: "private-notification-id", additionalData: { notificationType: "rating_reminder", gameId: "42", actorId: "private-actor", body: "private-content", url: "https://private.test/token" }, destination: "/rating" };
  assert.deepEqual(track(notification), { notification_type: "rating_reminder", has_destination: true, screen: "/rating", game_id: 42 });
  assert.equal(track(notification), null);
  assert.deepEqual(track({ additionalData: { notificationType: "release_reminder", gameId: 71 }, destination: "/game/[id]" }), { notification_type: "release_reminder", has_destination: true, screen: "/game/[id]", game_id: 71 });
  assert.deepEqual(track({ additionalData: { notificationType: "private-value", gameId: "secret" } }), { notification_type: "unknown", has_destination: false });
});

test("the native provider wires permission and click callbacks through safe analytics", async () => {
  const events = [], effects = [], routes = [];
  let click;
  const sdk = { LogLevel: {}, OneSignal: {
    Debug: { setLogLevel: () => {} }, initialize: () => {}, login: () => {},
    User: { trackEvent: () => {}, pushSubscription: { optIn: () => {} } },
    Notifications: {
      getPermissionAsync: async () => true,
      requestPermission: async () => assert.fail("already granted"),
      addEventListener: (type, callback) => { if (type === "click") click = callback; }, removeEventListener: () => {},
    },
  } };
  const modules = {
    "react/jsx-runtime": { jsx: (_type, props) => props },
    "react": { createContext: () => ({ Provider: "Provider" }), useState: value => [value, () => {}], useRef: value => ({ current: value }), useCallback: fn => fn, useMemo: fn => fn(), useEffect: fn => effects.push(fn) },
    "react-native": { TurboModuleRegistry: { get: () => ({}) } },
    "expo-router": { useRouter: () => ({ push: route => routes.push(route) }) },
    "expo-constants": { __esModule: true, default: { expoConfig: { extra: { oneSignalAppId: "test-app" } } } },
    "react-native-onesignal": sdk,
    "@/lib/notification-analytics": { createNotificationOpenTracker, requestNotificationPermission },
    "@/services/lifecycle-events": { setLifecycleJourneyEventSender: () => {}, trackLifecycleEvent: (name, properties) => events.push({ name, properties }) },
    "@/services/sharing": { ensureCloudUser: async () => ({ id: "private-user" }) },
  };
  const source = ts.transpileModule(readFileSync(new URL("../providers/one-signal-provider.tsx", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const exports = {};
  runInNewContext(source, { exports, __DEV__: false, process: { env: { EXPO_OS: "ios" } }, require: name => { assert.ok(name in modules, name); return modules[name]; } });
  const context = exports.OneSignalProvider({ children: null }).value;
  effects[0](); effects[1]();
  assert.equal(await context.requestPermission("onboarding"), true);
  const event = { notification: { notificationId: "private-notification", additionalData: { notificationType: "rating_reminder", gameId: 42, body: "private-body" } } };
  click(event); click(event);
  assert.equal(events.filter(e => e.name === "notification_opened").length, 1);
  assert.equal(events.find(e => e.name === "notification_permission_result").properties.source, "onboarding");
  assert.equal(routes[0].pathname, "/rating");
  assert.equal(routes[0].params.id, "42");
  assert.ok(!JSON.stringify(events).includes("private-"));
});
