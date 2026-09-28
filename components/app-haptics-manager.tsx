import { useEffect, useState } from "react";
import { AccessibilityInfo, AppState } from "react-native";

import { hapticPatterns } from "@/lib/haptic-patterns";
import { appHaptics, hapticPolicy, preloadAppHaptics } from "@/lib/haptics";
import { Settings, usePatternComposer, useRealtimeComposer } from "@/lib/pulsar";

function HapticPatternPlayers() {
  const completed = usePatternComposer(hapticPatterns.completed);
  const purchased = usePatternComposer(hapticPatterns.purchased);
  const rated = usePatternComposer(hapticPatterns.rated);
  const shared = usePatternComposer(hapticPatterns.shared);
  const resolveMatch = usePatternComposer(hapticPatterns.resolveMatch);
  const badge = usePatternComposer(hapticPatterns.badge);

  useEffect(() => hapticPolicy.register((name) => {
    const composer = { completed, purchased, rated, shared, resolveMatch, badge }[name];
    if (!composer.isParsed()) return false;
    composer.play();
    return true;
  }), [completed, purchased, rated, shared, resolveMatch, badge]);

  return null;
}

export function AppHapticsManager() {
  const [canMountPatterns, setCanMountPatterns] = useState(false);
  const { stop: stopRealtime } = useRealtimeComposer();

  useEffect(() => {
    let mounted = true;
    let active = AppState.currentState === "active";
    let reduced = true;
    let motionEventReceived = false;
    function apply() {
      hapticPolicy.configure({ active, reduced });
      if (!active || reduced) {
        // Pulsar's engine stop clears native players but leaves the shared
        // realtime composer's isPlaying flag set. Reset it before teardown.
        try { stopRealtime(); } catch { /* Optional native engine. */ }
        appHaptics.stop();
      }
      try { Settings.enableHaptics(active); } catch { /* Optional native engine. */ }
      // Inactive preloads cache nil native players in Pulsar 1.6.1.
      if (active) preloadAppHaptics();
      if (mounted) setCanMountPatterns(active && !reduced);
    }
    apply();
    const appState = AppState.addEventListener("change", (state) => {
      active = state === "active";
      apply();
    });
    const motion = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      motionEventReceived = true;
      reduced = enabled;
      apply();
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (!mounted || motionEventReceived) return;
      reduced = enabled;
      apply();
    }).catch(() => {});
    return () => {
      mounted = false;
      appState.remove();
      motion.remove();
      active = false;
      apply();
    };
  }, [stopRealtime]);

  // Pulsar marks a JS pattern parsed even when an inactive native engine
  // cannot create its players. Mount only after foreground enablement, and
  // dispose on suspension so the next active session parses fresh players.
  // Until registration completes, semantic outcomes use their preset fallback.
  return canMountPatterns ? <HapticPatternPlayers /> : null;
}
