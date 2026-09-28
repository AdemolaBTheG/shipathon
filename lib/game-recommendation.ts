import type { GameSearchResult } from "@/lib/igdb";

export const RECOMMENDATION_NOTE_LIMIT = 280;

export type RecommendationGame = Pick<
  GameSearchResult,
  | "id"
  | "name"
  | "slug"
  | "coverUrl"
  | "releaseDate"
  | "platforms"
  | "genres"
  | "gameModes"
>;

export function normalizeRecommendationNote(note: string) {
  const trimmed = note.trim();
  if (trimmed.length > RECOMMENDATION_NOTE_LIMIT) {
    throw new Error("Recommendation note is too long.");
  }
  return trimmed;
}

export function getRecommendationAvailability(
  friendId: string,
  sentTo: ReadonlySet<string>,
  tracking: ReadonlySet<string>,
) {
  if (tracking.has(friendId)) return "already-tracking" as const;
  if (sentTo.has(friendId)) return "already-sent" as const;
  return "available" as const;
}
