import { useEffect } from "react";
import { AccessibilityInfo } from "react-native";
import { useSharedValue } from "react-native-reanimated";

// Reanimated's useReducedMotion is a startup snapshot. Keep the continuous
// gesture texture in sync when accessibility settings change during a session.
export function useHapticReducedMotion() {
  const reduced = useSharedValue(true);
  useEffect(() => {
    let mounted = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      changed = true;
      reduced.set(enabled);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted && !changed) reduced.set(enabled);
    }).catch(() => {});
    return () => { mounted = false; subscription.remove(); };
  }, [reduced]);
  return reduced;
}
