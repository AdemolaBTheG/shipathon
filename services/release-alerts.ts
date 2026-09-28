import { eq } from "drizzle-orm";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import { db } from "@/db/client";
import { games, releaseAlerts, type ReleaseAlertRecord } from "@/db/schema";
import { getGame } from "@/lib/igdb";
import { getReleaseAlertCopy, getReleaseAlertDate } from "@/lib/release-alert";
import { getDeviceLanguage, type SupportedLanguageCode } from "@/localization/i18n";

export const RELEASE_ALERT_CHANNEL_ID = "game-releases";
const RECONCILE_INTERVAL_MS = 6 * 60 * 60 * 1_000;
let lastReconciledAt = 0;

export class ReleaseAlertPermissionError extends Error {
  constructor() {
    super("Notification permission is required");
    this.name = "ReleaseAlertPermissionError";
  }
}

async function ensureAndroidChannel() {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(RELEASE_ALERT_CHANNEL_ID, {
    importance: Notifications.AndroidImportance.DEFAULT,
    name: "Game releases",
    sound: "default",
  });
}

export async function getReleaseAlert(gameId: number) {
  const [alert] = await db
    .select()
    .from(releaseAlerts)
    .where(eq(releaseAlerts.gameId, gameId))
    .limit(1);
  return alert ?? null;
}

export async function notificationsAreEnabled() {
  if (process.env.EXPO_OS === "web") return false;
  return (await Notifications.getPermissionsAsync()).granted;
}

export async function scheduleReleaseAlert({
  gameId,
  gameName,
  language = getDeviceLanguage(),
  releaseDate,
}: {
  gameId: number;
  gameName: string;
  language?: SupportedLanguageCode;
  releaseDate: string;
}): Promise<ReleaseAlertRecord> {
  if (process.env.EXPO_OS === "web" || !(await notificationsAreEnabled())) {
    throw new ReleaseAlertPermissionError();
  }

  const scheduledFor = getReleaseAlertDate(releaseDate);
  if (!scheduledFor) throw new Error("A future release date is required");

  await ensureAndroidChannel();
  const previous = await getReleaseAlert(gameId);
  const copy = getReleaseAlertCopy(gameName, language);
  const notificationId = await Notifications.scheduleNotificationAsync({
    content: {
      body: copy.body,
      data: { gameId, notificationType: "release_reminder" },
      sound: "default",
      title: copy.title,
    },
    trigger: {
      channelId: Platform.OS === "android" ? RELEASE_ALERT_CHANNEL_ID : undefined,
      date: scheduledFor,
      type: Notifications.SchedulableTriggerInputTypes.DATE,
    },
  });

  const now = new Date();
  try {
    await db
      .insert(releaseAlerts)
      .values({
        createdAt: previous?.createdAt ?? now,
        gameId,
        language,
        notificationId,
        releaseDate,
        scheduledFor,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: releaseAlerts.gameId,
        set: {
          language,
          notificationId,
          releaseDate,
          scheduledFor,
          updatedAt: now,
        },
      });
  } catch (error) {
    await Notifications.cancelScheduledNotificationAsync(notificationId).catch(
      () => {},
    );
    throw error;
  }

  if (previous && previous.notificationId !== notificationId) {
    await Notifications.cancelScheduledNotificationAsync(
      previous.notificationId,
    ).catch(() => {});
  }

  return (await getReleaseAlert(gameId))!;
}

export async function cancelReleaseAlert(gameId: number) {
  const alert = await getReleaseAlert(gameId);
  if (!alert) return false;

  if (process.env.EXPO_OS !== "web") {
    await Notifications.cancelScheduledNotificationAsync(alert.notificationId);
  }
  await db.delete(releaseAlerts).where(eq(releaseAlerts.gameId, gameId));
  return true;
}

export async function cancelAllReleaseAlerts() {
  const alerts = await db.select().from(releaseAlerts);
  let cancelledCount = 0;
  let cancellationFailed = false;

  for (const alert of alerts) {
    try {
      if (process.env.EXPO_OS !== "web") {
        await Notifications.cancelScheduledNotificationAsync(
          alert.notificationId,
        );
      }
      await db.delete(releaseAlerts).where(eq(releaseAlerts.gameId, alert.gameId));
      cancelledCount += 1;
    } catch {
      cancellationFailed = true;
    }
  }

  if (cancellationFailed) {
    throw new Error("One or more release alerts could not be cancelled");
  }
  return cancelledCount;
}

export async function reconcileReleaseAlerts(
  options: { force?: boolean; signal?: AbortSignal } = {},
) {
  if (process.env.EXPO_OS === "web") return;
  if (
    !options.force &&
    Date.now() - lastReconciledAt < RECONCILE_INTERVAL_MS
  ) {
    return;
  }
  lastReconciledAt = Date.now();
  if (!(await notificationsAreEnabled())) return;

  const rows = await db
    .select({ alert: releaseAlerts, gameName: games.name })
    .from(releaseAlerts)
    .innerJoin(games, eq(releaseAlerts.gameId, games.igdbId));
  const scheduledIds = new Set(
    (await Notifications.getAllScheduledNotificationsAsync()).map(
      (notification) => notification.identifier,
    ),
  );
  const language = getDeviceLanguage();

  for (const { alert, gameName } of rows) {
    if (options.signal?.aborted) return;
    let nextName = gameName;
    let nextReleaseDate: string | null = alert.releaseDate;
    try {
      const currentGame = await getGame(alert.gameId, {
        signal: options.signal,
      });
      nextName = currentGame.name;
      nextReleaseDate = currentGame.releaseDate;
    } catch {
      // Keep the existing local schedule when refresh is offline or unavailable.
    }

    const nextDate = getReleaseAlertDate(nextReleaseDate);
    if (!nextDate) {
      await cancelReleaseAlert(alert.gameId).catch(() => {});
      continue;
    }

    if (
      alert.releaseDate !== nextReleaseDate ||
      alert.scheduledFor.getTime() !== nextDate.getTime() ||
      alert.language !== language ||
      !scheduledIds.has(alert.notificationId)
    ) {
      await scheduleReleaseAlert({
        gameId: alert.gameId,
        gameName: nextName,
        language,
        releaseDate: nextReleaseDate!,
      }).catch(() => {});
    }
  }
}
