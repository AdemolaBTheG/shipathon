import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { getBacklog } from "@/db/repository";
import { getGamesByPlatform } from "@/lib/igdb";
import { availableDiscoveryGames, discoveryPlatformIds, mergePlatformDiscovery } from "@/lib/platform-discovery";
import { useOnboarding } from "@/providers/onboarding-provider";
import { homeQuickWinsBacklogQueryKey } from "@/hooks/use-quick-win-games";

const PAGE_SIZE = 20;
export function usePlatformDiscovery(retainedIds: ReadonlySet<number> = new Set()) {
  const { state } = useOnboarding();
  const platformIds = discoveryPlatformIds(state.selectedPlatformIds);
  const backlog = useQuery({ queryKey: homeQuickWinsBacklogQueryKey, queryFn: getBacklog, staleTime: 30_000 });
  const { refetch } = backlog;
  useFocusEffect(useCallback(() => { void refetch(); }, [refetch]));
  const query = useInfiniteQuery({
    queryKey: ["games", "platform-discovery", platformIds],
    enabled: platformIds.length > 0,
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const groups = [];
      for (const id of platformIds) groups.push(await getGamesByPlatform(id, { limit: PAGE_SIZE, offset: pageParam, signal }));
      return { games: mergePlatformDiscovery(groups), hasMore: groups.some(group => group.length === PAGE_SIZE), offset: pageParam };
    },
    getNextPageParam: page => page.hasMore && page.offset < 5000 ? page.offset + PAGE_SIZE : undefined,
    staleTime: 30 * 60_000,
    retry: 1,
  });
  const unique = new Map(query.data?.pages.flatMap(page => page.games).map(game => [game.id, game]));
  const savedIds = new Set(backlog.data?.map(game => game.igdbId));
  const excludedIds = new Set([...savedIds].filter(id => !retainedIds.has(id)));
  return {
    ...query,
    savedIds,
    platformIds,
    preferences: state.selectedPlatformIds,
    games: backlog.data ? availableDiscoveryGames([...unique.values()], excludedIds, new Date().toISOString().slice(0, 10)) : [],
    loading: platformIds.length > 0 && (query.isPending || backlog.isPending),
    failed: query.isError || backlog.isError,
    retryAll: () => { void query.refetch(); void backlog.refetch(); },
  };
}
