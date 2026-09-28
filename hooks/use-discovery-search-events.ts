import { useEffect, useRef } from "react";
import { useIsFocused } from "expo-router";

import { createDiscoverySearchTracker } from "@/lib/discovery-analytics";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

export function useDiscoverySearchEvents({
  source, browseId, query, enabled, search, visibleCount, availability, release, sort, inputSource = "manual",
}: {
  source: "search" | "genre" | "platform";
  inputSource?: "manual" | "link_resolution";
  browseId?: number | string;
  query: string;
  enabled: boolean;
  search: { isCurrentQuery: boolean; isLoading: boolean; isFetching: boolean; error: string | null; results: unknown[] };
  visibleCount: number;
  availability: string;
  release: string;
  sort: string;
}) {
  const isFocused = useIsFocused();
  const tracker = useRef(createDiscoverySearchTracker());
  useEffect(() => {
    // Keep the pending attempt intact while another route is covering this screen.
    if (!isFocused) return;
    for (const event of tracker.current({
      key: JSON.stringify([source, browseId, query.trim()]),
      enabled,
      current: search.isCurrentQuery,
      loading: search.isLoading,
      fetching: search.isFetching,
      failed: Boolean(search.error),
      resultCount: search.results.length,
    })) {
      trackLifecycleEvent(event, {
        source,
        input_source: inputSource,
        browse_id: browseId,
        query_length: query.trim().length,
        result_count: search.results.length,
        visible_result_count: visibleCount,
        availability_filter: availability,
        release_filter: release,
        sort,
      });
    }
  }, [availability, browseId, enabled, inputSource, isFocused, query, release, search.error, search.isCurrentQuery, search.isFetching, search.isLoading, search.results.length, sort, source, visibleCount]);
}
