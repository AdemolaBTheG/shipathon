import { useIsFocused } from "expo-router";
import { useEffect, useRef } from "react";

import { createCollectionViewTracker } from "@/lib/discovery-analytics";
import { trackLifecycleEvent } from "@/services/lifecycle-events";

export function useCollectionAnalytics({
  source, collection, query, filter, sort, resultCount, totalCount, ready, failed, isPreview = false,
}: {
  source: "library" | "home_feed";
  collection: string | null;
  query: string;
  filter: string;
  sort: string;
  resultCount: number;
  totalCount: number;
  ready: boolean;
  failed: boolean;
  isPreview?: boolean;
}) {
  const focused = useIsFocused();
  const tracker = useRef(createCollectionViewTracker());
  useEffect(() => {
    if (!collection || !focused || !ready) return;
    const timer = setTimeout(() => {
      const outcome = tracker.current({
        // Raw input remains in memory solely for deduplication.
        key: JSON.stringify([collection, query.trim(), filter, sort]),
        focused,
        ready,
        failed,
        resultCount,
      });
      if (!outcome) return;
      trackLifecycleEvent(`${source}_${query.trim() ? "search_results" : "collection"}_${outcome}`, {
        collection,
        query_length: query.trim().length,
        filter,
        sort,
        result_count: resultCount,
        total_count: totalCount,
        is_preview: isPreview,
      });
    }, query.trim() ? 350 : 0);
    return () => clearTimeout(timer);
  }, [collection, failed, filter, focused, isPreview, query, ready, resultCount, sort, source, totalCount]);
}
