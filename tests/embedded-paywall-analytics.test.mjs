import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as analytics from "../lib/commerce-analytics.ts";

const source = ts.transpileModule(readFileSync(new URL("../app/paywall.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;

function harness({ offering = { identifier: "default" }, pro = false, refreshError } = {}) {
  const events = [];
  const refs = [];
  let refIndex = 0;
  let effects = [];
  let completions = 0;
  const context = {
    currentOffering: offering, isConfigured: true, isLoading: false, isPro: pro, isSupported: true, isUsingTestStore: true,
    refresh: async () => { if (refreshError) throw refreshError; },
  };
  const modules = {
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "react": {
      useRef: value => refs[refIndex++] ?? (refs[refIndex - 1] = { current: value }),
      useState: value => [value, () => {}], useEffect: fn => effects.push(fn), useCallback: fn => fn,
    },
    "react-native": { ActivityIndicator: "ActivityIndicator", Text: "Text", View: "View", StyleSheet: { create: value => value } },
    "expo-router": { router: { replace: () => {} } },
    "expo-status-bar": { StatusBar: "StatusBar" }, "pressto": { PressableScale: "PressableScale" },
    "react-i18next": { useTranslation: () => ({ t: value => value }) }, "burnt": { toast: () => {} },
    "react-native-purchases-ui": { __esModule: true, default: { Paywall: "Paywall" } },
    "@/constants/theme": { colors: {}, theme: { spacing: {}, radius: {}, size: {} } },
    "@/hooks/use-revenuecat": { useRevenueCat: () => context },
    "@/lib/commerce-analytics": analytics,
    "@/lib/haptics": { appHaptics: new Proxy({}, { get: () => () => {} }) },
    "@/lib/revenuecat-config": { revenueCatConfig: { entitlementId: "pro" } },
    "@/providers/onboarding-provider": { useOnboarding: () => ({ completeOnboarding: async () => { completions++; } }) },
    "@/services/lifecycle-events": { trackLifecycleEvent: (name, properties = {}) => events.push({ name, properties: JSON.parse(JSON.stringify(properties)) }) },
  };
  const exports = {};
  runInNewContext(source, { exports, require: name => { assert.ok(name in modules, name); return modules[name]; }, console: { error: () => {} } });
  function render() {
    refIndex = 0;
    effects = [];
    const element = exports.default();
    effects.forEach(effect => effect());
    return element.props.children.find(child => child?.type === "Paywall")?.props;
  }
  return { context, events, render, completions: () => completions };
}

test("embedded native callbacks distinguish a cancelled attempt from eventual checkout success", async () => {
  const app = harness({ refreshError: { code: "2", message: "private refresh failure" } });
  const paywall = app.render();
  const pkg = { identifier: "$rc_monthly", product: { identifier: "pro.monthly" } };
  paywall.onPurchaseStarted({ packageBeingPurchased: pkg });
  paywall.onPurchaseCancelled();
  assert.equal(app.events.filter(event => event.name === "paywall_result").length, 0, "cancelling an attempt leaves the paywall open");
  paywall.onPurchaseStarted({ packageBeingPurchased: pkg });
  paywall.onPurchaseCompleted({ customerInfo: { entitlements: { active: { pro: {} } } } });
  await new Promise(setImmediate);
  paywall.onDismiss();
  await new Promise(setImmediate);
  assert.deepEqual(app.events.filter(event => event.name.startsWith("purchase_")).map(event => event.name), ["purchase_started", "purchase_cancelled", "purchase_started", "purchase_completed"]);
  assert.deepEqual(app.events.filter(event => event.name === "paywall_result").map(event => event.properties.outcome), ["purchased"]);
  assert.equal(app.events.find(event => event.name === "purchase_completed").properties.product_id, "pro.monthly");
  assert.equal(app.events.filter(event => event.name === "billing_refresh_failed").length, 1);
  assert.equal(app.completions(), 1);
  assert.ok(!JSON.stringify(app.events).includes("private refresh failure"));
});

test("embedded restore success without Pro is observable without fabricating an unlock", async () => {
  const app = harness();
  const paywall = app.render();
  paywall.onRestoreStarted();
  paywall.onRestoreError({ error: { code: "2", message: "private receipt" } });
  paywall.onRestoreStarted();
  paywall.onRestoreCompleted({ customerInfo: { entitlements: { active: {} } } });
  await new Promise(setImmediate);
  assert.deepEqual(app.events.filter(event => event.name.startsWith("restore_")).map(event => event.name), ["restore_started", "restore_failed", "restore_started", "restore_completed"]);
  assert.equal(app.events.find(event => event.name === "restore_completed").properties.has_pro, false);
  assert.equal(app.events.find(event => event.name === "paywall_result").properties.has_pro, false);
  assert.equal(app.events.filter(event => event.name === "purchase_completed").length, 0);
});

test("embedded fallback recovery records the offering only once it can be presented", () => {
  const app = harness({ offering: null });
  assert.equal(app.render(), undefined);
  app.render();
  assert.equal(app.events.filter(event => event.name === "paywall_requested").length, 1);
  assert.equal(app.events.filter(event => event.name === "paywall_unavailable").length, 1);
  assert.equal(app.events.filter(event => event.name === "paywall_presented").length, 0);
  app.context.currentOffering = { identifier: "recovered_offering" };
  const paywall = app.render();
  paywall.onDismiss();
  assert.equal(app.events.find(event => event.name === "paywall_presented").properties.offering_id, "recovered_offering");
  assert.equal(app.events.find(event => event.name === "paywall_result").properties.offering_id, "recovered_offering");
});

test("already Pro onboarding skips the embedded paywall without recording a view", async () => {
  const app = harness({ pro: true });
  assert.equal(app.render(), undefined);
  await new Promise(setImmediate);
  assert.deepEqual(app.events.map(event => event.name), ["paywall_requested", "paywall_result"]);
  assert.equal(app.events.at(-1).properties.outcome, "not_presented");
  assert.equal(app.events.at(-1).properties.was_presented, false);
  assert.equal(app.completions(), 1);
});
