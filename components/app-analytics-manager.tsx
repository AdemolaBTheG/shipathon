import { useGlobalSearchParams, usePathname, useSegments } from "expo-router";
import { useEffect, useRef } from "react";

import { useRevenueCat } from "@/hooks/use-revenuecat";
import { analyticsRouteProperties, analyticsScreen } from "@/lib/analytics-properties";
import { posthog } from "@/lib/posthog";
import { useOnboarding } from "@/providers/onboarding-provider";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

export function AppAnalyticsManager() {
  const pathname = usePathname();
  const segments = useSegments();
  const params = useGlobalSearchParams();
  const template = segments.join("/");
  const routePropertiesKey = JSON.stringify(analyticsRouteProperties(segments, params));
  const lastRoute = useRef<string | null>(null);
  const { state } = useOnboarding();
  const { customerInfo, isConfigured, isLoading, isPro, isUsingTestStore } = useRevenueCat();

  useEffect(() => {
    try {
      posthog?.register({
        analytics_version: 2,
        app_environment: __DEV__ ? "development" : "production",
        membership: isLoading || !customerInfo ? "unknown" : isPro ? "pro" : "free",
        billing_environment: !isConfigured ? "unknown" : isUsingTestStore ? "test" : "store",
      });
    } catch { /* Analytics must not interrupt the app. */ }
  }, [customerInfo, isConfigured, isLoading, isPro, isUsingTestStore]);

  useEffect(() => {
    // Path is only an in-memory dedupe key. Never capture it: invite paths carry
    // bearer tokens. Params do not become properties or person attributes.
    const routeKey = `${template}:${pathname}:${routePropertiesKey}`;
    if (lastRoute.current === routeKey) return;
    lastRoute.current = routeKey;
    const { name, onboardingStep } = analyticsScreen(template ? template.split("/") : []);
    const routeProperties = JSON.parse(routePropertiesKey) as Record<string, string | number>;
    try {
      void posthog?.screen(name, { ...routeProperties, analytics_version: 2 }).catch(() => {});
    } catch { /* Optional analytics. */ }
    if (routeProperties.widget) trackLifecycleEvent("widget_opened", { ...routeProperties, screen: name });
    const step = onboardingStep ?? (template === "paywall" && !state.onboardingCompletedAt ? "paywall" : undefined);
    if (step) trackLifecycleEvent("onboarding_step_viewed", { step });
  }, [pathname, template, routePropertiesKey, state.onboardingCompletedAt]);
  return null;
}
