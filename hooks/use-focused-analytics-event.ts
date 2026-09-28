import { useIsFocused } from "expo-router";
import { useEffect, useRef } from "react";

import type { EventProperties } from "@/lib/analytics-properties";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

/** The dedupe key stays on the device; route/resource IDs are never added to properties. */
export function useFocusedAnalyticsEvent(
  event: string | null,
  dedupeKey: string,
  properties: EventProperties = {},
  enabled = true,
) {
  const isFocused = useIsFocused();
  const reported = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled || !isFocused || !event) return;
    const key = `${event}:${dedupeKey}`;
    if (reported.current.has(key)) return;
    reported.current.add(key);
    trackLifecycleEvent(event, properties);
  }, [dedupeKey, enabled, event, isFocused, properties]);
}
