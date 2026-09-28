import { GAME_FACTS_VERSION, type GameFactLocale, type GameFactsResponse } from "@/lib/game-facts";
import { fetchGameFacts } from "@/lib/game-facts-client";
import { throwIfSignalAborted } from "@/lib/abort-signal";
import { getSupabaseClient } from "@/lib/supabase";
import { ensureCloudUser } from "@/services/sharing";

export const gameFactsQueryKey = (gameId: number, locale: GameFactLocale) => ["game-facts", gameId, locale, GAME_FACTS_VERSION] as const;

export async function getOrRequestGameFacts(gameId: number, locale: GameFactLocale, signal: AbortSignal): Promise<GameFactsResponse> {
  const url = `${process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") ?? ""}/api/games/facts/${gameId}/${locale}`;
  return fetchGameFacts({
    url,
    signal,
    getAccessToken: async () => {
      await ensureCloudUser();
      throwIfSignalAborted(signal);
      const { data: { session } } = await getSupabaseClient().auth.getSession();
      return session?.access_token ?? null;
    },
  });
}
