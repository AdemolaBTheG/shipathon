import type { GameSearchResult } from "@/lib/igdb";

export function discoveryPlatformIds(preferences: readonly string[]) {
  return [...new Set(preferences.filter(id => ["playstation", "xbox", "switch", "pc", "mobile"].includes(id)).map(id => id === "switch" ? "nintendo" : id))].sort();
}

// Interleave platform rankings so a single platform cannot dominate the rail.
export function mergePlatformDiscovery(groups: readonly GameSearchResult[][]) {
  const games = new Map<number, GameSearchResult>();
  const length = Math.max(0, ...groups.map(group => group.length));
  for (let index = 0; index < length; index++) {
    for (const group of groups) {
      const game = group[index];
      if (game && !games.has(game.id)) games.set(game.id, game);
    }
  }
  return [...games.values()];
}

export function availableDiscoveryGames(games: readonly GameSearchResult[], savedIds: ReadonlySet<number>, today: string) {
  return games.filter(game => !savedIds.has(game.id) && !!game.releaseDate && game.releaseDate <= today);
}
