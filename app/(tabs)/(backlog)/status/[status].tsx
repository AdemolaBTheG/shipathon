import { trackLifecycleEvent } from "@/services/lifecycle-events";
import { useCollectionAnalytics } from "@/hooks/use-collection-analytics";
import { Text } from "@/components/Themed";
import { GameCollectionList } from "@/components/game-collection-list";
import { statusOptions } from "@/components/status-options";
import { colors, theme } from "@/constants/theme";
import { withPreviewBacklog } from "@/constants/backlog-preview";
import { getBacklog } from "@/db/repository";
import type { BacklogStatus } from "@/db/schema";
import { useLocalSearchParams, useNavigation } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { SymbolView } from "expo-symbols";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  type NativeSyntheticEvent,
  StyleSheet,
  type TextInputChangeEventData,
  View,
} from "react-native";
import {
  type BacklogSourceFilter,
  matchesBacklogSource,
} from "@/lib/backlog-filters";
import {
  createFilterAction,
  createFilterSubmenu,
  createHeaderFilterMenu,
} from "@/lib/header-filter-menu";
import { createHeaderRightOptions } from "@/lib/header-item-options";
import type { CollectionView } from "@/lib/game-collection-layout";

type BacklogGame = Awaited<ReturnType<typeof getBacklog>>[number];
type RatingFilter = "all" | "rated" | "unrated";
type LibrarySort = "added" | "rating" | "title";

function isBacklogStatus(value: string | undefined): value is BacklogStatus {
  return statusOptions.some((option) => option.value === value);
}

export default function StatusGamesScreen() {
  const { i18n, t } = useTranslation();
  const { status: statusParam } = useLocalSearchParams<{ status: string }>();
  const status = statusParam === "all" ? "all" : isBacklogStatus(statusParam) ? statusParam : null;
  const statusOption = statusOptions.find((option) => option.value === status);
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const [games, setGames] = useState<BacklogGame[]>([]);
  const [loadedStatus, setLoadedStatus] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [collectionView, setCollectionView] = useState<CollectionView>("grid");
  const [query, setQuery] = useState("");
  const [ratingFilter, setRatingFilter] = useState<RatingFilter>("all");
  const [sort, setSort] = useState<LibrarySort>("added");
  const [sourceFilter, setSourceFilter] = useState<BacklogSourceFilter>("all");
  const normalizedQuery = query.trim().toLocaleLowerCase(i18n.language);
  const filteredGames = useMemo(() => {
    const filtered = games.filter((game) => {
      const matchesQuery =
        !normalizedQuery ||
        game.name.toLocaleLowerCase(i18n.language).includes(normalizedQuery);
      const matchesRating =
        ratingFilter === "all" ||
        (ratingFilter === "rated" && game.backlog.rating !== null) ||
        (ratingFilter === "unrated" && game.backlog.rating === null);

      return (
        matchesQuery &&
        matchesRating &&
        matchesBacklogSource(game.backlog.sourceUrl, sourceFilter)
      );
    });

    return [...filtered].sort((left, right) => {
      if (sort === "title") {
        return left.name.localeCompare(right.name, i18n.language);
      }
      if (sort === "rating") {
        return (right.backlog.rating ?? -1) - (left.backlog.rating ?? -1);
      }
      return right.backlog.addedAt.getTime() - left.backlog.addedAt.getTime();
    });
  }, [games, i18n.language, normalizedQuery, ratingFilter, sort, sourceFilter]);

  useCollectionAnalytics({
    source: "library", collection: status, query,
    filter: `${ratingFilter}:${sourceFilter}`, sort,
    resultCount: filteredGames.length, totalCount: games.length,
    ready: loadedStatus === status, failed: loadFailed,
    isPreview: games.some((game) => game.backlog.id.startsWith("preview-backlog-")),
  });

  useLayoutEffect(() => {
    const label = status === "all" ? t("All games") : statusOption ? t(statusOption.label) : t("Library");

    navigation.setOptions({
      title: label,
      headerSearchBarOptions: {
        autoCapitalize: "none",
        hideWhenScrolling: false,
        placeholder: t("Search {{label}}", { label }),
        onCancelButtonPress: () => setQuery(""),
        onChangeText: (event: NativeSyntheticEvent<TextInputChangeEventData>) =>
          setQuery(event.nativeEvent.text),
      },
      ...createHeaderRightOptions(() => [
        {
          type: "menu",
          label: t("Collection view"),
          accessibilityLabel: t("Collection view"),
          icon: {
            type: "sfSymbol",
            name:
              collectionView === "shelf" ? "books.vertical" : "square.grid.2x2",
          },
          menu: {
            title: t("Collection view"),
            items: [
              createFilterAction({
                label: t("Grid"),
                icon: { type: "sfSymbol", name: "square.grid.2x2" },
                selected: collectionView === "grid",
                onPress: () => { if (collectionView !== "grid") trackLifecycleEvent("library_view_changed", { collection: status, filter: "collectionView", value: "grid" }); setCollectionView("grid"); },
              }),
              createFilterAction({
                label: t("Shelf"),
                icon: { type: "sfSymbol", name: "books.vertical" },
                selected: collectionView === "shelf",
                onPress: () => { if (collectionView !== "shelf") trackLifecycleEvent("library_view_changed", { collection: status, filter: "collectionView", value: "shelf" }); setCollectionView("shelf"); },
              }),
            ],
          },
        },
        createHeaderFilterMenu({
          active:
            ratingFilter !== "all" ||
            sort !== "added" ||
            sourceFilter !== "all",
          items: [
            createFilterSubmenu({
              icon: { name: "star", type: "sfSymbol" },
              label: t("Rating"),
              items: [
                createFilterAction({
                  label: t("All games"),
                  onPress: () => { if (ratingFilter !== "all") trackLifecycleEvent("library_filter_changed", { collection: status, filter: "ratingFilter", value: "all" }); setRatingFilter("all"); },
                  selected: ratingFilter === "all",
                }),
                createFilterAction({
                  label: t("Rated"),
                  onPress: () => { if (ratingFilter !== "rated") trackLifecycleEvent("library_filter_changed", { collection: status, filter: "ratingFilter", value: "rated" }); setRatingFilter("rated"); },
                  selected: ratingFilter === "rated",
                }),
                createFilterAction({
                  label: t("Not rated"),
                  onPress: () => { if (ratingFilter !== "unrated") trackLifecycleEvent("library_filter_changed", { collection: status, filter: "ratingFilter", value: "unrated" }); setRatingFilter("unrated"); },
                  selected: ratingFilter === "unrated",
                }),
              ],
            }),
            createFilterSubmenu({
              icon: { name: "link", type: "sfSymbol" },
              label: t("Source"),
              items: [
                ...(
                  [
                    ["all", t("All sources")],
                    ["tiktok", "TikTok"],
                    ["youtube", "YouTube"],
                    ["instagram", "Instagram"],
                    ["other-link", t("Other links")],
                    ["manual", t("Added manually")],
                  ] as const
                ).map(([value, label]) =>
                  createFilterAction({
                    label,
                    onPress: () => { if (sourceFilter !== value) trackLifecycleEvent("library_filter_changed", { collection: status, filter: "sourceFilter", value: value }); setSourceFilter(value); },
                    selected: sourceFilter === value,
                  }),
                ),
              ],
            }),
            createFilterSubmenu({
              icon: { name: "arrow.up.arrow.down", type: "sfSymbol" },
              label: t("Sort by"),
              items: [
                createFilterAction({
                  label: t("Recently added"),
                  onPress: () => { if (sort !== "added") trackLifecycleEvent("library_filter_changed", { collection: status, filter: "sort", value: "added" }); setSort("added"); },
                  selected: sort === "added",
                }),
                createFilterAction({
                  label: t("Highest rated"),
                  onPress: () => { if (sort !== "rating") trackLifecycleEvent("library_filter_changed", { collection: status, filter: "sort", value: "rating" }); setSort("rating"); },
                  selected: sort === "rating",
                }),
                createFilterAction({
                  label: t("Title"),
                  onPress: () => { if (sort !== "title") trackLifecycleEvent("library_filter_changed", { collection: status, filter: "sort", value: "title" }); setSort("title"); },
                  selected: sort === "title",
                }),
              ],
            }),
          ],
          tintColor: colors.primary,
          title: t("{{label}} filters", { label }),
        }),
      ]),
    });
  }, [
    collectionView,
    navigation,
    ratingFilter,
    sort,
    sourceFilter,
    statusOption,
    status,
    t,
  ]);

  useEffect(() => {
    if (!isFocused || !status) return;

    let active = true;

    void getBacklog().then((items) => {
      if (!active) return;
      setLoadFailed(false);
      setLoadedStatus(status);
      setGames(
        withPreviewBacklog(items).filter(
          (game) => status === "all" || game.backlog.status === status,
        ),
      );
    }).catch(() => {
      if (!active) return;
      setLoadFailed(true);
      setLoadedStatus(status);
    });

    return () => {
      active = false;
    };
  }, [isFocused, status]);

  return (
    <GameCollectionList
      games={filteredGames}
      view={collectionView}
      onGameSelected={(game) => trackLifecycleEvent("library_game_selected", {
        game_id: game.igdbId, collection: status, view: collectionView,
        query_length: query.trim().length, result_position: filteredGames.findIndex((item) => item.igdbId === game.igdbId) + 1,
        is_preview: games.some((item) => item.backlog.id.startsWith("preview-backlog-")),
      })}
      emptyState={
        <View style={styles.emptyState}>
          {normalizedQuery ? (
            <>
              <SymbolView
                name={{ android: "search_off", ios: "magnifyingglass" }}
                size={40}
                tintColor={colors.textMuted}
              />
              <Text style={styles.emptyTitle}>{t("No matching games")}</Text>
              <Text style={styles.emptyText}>
                {t("Try searching with a different title.")}
              </Text>
            </>
          ) : (
            <>
              <SymbolView
                name={
                  statusOption?.icon ?? {
                    android: "bookmark",
                    ios: "bookmark",
                  }
                }
                size={64}
                tintColor={colors.textMuted}
              />
              <Text style={styles.emptyTitle}>{t("No games here yet")}</Text>
              <Text style={styles.emptyText}>
                {status === "all" ? t("Save your first game to start your library.") : t("Change a game’s status and it will appear here.")}
              </Text>
            </>
          )}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  emptyState: {
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 32,
    paddingTop: 96,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: theme.size.xl,
    fontWeight: "700",
    paddingTop: 4,
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: theme.size.md,
    textAlign: "center",
  },
});
