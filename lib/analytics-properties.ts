export type EventProperty = boolean | number | string | null | undefined;
export type EventProperties = Record<string, EventProperty>;

const privateProperty = /^(?:email|display_name|friend_name|recipient_name|note|notes|message|error_message|query|search_query|url|source_url|sourceUrl|invite_token|token|access_token|refresh_token|password|secret)$/i;

export function sanitizeEventProperties(properties: EventProperties) {
  const clean: Record<string, boolean | number | string | null> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (privateProperty.test(key) || value === undefined) continue;
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    if (typeof value === "string") {
      // URLs may carry invite tokens and text payloads. Domain/category enums
      // are sufficient for funnels; never send a supplied link or error body.
      if (/[a-z][a-z0-9+.-]*:\/\/|sb_secret_|Bearer\s/i.test(value)) continue;
      clean[key] = value.slice(0, 200);
    } else if (value === null || typeof value === "number" || typeof value === "boolean") {
      clean[key] = value;
    }
  }
  return clean;
}

export function analyticsScreen(segments: readonly string[]) {
  // Expo Router segments are file templates, so dynamic tokens/IDs never enter
  // screen names. Keep route groups to distinguish four otherwise equal roots.
  const name = segments.length ? `/${segments.join("/")}` : "/";
  const onboardingStep = segments[0] === "(onboarding)"
    ? segments[1] ?? "welcome"
    : undefined;
  return { name, onboardingStep };
}

export function analyticsRouteProperties(segments: readonly string[], params: Record<string, unknown>) {
  const route = segments.filter(segment => !segment.startsWith("(")).join("/");
  const rawId = params.id;
  const gameId = typeof rawId === "string" && /^\d+$/.test(rawId) ? Number(rawId) : undefined;
  const gameRoute = route === "game/[id]" || route === "progress" || route === "rating" || route === "rating/[id]";
  const properties: Record<string, string | number> = {};
  if (gameRoute && gameId && Number.isSafeInteger(gameId)) properties.game_id = gameId;
  // Only known widget/route pairs become attribution. Never forward an arbitrary
  // source parameter, invite token, or URL from a deep link into analytics.
  if (params.source === "widget" && route === "add") properties.widget = "quick_save";
  if (params.source === "widget" && route === "progress") properties.widget = "playing_now";
  if (params.source === "widget-tonights-pick" && route === "game/[id]") properties.widget = "tonights_pick";
  if (params.source === "tonights-pick-widget" && route === "add") properties.widget = "tonights_pick";
  if (params.source === "playing-widget" && route === "add") properties.widget = "playing_now";
  return properties;
}

// SDK lifecycle events bypass trackLifecycleEvent (Application Opened includes
// Linking.getInitialURL). Apply this at before_send too, including nested SDK
// properties, so invite links never leak through automatic instrumentation.
export function redactAnalyticsData(value: unknown, depth = 0): unknown {
  if (depth > 12) return undefined;
  if (typeof value === "string") {
    return /[a-z][a-z0-9+.-]*:\/\/|sb_secret_|Bearer\s/i.test(value) ? undefined : value;
  }
  if (Array.isArray(value)) {
    return value.map(item => redactAnalyticsData(item, depth + 1)).filter(item => item !== undefined);
  }
  if (value && typeof value === "object") {
    const clean: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      if (privateProperty.test(key) || /(?:^|_)(?:url|token|secret|password|email)(?:$|_)/i.test(key)) continue;
      const safe = redactAnalyticsData(item, depth + 1);
      if (safe !== undefined) clean[key] = safe;
    }
    return clean;
  }
  if (typeof value === "number" && !Number.isFinite(value)) return undefined;
  return value;
}
