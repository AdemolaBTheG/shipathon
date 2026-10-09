import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { eq, isNull } from "drizzle-orm";

import {
  createBadgeSnapshot,
  getBadgeProgress,
  getEligibleBadgeUnlocks,
} from "@/lib/badges";
import type { BadgeId, BadgeUnlock } from "@/lib/badges";
import { publishBadgeUnlocks } from "@/lib/badge-unlock-events";

import { db } from "./client";
import { badgeUnlocks, backlogItems, games } from "./schema";

async function getBadgeSourceItems() {
  const rows = await db
    .select({
      completedAt: backlogItems.completedAt,
      genresJson: games.genresJson,
      rating: backlogItems.rating,
      sourceUrl: backlogItems.sourceUrl,
      startedAt: backlogItems.startedAt,
    })
    .from(backlogItems)
    .innerJoin(games, eq(backlogItems.gameId, games.igdbId));

  return rows.map((row) => ({
    backlog: {
      completedAt: row.completedAt,
      rating: row.rating,
      sourceUrl: row.sourceUrl,
      startedAt: row.startedAt,
    },
    genres: parseGenres(row.genresJson),
  }));
}

function parseGenres(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((genre): genre is string => typeof genre === "string")
      : [];
  } catch {
    return [];
  }
}

// A confirmed send is a one-time event, independent of the current library.
// Return the new unlock so the composer can replace itself with the reveal.
export async function unlockRecommendationBadge(): Promise<BadgeUnlock[]> {
  const unlock: BadgeUnlock = {
    badgeId: "passed-it-on", key: "passed-it-on:standard", tier: "standard",
  };
  const inserted = await db.insert(badgeUnlocks)
    .values({ ...unlock, unlockedAt: new Date() })
    .onConflictDoNothing().returning({ key: badgeUnlocks.key });
  if (inserted.length === 0) return [];
  trackLifecycleEvent("badge_unlocked", { badge_id: unlock.badgeId, tier: unlock.tier });
  return [unlock];
}

export async function syncBadgeUnlocks(): Promise<BadgeUnlock[]> {
  const [items, existingUnlocks] = await Promise.all([
    getBadgeSourceItems(),
    db.select().from(badgeUnlocks),
  ]);
  const eligibleUnlocks = getEligibleBadgeUnlocks(createBadgeSnapshot(items));
  const existingKeys = new Set(existingUnlocks.map((unlock) => unlock.key));
  const newlyUnlocked = eligibleUnlocks.filter(
    (unlock) => !existingKeys.has(unlock.key),
  );

  if (newlyUnlocked.length > 0) {
    const unlockedAt = new Date();
    const insertedUnlocks = await db
      .insert(badgeUnlocks)
      .values(newlyUnlocked.map((unlock) => ({ ...unlock, unlockedAt })))
      .onConflictDoNothing()
      .returning({
        badgeId: badgeUnlocks.badgeId,
        key: badgeUnlocks.key,
        tier: badgeUnlocks.tier,
      });

    const unlocks = insertedUnlocks.map((unlock) => ({
      ...unlock,
      badgeId: unlock.badgeId as BadgeId,
    }));
    for (const unlock of unlocks) {
      trackLifecycleEvent("badge_unlocked", { badge_id: unlock.badgeId, tier: unlock.tier });
    }
    publishBadgeUnlocks(unlocks);
    return unlocks;
  }

  return [];
}

export async function getBadges() {
  await syncBadgeUnlocks();

  const [items, unlocks] = await Promise.all([
    getBadgeSourceItems(),
    db.select().from(badgeUnlocks),
  ]);
  const unlockDates = new Map(
    unlocks.map((unlock) => [unlock.key, unlock.unlockedAt]),
  );

  return getBadgeProgress(createBadgeSnapshot(items), unlockDates);
}

export async function getUnseenBadgeUnlocks() {
  await syncBadgeUnlocks();
  return db
    .select()
    .from(badgeUnlocks)
    .where(isNull(badgeUnlocks.seenAt));
}

export async function markBadgeUnlockSeen(key: string) {
  await db
    .update(badgeUnlocks)
    .set({ seenAt: new Date() })
    .where(eq(badgeUnlocks.key, key));
}
