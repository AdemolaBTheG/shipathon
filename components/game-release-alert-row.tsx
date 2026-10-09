import * as Burnt from "burnt";
import { SymbolView } from "expo-symbols";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Alert, Linking, StyleSheet, Switch, View } from "react-native";
import { PAYWALL_RESULT } from "react-native-purchases-ui";

import { Text } from "@/components/Themed";
import { appHaptics } from "@/lib/haptics";
import { colors, theme } from "@/constants/theme";
import type { ReleaseAlertRecord } from "@/db/schema";
import { useRevenueCat } from "@/hooks/use-revenuecat";
import { normalizeLanguageCode } from "@/localization/i18n";
import { useOneSignal } from "@/providers/one-signal-provider";
import { trackLifecycleEvent } from "@/services/lifecycle-events";
import {
  cancelReleaseAlert,
  getReleaseAlert,
  notificationsAreEnabled,
  ReleaseAlertPermissionError,
  scheduleReleaseAlert,
} from "@/services/release-alerts";

export function GameReleaseAlertRow({
  formattedReleaseDate,
  gameId,
  gameName,
  releaseDate,
}: {
  formattedReleaseDate: string;
  gameId: number;
  gameName: string;
  releaseDate: string;
}) {
  const { i18n, t } = useTranslation();
  const oneSignal = useOneSignal();
  const {
    isConfigured: isRevenueCatConfigured,
    isLoading: isRevenueCatLoading,
    isPro,
    isSupported: isRevenueCatSupported,
    presentPaywallIfNeeded,
  } = useRevenueCat();
  const [alert, setAlert] = useState<ReleaseAlertRecord | null>(null);
  const [permissionEnabled, setPermissionEnabled] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isUpdating, setIsUpdating] = useState(false);
  const enabled = Boolean(alert) && permissionEnabled && isPro;

  useEffect(() => {
    let active = true;

    const refresh = () => Promise.all([getReleaseAlert(gameId), notificationsAreEnabled()])
      .then(([savedAlert, granted]) => {
        if (!active) return;
        setAlert(savedAlert);
        setPermissionEnabled(granted);
      })
      .catch(() => {
        if (active) setPermissionEnabled(false);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    void refresh();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [gameId]);

  async function handleToggle(nextEnabled: boolean) {
    if (isUpdating || nextEnabled === enabled) return;
    setIsUpdating(true);
    trackLifecycleEvent("release_alert_toggle_requested", {
      enabled: nextEnabled,
      game_id: gameId,
      is_pro: isPro,
    });

    try {
      if (nextEnabled) {
        if (!isPro) {
          if (
            isRevenueCatLoading ||
            !isRevenueCatSupported ||
            !isRevenueCatConfigured
          ) {
            trackLifecycleEvent("release_alert_toggle_failed", {
              enabled: true,
              game_id: gameId,
              reason: "pro_unavailable",
            });
            appHaptics.error();
            Alert.alert(
              "Joylogue Pro",
              t("The upgrade screen is still loading. Try again in a moment."),
            );
            return;
          }

          let result: PAYWALL_RESULT;
          try {
            result = await presentPaywallIfNeeded({
              game_id: gameId,
              source: "release_alert",
              trigger: "pro_feature",
            });
          } catch (error) {
            appHaptics.error(error);
            trackLifecycleEvent("release_alert_toggle_failed", {
              enabled: true,
              game_id: gameId,
              reason: "paywall_error",
            });
            Burnt.toast({
              preset: "error",
              title: t("Unable to open Joylogue Pro"),
            });
            return;
          }

          const authorized =
            result === PAYWALL_RESULT.PURCHASED ||
            result === PAYWALL_RESULT.RESTORED ||
            result === PAYWALL_RESULT.NOT_PRESENTED;
          trackLifecycleEvent("release_alert_pro_gate_resolved", {
            authorized,
            game_id: gameId,
            outcome: result.toLowerCase(),
          });
          if (!authorized) {
            trackLifecycleEvent("release_alert_toggle_failed", {
              enabled: true,
              game_id: gameId,
              reason:
                result === PAYWALL_RESULT.ERROR
                  ? "paywall_error"
                  : "paywall_dismissed",
            });
            return;
          }
        }

        const granted = await oneSignal.requestPermission("release_alert");
        if (!granted) throw new ReleaseAlertPermissionError();
        const scheduled = await scheduleReleaseAlert({
          gameId,
          gameName,
          language: normalizeLanguageCode(i18n.resolvedLanguage),
          releaseDate,
        });
        appHaptics.confirm();
        setAlert(scheduled);
        setPermissionEnabled(true);
        Burnt.toast({ title: t("Release alert set") });
      } else {
        await cancelReleaseAlert(gameId);
        appHaptics.removed();
        setAlert(null);
        Burnt.toast({ title: t("Release alert removed") });
      }
      trackLifecycleEvent("release_alert_toggled", {
        enabled: nextEnabled,
        game_id: gameId,
      });
    } catch (error) {
      appHaptics.error(error);
      trackLifecycleEvent("release_alert_toggle_failed", {
        enabled: nextEnabled,
        game_id: gameId,
        reason:
          error instanceof ReleaseAlertPermissionError
            ? "permission"
            : "scheduling",
      });
      if (error instanceof ReleaseAlertPermissionError) {
        setPermissionEnabled(false);
        Alert.alert(
          t("Notifications are off"),
          t("Open Settings to schedule release alerts."),
          [
            { style: "cancel", text: t("Cancel") },
            {
              onPress: () => { appHaptics.navigate(); void Linking.openSettings(); },
              text: t("Open settings"),
            },
          ],
        );
      } else {
        Burnt.toast({
          preset: "error",
          title: t("Unable to update release alert"),
        });
      }
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <View style={styles.row}>
      <SymbolView
        name={{ ios: "bell.badge.fill", android: "notifications_active" }}
        size={22}
        style={styles.icon}
        tintColor={enabled ? colors.primary : colors.textMuted}
      />
      <View style={styles.copy}>
        <View style={styles.labelRow}>
          <Text style={styles.label}>{t("Release alert")}</Text>
          {!isRevenueCatLoading && !isPro ? (
            <View style={styles.proBadge}>
              <Text style={styles.proBadgeText}>PRO</Text>
            </View>
          ) : null}
        </View>
        <Text numberOfLines={1} style={styles.detail}>
          {alert && isPro
            ? permissionEnabled
              ? t("Scheduled for {{date}}", { date: formattedReleaseDate })
              : t("Notifications are off")
            : t("Notify me when it launches")}
        </Text>
      </View>
      <Switch
        accessibilityHint={
          !isPro
            ? t("Opens Joylogue Pro")
            : enabled
            ? t("Turns off the release alert")
            : t("Schedules an alert for release day")
        }
        accessibilityLabel={t("Release alert for {{name}}", { name: gameName })}
        disabled={isLoading || isUpdating || isRevenueCatLoading}
        onValueChange={(value) => void handleToggle(value)}
        thumbColor={enabled ? colors.background : colors.text}
        trackColor={{ false: colors.surfaceMuted, true: colors.primary }}
        value={enabled}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  copy: { flex: 1, gap: 2, minWidth: 0 },
  detail: { color: colors.textMuted, fontSize: theme.size.sm, lineHeight: 17 },
  icon: { flexShrink: 0 },
  label: { color: colors.text, fontSize: theme.size.md, fontWeight: "600", lineHeight: 20 },
  labelRow: { alignItems: "center", flexDirection: "row", gap: 7 },
  proBadge: {
    backgroundColor: colors.primaryPressed,
    borderRadius: theme.radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  proBadgeText: {
    color: colors.background,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.7,
  },
  row: {
    alignItems: "center",
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: "row",
    gap: 10,
    minHeight: 58,
    paddingVertical: 8,
  },
});
