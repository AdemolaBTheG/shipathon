import assert from "node:assert/strict";
import test from "node:test";
import { createHapticPolicy } from "../lib/haptic-policy.ts";
import { hapticPatterns } from "../lib/haptic-patterns.ts";

test("rich outcome patterns fall back to a single cue under reduced motion", () => {
  const policy = createHapticPolicy();
  const calls = [];
  policy.register(name => { calls.push(name); return true; });
  const feedback = { pattern: "completed", preset: () => calls.push("simple") };
  policy.play(feedback);
  policy.configure({ active: true, reduced: true });
  policy.play(feedback);
  assert.deepEqual(calls, ["completed", "simple"]);
});

test("background completion is silent and returning to foreground restores feedback", () => {
  const policy = createHapticPolicy();
  let calls = 0;
  const feedback = { preset: () => calls++ };
  policy.configure({ active: false, reduced: false });
  policy.play(feedback);
  assert.equal(calls, 0);
  policy.configure({ active: true, reduced: false });
  policy.play(feedback);
  assert.equal(calls, 1);
});

test("unparsed or unmounted patterns fall back without replaying feedback later", () => {
  const policy = createHapticPolicy();
  const calls = [];
  const cleanup = policy.register(() => false);
  const feedback = { pattern: "rated", preset: () => calls.push("preset") };
  policy.play(feedback);
  cleanup();
  policy.play(feedback);
  const removeNew = policy.register(() => { calls.push("pattern"); return true; });
  cleanup(); // Stale cleanup must not remove the current registration.
  policy.play(feedback);
  removeNew();
  assert.deepEqual(calls, ["preset", "preset", "pattern"]);
});

test("an interrupted or unsupported haptic engine cannot reject a successful workflow", () => {
  const policy = createHapticPolicy();
  policy.register(() => { throw Error("engine stopped"); });
  assert.doesNotThrow(() => policy.play({ pattern: "shared", preset: () => {} }));
  assert.doesNotThrow(() => policy.play({ preset: () => { throw Error("no haptic hardware"); } }));
});

test("every custom phrase is finite, low intensity and valid for Pulsar", () => {
  for (const [name, pattern] of Object.entries(hapticPatterns)) {
    assert.ok(pattern.discretePattern.length >= 2, name);
    let previous = -1;
    for (const { time, amplitude, frequency } of pattern.discretePattern) {
      assert.ok(Number.isFinite(time) && time > previous && time < 400, name);
      assert.ok(amplitude > 0 && amplitude <= 0.5, name);
      assert.ok(frequency >= 0 && frequency <= 1, name);
      previous = time;
    }
    assert.deepEqual(pattern.continuousPattern, { amplitude: [], frequency: [] });
  }
});

test("already-reported billing failures keep their message and cause", async () => {
  const { HapticFeedbackError, hasHapticFeedbackPlayed } = await import("../lib/haptic-error.ts");
  const original = new Error("Purchase unavailable");
  const reported = new HapticFeedbackError(original);
  assert.equal(reported.message, original.message);
  assert.equal(reported.cause, original);
  assert.equal(hasHapticFeedbackPlayed(reported), true);
  assert.equal(hasHapticFeedbackPlayed(original), false);
  assert.equal(hasHapticFeedbackPlayed(null), false);
});

test("Pulsar adapter does not load enforcing native package without the module", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const ts = (await import("typescript")).default;
  const source = ts.transpileModule(readFileSync(new URL("../lib/pulsar.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  for (const platform of ["web", "ios", "android"]) {
    const exports = {};
    runInNewContext(source, { exports, require: name => {
      assert.equal(name, "react-native", "must not import getEnforcing package without engine");
      return { Platform: { OS: platform }, TurboModuleRegistry: { get: () => null } };
    }});
    assert.equal(exports.hasPulsar, false);
    assert.doesNotThrow(() => exports.Presets.latch());
    assert.doesNotThrow(() => exports.useRealtimeComposer().set(0.2, 0.4, true));
    assert.equal(exports.usePatternComposer().isParsed(), false);
  }
});
