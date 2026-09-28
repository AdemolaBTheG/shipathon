import type { EventProperties } from "./analytics-properties";

type Capture = (name: string, properties: EventProperties) => void;
export type NotificationPermissionSource = "onboarding" | "release_alert" | "settings" | "unknown";

export async function requestNotificationPermission({
  available, source, initialize, getPermission, requestPermission, optIn, capture,
}: {
  available: boolean;
  source: NotificationPermissionSource;
  initialize: () => Promise<void>;
  getPermission: () => Promise<boolean>;
  requestPermission: () => Promise<boolean>;
  optIn: () => void;
  capture: Capture;
}) {
  capture("notification_permission_requested", { source });
  let stage = "availability";
  try {
    if (!available) throw new Error("OneSignal is not configured for this build.");
    stage = "initialization";
    await initialize();
    stage = "permission_read";
    const alreadyGranted = await getPermission();
    stage = "permission_request";
    const granted = alreadyGranted || await requestPermission();
    // An SDK permission request can open Settings; it cannot prove that an OS
    // prompt was displayed. Report the returned permission, never a prompt view.
    capture("notification_permission_result", { source, granted, already_granted: alreadyGranted });
    stage = "subscription";
    if (granted) optIn();
    return granted;
  } catch (error) {
    capture(stage === "subscription" ? "notification_opt_in_failed" : "notification_permission_failed", { source, stage });
    throw error;
  }
}

export function createNotificationOpenTracker() {
  const seen = new Set<string>();
  return ({ notificationId, additionalData, destination }: {
    notificationId?: string;
    additionalData: unknown;
    destination?: string;
  }) => {
    if (notificationId) {
      if (seen.has(notificationId)) return null;
      seen.add(notificationId);
      if (seen.size > 32) seen.delete(seen.values().next().value!);
    }
    const data = additionalData && typeof additionalData === "object"
      ? additionalData as Record<string, unknown> : {};
    const knownTypes = ["friend_request", "friend_request_accepted", "onboarding_reminder", "rating_reminder", "progress_reminder", "release_reminder"];
    const properties: EventProperties = {
      notification_type: typeof data.notificationType === "string" && knownTypes.includes(data.notificationType) ? data.notificationType : "unknown",
      has_destination: Boolean(destination),
    };
    if (destination) properties.screen = destination;
    if (properties.notification_type === "rating_reminder" || properties.notification_type === "progress_reminder" || properties.notification_type === "release_reminder") {
      const gameId = typeof data.gameId === "number" ? data.gameId
        : typeof data.gameId === "string" && /^\d+$/.test(data.gameId) ? Number(data.gameId) : undefined;
      if (gameId && Number.isSafeInteger(gameId)) properties.game_id = gameId;
    }
    return properties;
  };
}
