import { Platform, TurboModuleRegistry } from "react-native";
import type * as Pulsar from "react-native-pulsar";

// Pulsar's package uses getEnforcing at import time. Web and Expo Go must still
// render the app when the optional native engine isn't in the binary.
export const hasPulsar = Platform.OS !== "web" && Boolean(TurboModuleRegistry.get("RNPulsar"));
// Conditional loading is required: static imports enforce the missing TurboModule.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const native: typeof Pulsar | null = hasPulsar ? require("react-native-pulsar") : null;
const noop = () => { "worklet"; };
const inactive = () => { "worklet"; return false; };

export const Presets = {
  pip: native?.Presets.pip ?? noop,
  nudge: native?.Presets.nudge ?? noop,
  latch: native?.Presets.latch ?? noop,
  sweep: native?.Presets.sweep ?? noop,
  rebound: native?.Presets.rebound ?? noop,
  snap: native?.Presets.snap ?? noop,
  peck: native?.Presets.peck ?? noop,
  flick: native?.Presets.flick ?? noop,
  System: {
    selection: native?.Presets.System.selection ?? noop,
    impactSoft: native?.Presets.System.impactSoft ?? noop,
    impactMedium: native?.Presets.System.impactMedium ?? noop,
    impactHeavy: native?.Presets.System.impactHeavy ?? noop,
    notificationSuccess: native?.Presets.System.notificationSuccess ?? noop,
    notificationWarning: native?.Presets.System.notificationWarning ?? noop,
    notificationError: native?.Presets.System.notificationError ?? noop,
  },
};
export const Settings = {
  preloadPresets: native?.Settings.preloadPresets ?? ((_names: string[]) => {}),
  stopHaptics: native?.Settings.stopHaptics ?? noop,
  enableHaptics: native?.Settings.enableHaptics ?? ((_enabled: boolean) => {}),
};
const silentRealtime: Pulsar.RealtimeComposer = {
  start: noop, set: noop, playDiscrete: noop, stop: noop, isActive: inactive,
};
const silentPattern: Pulsar.PatternComposer = {
  play: noop, stop: noop, parse: noop, isParsed: inactive,
};
// Engine availability is fixed for the lifetime of this JS runtime, so each
// exported hook always follows the same native/no-engine hook path.
export const useRealtimeComposer = native?.useRealtimeComposer ?? (() => silentRealtime);
export const usePatternComposer = native?.usePatternComposer ?? ((_pattern?: Pulsar.Pattern) => silentPattern);
