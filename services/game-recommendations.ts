import { unlockRecommendationBadge } from "@/db/badges";
import { isPreviewFriend } from "@/constants/friend-preview";
import {
  getPreviewRecommendations,
  isPreviewRecommendation,
  RECOMMENDATION_DEMO_ENABLED,
  respondToPreviewRecommendation,
} from "@/constants/recommendation-preview";
import { BacklogSaveCancelledError } from "@/lib/backlog-save-limit";
import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { getBacklog, saveGameToBacklog } from "@/db/repository";
import {
  getRecommendationAvailability,
  normalizeRecommendationNote,
  type RecommendationGame,
} from "@/lib/game-recommendation";
import { getSupabaseClient } from "@/lib/supabase";
import {
  ensureCloudUser,
  getFriends,
  syncSharedBacklog,
  type Friend,
} from "@/services/sharing";

export const incomingRecommendationsQueryKey = [
  "incoming-game-recommendations",
] as const;
export const recommendationNoteQueryKey = ["game-recommendation-note"] as const;
export const recommendationRecipientsQueryKey = [
  "game-recommendation-recipients",
] as const;

export type RecommendationRecipient = Friend & {
  availability: ReturnType<typeof getRecommendationAvailability>;
};

export type IncomingGameRecommendation = {
  id: string;
  note: string;
  createdAt: string;
  sender: Pick<Friend, "id" | "displayName" | "avatarUrl">;
  game: RecommendationGame;
};

type RecommendationRow = {
  id: string;
  sender_id: string;
  igdb_id: number;
  game_name: string;
  slug: string | null;
  cover_url: string | null;
  release_date: string | null;
  platforms: string[];
  genres: string[];
  game_modes: string[];
  note: string;
  created_at: string;
  status: "pending" | "accepted" | "dismissed";
};

const recommendationFields =
  "id, sender_id, igdb_id, game_name, slug, cover_url, release_date, platforms, genres, game_modes, note, created_at, status";

function toGame(row: RecommendationRow): RecommendationGame {
  return {
    id: Number(row.igdb_id),
    name: row.game_name,
    slug: row.slug,
    coverUrl: row.cover_url,
    releaseDate: row.release_date,
    platforms: row.platforms,
    genres: row.genres,
    gameModes: row.game_modes,
  };
}

export async function getRecommendationRecipients(
  gameId: number,
): Promise<RecommendationRecipient[]> {
  const user = await ensureCloudUser();
  const friends = (await getFriends()).filter(
    (friend) => !isPreviewFriend(friend.id),
  );
  if (friends.length === 0) return [];

  const supabase = getSupabaseClient();
  const [sent, tracked] = await Promise.all([
    supabase
      .from("game_recommendations")
      .select("receiver_id")
      .eq("sender_id", user.id)
      .eq("igdb_id", gameId),
    supabase
      .from("shared_library_items")
      .select("owner_id")
      .eq("igdb_id", gameId)
      .eq("is_visible", true)
      .in(
        "owner_id",
        friends.map((friend) => friend.id),
      ),
  ]);
  if (sent.error) throw sent.error;
  if (tracked.error) throw tracked.error;

  const sentTo = new Set(
    (sent.data ?? []).map((row) => row.receiver_id as string),
  );
  const tracking = new Set(
    (tracked.data ?? []).map((row) => row.owner_id as string),
  );
  return friends.map((friend) => ({
    ...friend,
    availability: getRecommendationAvailability(friend.id, sentTo, tracking),
  }));
}

export async function sendGameRecommendation({
  game,
  friendId,
  note,
}: {
  game: RecommendationGame;
  friendId: string;
  note: string;
}) {
  // Demo selections never participate in production funnels.
  if (isPreviewFriend(friendId)) {
    throw new Error("Select a friend to recommend this game to.");
  }
  const properties = { game_id: game.id, has_note: Boolean(normalizeRecommendationNote(note)) };
  trackLifecycleEvent("game_recommendation_send_started", properties);
  try {
    const user = await ensureCloudUser();
    if (friendId === user.id) throw new Error("Select a friend to recommend this game to.");
    if (!Number.isSafeInteger(game.id) || game.id <= 0) throw new Error("Invalid game.");

    const { error } = await getSupabaseClient()
      .from("game_recommendations")
      .insert({
        sender_id: user.id,
        receiver_id: friendId,
        igdb_id: game.id,
        game_name: game.name,
        slug: game.slug,
        cover_url: game.coverUrl,
        release_date: game.releaseDate,
        platforms: game.platforms,
        genres: game.genres,
        game_modes: game.gameModes,
        note: normalizeRecommendationNote(note),
      });
    // A duplicate retry is an outcome, never another recommendation sent.
    if (error?.code === "23505") {
      trackLifecycleEvent("game_recommendation_already_sent", properties);
      return { alreadySent: true, badgeUnlocks: [] };
    }
    if (error) throw error;
    trackLifecycleEvent("game_recommendation_sent", properties);
    // A local achievement failure must not turn a confirmed send into an error.
    const badgeUnlocks = await unlockRecommendationBadge().catch(() => []);
    return { alreadySent: false, badgeUnlocks };
  } catch (error) {
    trackLifecycleEvent("game_recommendation_send_failed", properties);
    throw error;
  }
}

export async function getIncomingGameRecommendations(): Promise<
  IncomingGameRecommendation[]
> {
  if (RECOMMENDATION_DEMO_ENABLED) return getPreviewRecommendations();

  const user = await ensureCloudUser();
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("game_recommendations")
    .select(recommendationFields)
    .eq("receiver_id", user.id)
    .eq("status", "pending")
    .order("created_at", { ascending: false });
  if (error) throw error;
  if (!data?.length) return [];

  const rows = data as RecommendationRow[];
  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id, display_name, avatar_url")
    .in("id", [...new Set(rows.map((row) => row.sender_id))]);
  if (profileError) throw profileError;

  const byId = new Map(
    (profiles ?? []).map((profile) => [profile.id, profile]),
  );
  return rows.map((row) => ({
    id: row.id,
    note: row.note,
    createdAt: row.created_at,
    sender: {
      id: row.sender_id,
      displayName: byId.get(row.sender_id)?.display_name ?? "Player",
      avatarUrl: byId.get(row.sender_id)?.avatar_url ?? null,
    },
    game: toGame(row),
  }));
}

export async function respondToGameRecommendation({
  recommendationId,
  accept,
}: {
  recommendationId: string;
  accept: boolean;
}) {
  // Preview IDs must never reach authentication, SQLite, or Supabase, even in release.
  if (isPreviewRecommendation(recommendationId)) {
    return respondToPreviewRecommendation(recommendationId);
  }

  const action = accept ? "accept" : "dismiss";
  trackLifecycleEvent("game_recommendation_response_started", { action });
  try {
    const user = await ensureCloudUser();
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from("game_recommendations")
      .select(recommendationFields)
      .eq("id", recommendationId)
      .eq("receiver_id", user.id)
      .single();
    if (error) throw error;
    const row = data as RecommendationRow;
    if (row.status !== "pending") {
      trackLifecycleEvent("game_recommendation_response_unchanged", { action, game_id: Number(row.igdb_id) });
      return { added: false };
    }

    let added = false;
    if (accept) {
      const backlog = await getBacklog();
      if (!backlog.some((game) => game.igdbId === Number(row.igdb_id))) {
        // Save locally before acknowledging; retrying never resets an existing status or rating.
        const { data: sender, error: senderError } = await supabase.from("profiles")
          .select("display_name, avatar_url").eq("id", row.sender_id).maybeSingle();
        if (senderError) throw senderError;
        await saveGameToBacklog({ ...toGame(row), summary: null }, {
          analyticsSource: "incoming_recommendation",
          recommendation: { senderId: row.sender_id, name: sender?.display_name ?? "Player", avatarUrl: sender?.avatar_url ?? null, note: row.note },
        });
        added = true;
      }
    }

    const { data: updatedRows, error: responseError } = await supabase
      .from("game_recommendations")
      .update({ status: accept ? "accepted" : "dismissed" })
      .eq("id", recommendationId)
      .eq("receiver_id", user.id)
      .eq("status", "pending")
      .select("id");
    if (responseError) throw responseError;

    if (updatedRows?.length) {
      trackLifecycleEvent(accept ? "game_recommendation_accepted" : "game_recommendation_dismissed", {
        game_id: Number(row.igdb_id),
        added_to_library: added,
        has_note: Boolean(row.note),
      });
    } else {
      trackLifecycleEvent("game_recommendation_response_unchanged", { action, game_id: Number(row.igdb_id) });
    }

    if (accept) {
      void syncSharedBacklog({ force: true }).catch((syncError) => {
        console.warn(
          "Recommendation saved locally; sharing sync will retry.",
          syncError,
        );
      });
    }
    return { added };
  } catch (error) {
    trackLifecycleEvent(
      error instanceof BacklogSaveCancelledError
        ? "game_recommendation_response_cancelled"
        : "game_recommendation_response_failed",
      { action },
    );
    throw error;
  }
}
