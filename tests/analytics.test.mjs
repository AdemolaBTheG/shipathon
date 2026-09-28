import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { sanitizeEventProperties, analyticsRouteProperties, analyticsScreen } from "../lib/analytics-properties.ts";
import { BacklogSaveCancelledError, createBacklogSaveGate } from "../lib/backlog-save-limit.ts";

function load(file, dependencies, globals = {}) {
  const source = ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(source, { exports, __DEV__: false, process: { env: {} }, console, ...globals, require: name => {
    if (!(name in dependencies)) throw Error(`Unexpected runtime dependency: ${name}`);
    return dependencies[name];
  }});
  return exports;
}

test("event properties omit private content, URLs, invalid numbers and undefined while retaining useful values", () => {
  assert.deepEqual(sanitizeEventProperties({
    query: "private search", notes: "private note", invite_token: "secret", error_message: "private body",
    source_url: "https://example.com/private", source: "https://example.com/token", access_token: "secret",
    search_length: 9, result_count: 0, has_rating: false, rating: null, missing: undefined,
    infinity: Infinity, nan: NaN, game_name: "Portal", source_platform: "youtube",
  }), { search_length: 9, result_count: 0, has_rating: false, rating: null, game_name: "Portal", source_platform: "youtube" });
});

test("screen names use route templates and distinguish tab roots without dynamic tokens", () => {
  assert.equal(analyticsScreen(["invite", "[token]"]).name, "/invite/[token]");
  assert.notEqual(analyticsScreen(["(tabs)", "(home)"]).name, analyticsScreen(["(tabs)", "(backlog)"]).name);
  assert.equal(analyticsScreen(["(onboarding)"]).onboardingStep, "welcome");
  assert.equal(analyticsScreen(["(onboarding)", "rating", "[id]"]).onboardingStep, "rating");
});

test("route attribution accepts only valid game IDs and known widget destinations", () => {
  assert.deepEqual(analyticsRouteProperties(["progress"], { id: "42", source: "widget" }), { game_id: 42, widget: "playing_now" });
  assert.deepEqual(analyticsRouteProperties(["game", "[id]"], { id: "42", source: "widget-tonights-pick" }), { game_id: 42, widget: "tonights_pick" });
  assert.deepEqual(analyticsRouteProperties(["add"], { source: "widget", url: "https://private.test/token" }), { widget: "quick_save" });
  assert.deepEqual(analyticsRouteProperties(["invite", "[token]"], { token: "secret", id: "42", source: "widget" }), {});
  assert.deepEqual(analyticsRouteProperties(["progress"], { id: "42secret", source: "https://private.test" }), {});
  assert.deepEqual(analyticsRouteProperties(["progress"], { id: "9007199254740992" }), {});
});

test("app analytics tracks meaningful route changes once and keeps unavailable membership unknown", () => {
  let route = { path: "/progress", segments: ["progress"], params: { id: "42", source: "widget", secret: "private-value" } };
  let billing = { customerInfo: null, isConfigured: false, isLoading: false, isPro: false, isUsingTestStore: false };
  let refIndex = 0, effectIndex = 0;
  const refs = [], deps = [], pending = [], screens = [], registrations = [], events = [];
  const { AppAnalyticsManager } = load("../components/app-analytics-manager.tsx", {
    "react": {
      useRef: value => refs[refIndex++] ??= { current: value },
      useEffect: (fn, next) => {
        const index = effectIndex++;
        if (!deps[index] || next.some((value, i) => value !== deps[index][i])) pending.push(fn);
        deps[index] = next;
      },
    },
    "expo-router": { usePathname: () => route.path, useSegments: () => route.segments, useGlobalSearchParams: () => route.params },
    "@/hooks/use-revenuecat": { useRevenueCat: () => billing },
    "@/providers/onboarding-provider": { useOnboarding: () => ({ state: { onboardingCompletedAt: "completed" } }) },
    "@/lib/analytics-properties": { analyticsScreen, analyticsRouteProperties },
    "@/lib/posthog": { posthog: { register: props => registrations.push(props), screen: async (name, props) => screens.push({ name, props }) } },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties) => events.push({ name, properties }) },
  });
  const render = () => { refIndex = 0; effectIndex = 0; AppAnalyticsManager(); for (const fn of pending.splice(0)) fn(); };
  render(); render();
  assert.equal(screens.length, 1);
  assert.equal(events.filter(e => e.name === "widget_opened").length, 1);
  assert.equal(registrations[0].membership, "unknown");
  billing = { ...billing, customerInfo: {}, isConfigured: true };
  render();
  assert.equal(registrations.at(-1).membership, "free");
  assert.equal(screens.length, 1, "entitlement refresh cannot create a second screen view");
  route = { ...route, params: { ...route.params, id: "43" } };
  render();
  assert.equal(screens.length, 2, "a new game in the same progress route is a new view");
  route = { path: "/invite/private-token", segments: ["invite", "[token]"], params: { token: "private-token" } };
  render();
  assert.equal(screens.at(-1).name, "/invite/[token]");
  assert.ok(!JSON.stringify({ screens, registrations, events }).includes("private-"));
});

test("shared lifecycle transport captures once, isolates analytics failure and flushes only journey events", () => {
  const captured = [], journey = [];
  const mod = load("../services/lifecycle-events.ts", {
    "@/lib/posthog": { posthog: { capture: (name, props) => { captured.push({ name, props }); if (name === "failure") throw Error("offline"); } } },
    "@/lib/analytics-properties": { sanitizeEventProperties },
  });
  mod.trackLifecycleEvent("screen_action", { source_url: "https://example.com/secret", count: 0 });
  assert.doesNotThrow(() => mod.trackLifecycleEvent("failure", { value: false }, { journey: true }));
  mod.setLifecycleJourneyEventSender((name, props) => journey.push({ name, props }));
  assert.equal(captured.length, 2);
  assert.equal(captured[0].props.analytics_version, 2);
  assert.equal(captured[0].props.source_url, undefined);
  assert.equal(journey.length, 1);
  assert.equal(journey[0].name, "failure");
});

function repository({ reads, failWrite = false, failBadges = false }) {
  const events = [], writes = [];
  const backlogItems = { gameId: "gameId", rating: "rating", status: "status", progressCurrent: "progressCurrent", progressTotal: "progressTotal" };
  const games = { igdbId: "igdbId", name: "name" };
  function query(result) {
    const q = { then: (yes, no) => Promise.resolve().then(result).then(yes, no) };
    for (const method of ["from", "where", "innerJoin", "orderBy", "limit", "returning"]) q[method] = () => q;
    return q;
  }
  const db = {
    select: () => query(() => { assert.ok(reads.length, "all reads should be expected"); return reads.shift(); }),
    insert: table => ({ values: values => {
      const write = () => { if (failWrite) throw Error("write failed"); writes.push({ table, values }); return []; };
      return { onConflictDoUpdate: () => query(write), onConflictDoNothing: () => query(write) };
    } }),
    update: table => ({ set: values => query(() => { if (failWrite) throw Error("write failed"); writes.push({ table, values }); return [{ ...values }]; }) }),
  };
  const mod = load("../db/repository.ts", {
    "@/lib/backlog-save-limit": { BacklogSaveCancelledError, createBacklogSaveGate }, "expo-crypto": { randomUUID: () => "test-id" },
    "drizzle-orm": { desc: x => x, eq: () => true }, "@/lib/rating": { normalizeRating: x => x },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties) => events.push({ name, properties }) },
    "@/services/widget-sync": { requestWidgetSync: async () => {} },
    "./badges": { syncBadgeUnlocks: async () => { if (failBadges) throw Error("badge failure"); return []; } },
    "./client": { db }, "./schema": { backlogItems, games },
  });
  return { ...mod, events, writes };
}
const game = { id: 7, name: "Portal", slug: "portal", summary: null, releaseDate: null, coverUrl: null, platforms: [], genres: [], gameModes: [] };

test("canonical save emits once after persistence and retains source when secondary badge sync fails", async () => {
  const r = repository({ reads: [[], []], failBadges: true });
  await r.saveGameToBacklog(game, { analyticsSource: "search" });
  assert.equal(r.writes.length, 2);
  const added = r.events.filter(e => e.name === "game_added");
  assert.equal(added.length, 1);
  assert.equal(added[0].properties.entry_point, "search");
  assert.equal(r.events.filter(e => e.name === "badge_sync_failed").length, 1);
});

test("failed saves and repeated existing saves cannot inflate game_added", async () => {
  const failed = repository({ reads: [[], []], failWrite: true });
  await assert.rejects(failed.saveGameToBacklog(game));
  assert.deepEqual(failed.events.map(e => e.name), ["game_save_requested", "game_save_failed"]);
  const existing = repository({ reads: [[{ gameId: 7 }], [{ status: "want-to-play", rating: null }]] });
  await existing.saveGameToBacklog(game);
  assert.deepEqual(existing.events.map(e => e.name), ["game_save_requested"]);
});

test("completion has one canonical event and unchanged ratings/progress remain silent", async () => {
  const completed = repository({ reads: [{ name: "Portal", status: "playing", rating: null, progressTotal: 100 }].map(x => [x]) });
  await completed.updateBacklogStatus(7, "completed");
  assert.equal(completed.events.filter(e => e.name === "game_completed").length, 1);
  const rating = repository({ reads: [[{ name: "Portal", rating: 4 }]] });
  await rating.updateBacklogRating(7, 4);
  assert.equal(rating.events.length, 0);
  const progress = repository({ reads: [[{ name: "Portal", status: "playing", progressCurrent: 50, progressTotal: 100 }]] });
  await progress.updateBacklogProgress(7, 50, 100);
  assert.equal(progress.events.length, 0);
});

test("SDK lifecycle and nested properties cannot bypass deep-link redaction", async () => {
  const { redactAnalyticsData } = await import("../lib/analytics-properties.ts");
  assert.deepEqual(redactAnalyticsData({
    url: "joylogue://invite/private-token", $current_url: "https://app.test/invite/private-token",
    $session_id: "session", $app_version: "1.0", nested: { invite_token: "private", value: "joylogue://invite/private", count: 2 },
    labels: ["safe", "https://private.test/secret"],
  }), { $session_id: "session", $app_version: "1.0", nested: { count: 2 }, labels: ["safe"] });
});

test("the configured PostHog client applies redaction to automatic lifecycle events", async () => {
  const { redactAnalyticsData } = await import("../lib/analytics-properties.ts");
  let options;
  load("../lib/posthog.ts", {
    "./analytics-properties": { redactAnalyticsData },
    "expo-constants": { __esModule: true, default: { expoConfig: { extra: { posthog: { projectToken: "test-only-token" } } } } },
    "posthog-react-native": { __esModule: true, default: class { constructor(_token, config) { options = config; } } },
  });
  const filtered = options.before_send({ event: "Application Opened", properties: { url: "joylogue://invite/private", $app_version: "1.0" } });
  assert.equal(filtered.event, "Application Opened");
  assert.equal(filtered.properties.url, undefined);
  assert.equal(filtered.properties.$app_version, "1.0");
  assert.equal(filtered.properties.analytics_version, 2);
  assert.equal(filtered.properties.app_environment, "production");
  assert.equal(options.before_send(null), null);
});
