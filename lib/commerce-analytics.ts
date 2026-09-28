export type PaywallContext = {
  source?: string;
  trigger?: string;
  free_limit?: number;
  library_count?: number;
  game_id?: number;
};

type Properties = Record<string, string | number | boolean | null | undefined>;
type EventSender = (name: string, properties: Properties) => void;

// Callers supply fixed identifiers, never labels, URLs or user-entered text.
export function paywallContextProperties(context: PaywallContext = {}): Properties {
  const result: Properties = {};
  for (const key of ["source", "trigger"] as const) {
    const value = context[key];
    if (typeof value === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(value)) result[key] = value;
  }
  for (const key of ["free_limit", "library_count", "game_id"] as const) {
    const value = context[key];
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) result[key] = value;
  }
  return result;
}

export function commerceErrorProperties(error: unknown): Properties {
  const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  return {
    error_code: typeof code === "number" && Number.isSafeInteger(code)
      ? code
      : typeof code === "string" && /^(?:[0-9]{1,5}|[A-Z_]{1,64})$/.test(code)
        ? code
        : "unknown",
  };
}

export function purchasePackageProperties(pkg: {
  identifier: string;
  product: { identifier: string };
}): Properties {
  // Store list price is not necessarily the paid amount (trials/discounts/tax).
  return { package_id: pkg.identifier, product_id: pkg.product.identifier };
}

export function createPaywallAnalyticsSession(
  send: EventSender,
  properties: Properties,
  now: () => number = Date.now,
) {
  const sessionProperties = { ...properties };
  const startedAt = now();
  let presented = false;
  let finished = false;
  send("paywall_requested", properties);

  function markPresented(confirmation: "native_result" | "embedded_mount", extra: Properties = {}) {
    if (presented || finished) return;
    Object.assign(sessionProperties, extra);
    presented = true;
    send("paywall_presented", { ...sessionProperties, presentation_confirmation: confirmation });
  }

  function finish(outcome: string, wasPresented: boolean | null, extra: Properties = {}) {
    if (finished) return;
    finished = true;
    send("paywall_result", {
      ...sessionProperties,
      ...extra,
      outcome,
      was_presented: presented || wasPresented,
      duration_ms: Math.max(0, now() - startedAt),
    });
  }

  return {
    presented: markPresented,
    finish,
    nativeResult(result: string) {
      const outcomes: Record<string, string> = {
        PURCHASED: "purchased", RESTORED: "restored", CANCELLED: "cancelled",
        NOT_PRESENTED: "not_presented", ERROR: "error",
      };
      const outcome = outcomes[result] ?? "error";
      if (["purchased", "restored", "cancelled"].includes(outcome)) {
        // Imperative RevenueCat paywalls have no presentation callback. Confirm
        // retrospectively from a result that proves the user saw the paywall.
        markPresented("native_result");
      }
      finish(outcome, outcome === "not_presented" ? false : null);
    },
    failed(error: unknown, cancelled = false) {
      finish(cancelled ? "cancelled" : "error", null, commerceErrorProperties(error));
    },
  };
}
