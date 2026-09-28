import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as analytics from "../lib/commerce-analytics.ts";
import { BacklogSaveCancelledError, createBacklogSaveGate } from "../lib/backlog-save-limit.ts";
import { HapticFeedbackError } from "../lib/haptic-error.ts";

test("paywall attribution accepts identifiers and bounded counts, never arbitrary private context", () => {
  assert.deepEqual(analytics.paywallContextProperties({ source: "library", trigger: "library_limit", library_count: 10, free_limit: 10, game_id: 123, email: "secret@example.com" }), {
    source: "library", trigger: "library_limit", library_count: 10, free_limit: 10, game_id: 123,
  });
  assert.deepEqual(analytics.paywallContextProperties({ source: "https://example.com/?token=secret", trigger: "secret@example.com", library_count: NaN, free_limit: -1, game_id: Infinity }), {});
  assert.deepEqual(analytics.commerceErrorProperties({ code: "secret@example.com", message: "private billing details" }), { error_code: "unknown" });
  assert.deepEqual(analytics.commerceErrorProperties({ code: "7", message: "private billing details" }), { error_code: "7" });
  assert.deepEqual(analytics.purchasePackageProperties({ identifier: "$rc_monthly", product: { identifier: "pro.monthly", price: 9.99, currencyCode: "USD" } }), { package_id: "$rc_monthly", product_id: "pro.monthly" });
});

test("native paywall results distinguish confirmed display, skipped display, and unknown error state", () => {
  for (const [result, wasPresented] of [["PURCHASED", true], ["RESTORED", true], ["CANCELLED", true], ["NOT_PRESENTED", false], ["ERROR", null]]) {
    const events = [];
    let now = 10;
    const session = analytics.createPaywallAnalyticsSession((name, properties) => events.push({ name, properties }), { source: "library" }, () => now);
    now = 35;
    session.nativeResult(result);
    session.nativeResult(result);
    session.failed({ code: "99", message: "a later refresh must not rewrite the checkout" });
    assert.deepEqual(events.map(event => event.name), wasPresented ? ["paywall_requested", "paywall_presented", "paywall_result"] : ["paywall_requested", "paywall_result"]);
    assert.equal(events.at(-1).properties.was_presented, wasPresented);
    assert.equal(events.at(-1).properties.outcome, result.toLowerCase());
    assert.equal(events.at(-1).properties.duration_ms, 25);
  }
});

test("embedded purchase followed by dismissal produces one successful paywall result", () => {
  const events = [];
  const session = analytics.createPaywallAnalyticsSession((name, properties) => events.push({ name, properties }), { source: "onboarding" });
  session.presented("embedded_mount");
  session.presented("embedded_mount");
  session.finish("purchased", true, { has_pro: true });
  session.finish("cancelled", true);
  assert.equal(events.filter(event => event.name === "paywall_presented").length, 1);
  assert.deepEqual(events.filter(event => event.name === "paywall_result").map(event => event.properties.outcome), ["purchased"]);
});

const source = ts.transpileModule(readFileSync(new URL("../providers/revenuecat-provider.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;

function providerHarness({ result = "CANCELLED", pro = false, proAfterPaywall, purchaseError, restoreError, paywallError, refreshError, offeringsError, identificationError, cloudError, apiKey = "test_store", customerCenterError, customerCenterActions = () => {} } = {}) {
  const events = [];
  const effects = [];
  let info = { entitlements: { active: pro ? { pro: {} } : {} } };
  const offering = { identifier: "default", availablePackages: [] };
  const states = [info, offering, null, true, false, [], false];
  let stateIndex = 0;
  let authorization;
  let presentCalls = 0;
  const purchases = {
    purchasePackage: async () => { if (purchaseError) throw purchaseError; return { customerInfo: info }; },
    restorePurchases: async () => { if (restoreError) throw restoreError; return info; },
    getCustomerInfo: async () => { if (refreshError && presentCalls > 0) throw refreshError; return info; },
    getOfferings: async () => { if (offeringsError) throw offeringsError; return { current: offering }; },
    logIn: async () => { if (identificationError) throw identificationError; return { customerInfo: info }; },
    setLogLevel: async () => {}, configure: () => {},
    addCustomerInfoUpdateListener: () => {}, removeCustomerInfoUpdateListener: () => {},
  };
  async function presentNativePaywall() {
    presentCalls++;
    if (paywallError) throw paywallError;
    if (proAfterPaywall !== undefined) info = { entitlements: { active: proAfterPaywall ? { pro: {} } : {} } };
    return result;
  }
  const ui = {
    presentPaywall: presentNativePaywall,
    presentPaywallIfNeeded: presentNativePaywall,
    presentCustomerCenter: async ({ callbacks }) => {
      if (customerCenterError) throw customerCenterError;
      customerCenterActions(callbacks, info);
    },
  };
  const exports = {};
  const modules = {
    "react/jsx-runtime": { jsx: (_type, props) => props },
    "react": { createContext: () => ({ Provider: "Provider" }), useState: () => { const index = stateIndex++; return [states[index], value => { states[index] = value; }]; }, useEffect: fn => effects.push(fn), useEffectEvent: fn => fn },
    "react-native": { Platform: { OS: "ios" } },
    "react-native-purchases": { __esModule: true, default: purchases, LOG_LEVEL: {}, REFUND_REQUEST_STATUS: { SUCCESS: 0, USER_CANCELLED: 1, ERROR: 2 } },
    "react-native-purchases-ui": { __esModule: true, default: ui, PAYWALL_RESULT: Object.fromEntries(["PURCHASED", "RESTORED", "CANCELLED", "NOT_PRESENTED", "ERROR"].map(value => [value, value])) },
    "@/lib/backlog-save-limit": { registerBacklogProAccess: handler => { authorization = handler; return () => {}; } },
    "@/lib/commerce-analytics": analytics,
    "@/lib/haptics": { appHaptics: new Proxy({}, { get: () => () => {} }) },
    "@/lib/haptic-error": { HapticFeedbackError },
    "@/lib/revenuecat-config": { getRevenueCatApiKey: () => apiKey, isTestStoreApiKey: value => value?.startsWith("test_") ?? false, revenueCatConfig: { entitlementId: "pro", packageIds: { monthly: "monthly", yearly: "yearly", lifetime: "lifetime" } } },
    "@/services/sharing": { ensureCloudUser: async () => { if (cloudError) throw cloudError; return { id: "private-user-id" }; } },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties = {}) => events.push({ name, properties: JSON.parse(JSON.stringify(properties)) }) },
  };
  // This harness renders an already-configured provider; native setup is outside
  // the user workflows under test, so match its module-level initialized state.
  runInNewContext(`${source}\nhasConfiguredPurchases = true;`, { exports, require: name => { assert.ok(name in modules, name); return modules[name]; }, __DEV__: false });
  const context = exports.RevenueCatProvider({ children: null }).value;
  effects[0](); // Install the access gate without starting native setup in this harness.
  return { context, events, states, runSetup: async () => { effects[1](); await new Promise(setImmediate); }, authorize: (...args) => authorization(...args), presentCalls: () => presentCalls };
}

test("purchase cancellation is observable without reporting an error or successful purchase", async () => {
  const cancelled = { userCancelled: true, code: "1", message: "private store details" };
  const harness = providerHarness({ purchaseError: cancelled });
  await assert.rejects(harness.context.purchasePackage({ identifier: "monthly", product: { identifier: "pro.monthly" } }, { source: "settings" }), error => error === cancelled);
  assert.deepEqual(harness.events.map(event => event.name), ["purchase_started", "purchase_cancelled"]);
  assert.equal(harness.events[1].properties.source, "settings");
  assert.ok(!JSON.stringify(harness.events).includes("private store details"));
});

test("completed paywall purchase retains its outcome when the subsequent customer refresh fails", async () => {
  const harness = providerHarness({ result: "PURCHASED", refreshError: { code: "10", message: "network auth token" } });
  assert.equal(await harness.context.presentPaywallIfNeeded({ source: "library", trigger: "library_limit" }), "PURCHASED");
  assert.deepEqual(harness.events.map(event => event.name), ["paywall_requested", "paywall_presented", "paywall_result", "purchase_completed", "billing_refresh_failed"]);
  assert.equal(harness.events[2].properties.outcome, "purchased");
  assert.ok(!JSON.stringify(harness.events).includes("network auth token"));
});

test("purchase or restore resumes the pending eleventh save after entitlement verification even if offerings refresh fails", async () => {
  for (const result of ["PURCHASED", "RESTORED"]) {
    for (const offeringsError of [undefined, new Error("offerings unavailable")]) {
      const harness = providerHarness({ result, proAfterPaywall: true, offeringsError });
      let writes = 0;
      const run = createBacklogSaveGate();
      assert.equal(await run(async () => ({ count: 10, alreadySaved: false, game_id: 321 }), async () => ++writes, harness.authorize), 1);
      assert.equal(writes, 1);
      assert.equal(harness.presentCalls(), 1);
      assert.equal(harness.events.at(-1).properties.outcome, "authorized");
      assert.equal(harness.events.filter(event => event.name === "billing_refresh_failed").length, offeringsError ? 1 : 0);
      assert.equal(harness.events.filter(event => event.name === (result === "PURCHASED" ? "purchase_completed" : "restore_completed")).length, 1);
      assert.ok(!harness.events.some(event => event.name === "purchase_failed" || event.name === "restore_failed"));
    }
  }
});

test("successful native transactions without Pro entitlement cannot save past the limit after a refresh failure", async () => {
  for (const result of ["PURCHASED", "RESTORED"]) {
    const harness = providerHarness({ result, proAfterPaywall: false, offeringsError: new Error("offerings unavailable") });
    let writes = 0;
    await assert.rejects(createBacklogSaveGate()(async () => ({ count: 10, alreadySaved: false }), async () => ++writes, harness.authorize), BacklogSaveCancelledError);
    assert.equal(writes, 0);
    assert.equal(harness.events.at(-1).properties.outcome, "no_entitlement");
    assert.equal(harness.events.at(-1).properties.authorized, false);
  }
});

test("an unavailable entitlement check still blocks the pending save after a successful transaction", async () => {
  for (const result of ["PURCHASED", "RESTORED"]) {
    const harness = providerHarness({ result, proAfterPaywall: true, refreshError: new Error("customer info unavailable") });
    let writes = 0;
    await assert.rejects(createBacklogSaveGate()(async () => ({ count: 10, alreadySaved: false }), async () => ++writes, harness.authorize), /customer info unavailable/);
    assert.equal(writes, 0);
    assert.equal(harness.events.at(-1).properties.outcome, "error");
    assert.equal(harness.events.at(-1).properties.authorized, false);
  }
});

test("refresh failures after cancelled, skipped, or errored paywalls still block insertion", async () => {
  for (const result of ["CANCELLED", "NOT_PRESENTED", "ERROR"]) {
    const harness = providerHarness({ result, offeringsError: new Error("offerings unavailable") });
    let writes = 0;
    await assert.rejects(createBacklogSaveGate()(async () => ({ count: 10, alreadySaved: false }), async () => ++writes, harness.authorize));
    assert.equal(writes, 0);
    assert.equal(harness.events.at(-1).properties.authorized, false);
    assert.ok(!harness.events.some(event => event.name === "purchase_completed" || event.name === "restore_completed"));
  }
});

test("an eleventh-game cancellation records the gate and native paywall once with exact cap context", async () => {
  const harness = providerHarness();
  assert.equal(await harness.authorize({ library_count: 10, free_limit: 10, game_id: 321 }), false);
  assert.deepEqual(harness.events.map(event => event.name), ["library_limit_reached", "paywall_requested", "paywall_presented", "paywall_result", "library_limit_resolved"]);
  assert.equal(harness.events.at(-1).properties.outcome, "cancelled");
  assert.equal(harness.events.at(-1).properties.game_id, 321);
  assert.equal(harness.presentCalls(), 1);
});

test("existing Pro users bypass the free-limit funnel and restore without entitlement stays blocked", async () => {
  const pro = providerHarness({ pro: true });
  assert.equal(await pro.authorize({ library_count: 30, free_limit: 10 }), true);
  assert.equal(pro.presentCalls(), 0);
  assert.deepEqual(pro.events, []);
  const free = providerHarness({ result: "RESTORED" });
  assert.equal(await free.authorize({ library_count: 10, free_limit: 10 }), false);
  assert.equal(free.events.at(-1).properties.outcome, "no_entitlement");
});

test("a native cancellation exception remains a cancelled gate result, not a billing failure", async () => {
  const harness = providerHarness({ paywallError: { userCancelled: true, code: "1" } });
  assert.equal(await harness.authorize({ library_count: 10, free_limit: 10 }), false);
  assert.deepEqual(harness.events.map(event => event.name), ["library_limit_reached", "paywall_requested", "paywall_result", "library_limit_resolved"]);
  assert.equal(harness.events.at(-1).properties.outcome, "cancelled");
  assert.equal(harness.events[2].properties.was_presented, null, "exception does not establish native display");
});

test("a verified membership refresh is retained when only offerings fail", async () => {
  const harness = providerHarness({ result: "PURCHASED", proAfterPaywall: true, offeringsError: new Error("offerings unavailable") });
  await harness.context.presentPaywall();
  assert.ok(harness.states[0].entitlements.active.pro, "membership must update independently of offerings");
  assert.equal(harness.events.filter(event => event.name === "purchase_completed").length, 1);
});

test("billing setup and identification expose failures without identifiers or raw errors", async () => {
  const success = providerHarness();
  await success.runSetup();
  assert.deepEqual(success.events.map(event => event.name), ["billing_setup_started", "billing_setup_completed", "billing_identification_started", "billing_identification_completed"]);
  assert.equal(success.events.at(-1).properties.is_test_store, true, "setup identification must use the configured store, not pre-render state");
  assert.ok(!JSON.stringify(success.events).includes("private-user-id"));

  const missingConfig = providerHarness({ apiKey: null });
  await missingConfig.runSetup();
  assert.deepEqual(missingConfig.events.map(event => event.name), ["billing_setup_started", "billing_setup_failed"]);

  const noCloudUser = providerHarness({ cloudError: { code: "AUTH_ERROR", message: "secret@example.com" } });
  await noCloudUser.runSetup();
  assert.deepEqual(noCloudUser.events.map(event => event.name), ["billing_setup_started", "billing_setup_completed", "billing_identity_unavailable"]);

  const failedIdentity = providerHarness({ identificationError: { code: "7", message: "private billing identity" } });
  await failedIdentity.runSetup();
  assert.deepEqual(failedIdentity.events.map(event => event.name), ["billing_setup_started", "billing_setup_completed", "billing_identification_started", "billing_identification_failed"]);
  assert.ok(!JSON.stringify([...noCloudUser.events, ...failedIdentity.events]).includes("private billing identity"));
});

test("direct restores distinguish cancellation, failure, and success without entitlement", async () => {
  for (const [restoreError, outcome] of [[{ userCancelled: true, code: "1" }, "restore_cancelled"], [{ code: "2" }, "restore_failed"], [undefined, "restore_completed"]]) {
    const harness = providerHarness({ restoreError });
    if (restoreError) await assert.rejects(harness.context.restorePurchases({ source: "settings" }));
    else await harness.context.restorePurchases({ source: "settings" });
    assert.deepEqual(harness.events.map(event => event.name), ["restore_started", outcome]);
    if (!restoreError) assert.equal(harness.events.at(-1).properties.has_pro, false);
  }
});

test("customer-center restores and refunds have truthful bounded outcomes", async () => {
  const harness = providerHarness({ customerCenterActions: (callbacks, info) => {
    callbacks.onRestoreStarted();
    callbacks.onRestoreFailed({ error: { userCancelled: true, code: "1", message: "private store details" } });
    callbacks.onRestoreStarted();
    callbacks.onRestoreCompleted({ customerInfo: info });
    callbacks.onManagementOptionSelected({ option: "custom_url", url: "https://example.com/?token=private" });
    for (const status of [0, 1, 2]) {
      callbacks.onRefundRequestStarted({ productIdentifier: "pro.monthly" });
      callbacks.onRefundRequestCompleted({ productIdentifier: "pro.monthly", refundRequestStatus: status });
    }
  } });
  await harness.context.presentCustomerCenter({ source: "settings" });
  assert.equal(harness.events[0].name, "customer_center_requested");
  assert.equal(harness.events.at(-1).name, "customer_center_closed");
  assert.equal(harness.events.filter(event => event.name === "restore_cancelled").length, 1);
  assert.equal(harness.events.filter(event => event.name === "restore_failed").length, 0);
  assert.equal(harness.events.find(event => event.name === "restore_completed").properties.has_pro, false);
  assert.deepEqual(harness.events.filter(event => event.name === "refund_result").map(event => event.properties.outcome), ["submitted", "cancelled", "error"]);
  assert.ok(!JSON.stringify(harness.events).includes("private"));
});

test("customer-center presentation failure and later refresh failure stay separate", async () => {
  const presentation = providerHarness({ customerCenterError: { code: "2", message: "private billing" } });
  await assert.rejects(presentation.context.presentCustomerCenter());
  assert.deepEqual(presentation.events.map(event => event.name), ["customer_center_requested", "customer_center_failed"]);
  const refresh = providerHarness({ offeringsError: new Error("offline") });
  await assert.rejects(refresh.context.presentCustomerCenter());
  assert.deepEqual(refresh.events.map(event => event.name), ["customer_center_requested", "customer_center_closed", "billing_refresh_failed"]);
});

test("an embedded paywall that recovers an offering attributes the actual presentation and outcome", () => {
  const events = [];
  const session = analytics.createPaywallAnalyticsSession((name, properties) => events.push({ name, properties }), { source: "onboarding" });
  session.presented("embedded_mount", { offering_id: "recovered_offering" });
  session.finish("purchased", true, { has_pro: true });
  assert.equal(events[0].properties.offering_id, undefined, "a requested offering is not invented while loading fails");
  assert.equal(events[1].properties.offering_id, "recovered_offering");
  assert.equal(events[2].properties.offering_id, "recovered_offering");
});
