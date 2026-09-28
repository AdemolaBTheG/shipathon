import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState } from "react-native";

import { useRevenueCat } from "@/hooks/use-revenuecat";
import { createNotificationOpenTracker } from "@/lib/notification-analytics";
import { trackLifecycleEvent } from "@/services/lifecycle-events";
import {
  cancelAllReleaseAlerts,
  reconcileReleaseAlerts,
} from "@/services/release-alerts";

export function ReleaseAlertsManager() {
  const router = useRouter();
  const opened = useRef(createNotificationOpenTracker());
  const { customerInfo, isLoading, isPro } = useRevenueCat();

  useEffect(() => {
    if (process.env.EXPO_OS === "web") return;

    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });

    const openRelease = (response: Notifications.NotificationResponse) => {
      const data = response.notification.request.content.data;
      if (data?.notificationType !== "release_reminder") return false;
      const gameId =
        typeof data.gameId === "number"
          ? data.gameId
          : typeof data.gameId === "string" && /^\d+$/.test(data.gameId)
            ? Number(data.gameId)
            : null;
      if (!gameId || !Number.isSafeInteger(gameId)) return false;

      const properties = opened.current({
        additionalData: data,
        destination: "/game/[id]",
        notificationId: response.notification.request.identifier,
      });
      if (properties) trackLifecycleEvent("notification_opened", properties);
      router.push({
        params: { entrySource: "notification", id: String(gameId) },
        pathname: "/game/[id]",
      });
      return true;
    };

    const controller = new AbortController();
    const responseSubscription =
      Notifications.addNotificationResponseReceivedListener(openRelease);
    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (!response || controller.signal.aborted) return;
        if (openRelease(response)) Notifications.clearLastNotificationResponse();
      })
      .catch(() => {});

    return () => {
      controller.abort();
      responseSubscription.remove();
    };
  }, [router]);

  useEffect(() => {
    if (
      process.env.EXPO_OS === "web" ||
      isLoading ||
      customerInfo === null
    ) {
      return;
    }

    const controller = new AbortController();
    const syncEntitlement = () => {
      if (isPro) {
        void reconcileReleaseAlerts({ signal: controller.signal }).catch(() => {
          trackLifecycleEvent("release_alert_reconcile_failed");
        });
        return;
      }

      void cancelAllReleaseAlerts()
        .then((cancelledCount) => {
          if (cancelledCount > 0) {
            trackLifecycleEvent("release_alerts_revoked", {
              alert_count: cancelledCount,
              reason: "pro_inactive",
            });
          }
        })
        .catch(() => {
          trackLifecycleEvent("release_alert_revoke_failed");
        });
    };

    syncEntitlement();
    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") syncEntitlement();
    });

    return () => {
      controller.abort();
      appStateSubscription.remove();
    };
  }, [customerInfo, isLoading, isPro]);

  return null;
}
