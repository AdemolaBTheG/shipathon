import type { IncomingGameRecommendation } from "@/services/game-recommendations";

// Set to false to use the live inbox in development. Always off in release builds.
export const RECOMMENDATION_DEMO_ENABLED = __DEV__ && true;

const previewRecommendations: IncomingGameRecommendation[] = [
  {
    id: "preview-recommendation-hades",
    createdAt: "2026-09-06T12:00:00.000Z",
    sender: { id: "preview-friend-ademola", displayName: "Ademola", avatarUrl: null },
    note: "This has your name all over it. Quick runs, great combat, and a soundtrack you'll keep coming back for.",
    game: {
      id: 113112,
      name: "Hades",
      slug: "hades",
      coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co39vc.jpg",
      releaseDate: "2020-09-17",
      platforms: ["PC", "Nintendo Switch"],
      genres: ["Role-playing (RPG)", "Hack and slash/Beat 'em up"],
      gameModes: ["Single player"],
    },
  },
  {
    id: "preview-recommendation-portal",
    createdAt: "2026-09-06T11:00:00.000Z",
    sender: { id: "preview-friend-lewis", displayName: "Lewis", avatarUrl: null },
    note: "We should play the co-op campaign together this weekend. The puzzles get properly ridiculous once you have four portals to work with.\n\nNo need to rush it either. One chapter and a catch-up sounds like a good evening.",
    game: {
      id: 72,
      name: "Portal 2",
      slug: "portal-2",
      coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co1rs4.jpg",
      releaseDate: "2011-04-19",
      platforms: ["PC", "PlayStation 3", "Xbox 360"],
      genres: ["Puzzle", "Platform"],
      gameModes: ["Single player", "Co-operative"],
    },
  },
  {
    id: "preview-recommendation-elden-ring",
    createdAt: "2026-09-06T10:00:00.000Z",
    sender: { id: "preview-friend-maya", displayName: "Maya", avatarUrl: null },
    note: "",
    game: {
      id: 119133,
      name: "Elden Ring",
      slug: "elden-ring",
      coverUrl: "https://images.igdb.com/igdb/image/upload/t_cover_big/co4jni.jpg",
      releaseDate: "2022-02-25",
      platforms: ["PC", "PlayStation 5", "Xbox Series X|S"],
      genres: ["Role-playing (RPG)", "Adventure"],
      gameModes: ["Single player", "Multiplayer"],
    },
  },
];

const respondedIds = new Set<string>();

export function isPreviewRecommendation(id: string) {
  return id.startsWith("preview-recommendation-");
}

export function getPreviewRecommendations(): IncomingGameRecommendation[] {
  return RECOMMENDATION_DEMO_ENABLED
    ? previewRecommendations.filter((item) => !respondedIds.has(item.id))
    : [];
}

export function respondToPreviewRecommendation(id: string) {
  if (
    !RECOMMENDATION_DEMO_ENABLED ||
    !previewRecommendations.some((item) => item.id === id)
  ) {
    throw new Error("Recommendation preview is unavailable.");
  }
  respondedIds.add(id);
  return { added: false };
}

export function resetPreviewRecommendations() {
  respondedIds.clear();
  return getPreviewRecommendations();
}
