import { hasHapticFeedbackPlayed } from "./haptic-error";
import { createHapticPolicy } from "./haptic-policy";
import { Presets, Settings } from "./pulsar";

export const hapticPolicy = createHapticPolicy();
let didPreload = false;
export function preloadAppHaptics() {
  if (didPreload) return;
  try {
    Settings.preloadPresets(["Pip", "Nudge", "Latch", "Sweep", "Rebound", "Snap", "Peck", "Flick"]);
    didPreload = true;
  } catch { /* Native haptics are optional. */ }
}
const cue = (preset: () => void, pattern?: Parameters<typeof hapticPolicy.play>[0]["pattern"]) =>
  () => hapticPolicy.play({ preset, pattern });

export const appHaptics = {
  add: cue(Presets.latch),
  saved: cue(Presets.latch),
  back: cue(Presets.System.selection),
  confirm: cue(Presets.latch),
  selection: cue(Presets.System.selection),
  error(error?: unknown) {
    if (!hasHapticFeedbackPlayed(error)) hapticPolicy.play({ preset: Presets.System.notificationError });
  },
  focus: cue(Presets.pip),
  menuOpen: cue(Presets.pip),
  menuSelect: cue(Presets.System.selection),
  navigate: cue(Presets.System.selection),
  paywall: cue(Presets.pip),
  primary: cue(Presets.nudge),
  shuffle: cue(Presets.sweep),
  start: cue(Presets.rebound),
  success: cue(Presets.System.notificationSuccess),
  warning: cue(Presets.System.notificationWarning),
  completed: cue(Presets.System.notificationSuccess, "completed"),
  rated: cue(Presets.snap, "rated"),
  progressSaved: cue(Presets.latch),
  removed: cue(Presets.System.impactMedium),
  dismissed: cue(Presets.flick),
  advance: cue(Presets.snap),
  shared: cue(Presets.System.notificationSuccess, "shared"),
  copied: cue(Presets.peck),
  purchased: cue(Presets.System.notificationSuccess, "purchased"),
  restored: cue(Presets.latch),
  resolveStart: cue(Presets.sweep),
  resolveMatch: cue(Presets.System.notificationSuccess, "resolveMatch"),
  resolveEmpty: cue(Presets.nudge),
  badge: cue(Presets.rebound, "badge"),
  stop() {
    try { Settings.stopHaptics(); } catch { /* Optional native engine. */ }
  },
};
