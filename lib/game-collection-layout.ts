export type CollectionView = "grid" | "shelf";

export type CollectionGame = {
  igdbId: number;
  name: string;
  coverUrl: string | null;
};

export function getCollectionLayout(
  width: number,
  fontScale: number,
  view: CollectionView,
) {
  const contentWidth = Math.min(Math.max(width, 0), 720);
  const columns = view === "shelf" && (width < 350 || fontScale > 1.4) ? 2 : 3;
  const gap = view === "shelf" ? 18 : 10;
  const padding = 16;
  const slotWidth = Math.max(
    1,
    (contentWidth - padding * 2 - gap * (columns - 1)) / columns,
  );
  const coverWidth =
    view === "shelf" ? Math.floor(slotWidth - 6) : Math.floor(slotWidth);
  const coverHeight = Math.round(
    Math.max(1, coverWidth) * (view === "shelf" ? 1.5 : 4 / 3),
  );
  return {
    columns,
    contentWidth,
    gap,
    padding,
    slotWidth,
    coverWidth: Math.max(1, coverWidth),
    coverHeight,
  };
}

export function groupCollectionGames<T>(
  games: readonly T[],
  columns: number,
): T[][] {
  if (!Number.isInteger(columns) || columns < 1)
    throw new RangeError("Columns must be a positive integer");
  const rows: T[][] = [];
  for (let index = 0; index < games.length; index += columns) {
    rows.push(games.slice(index, index + columns));
  }
  return rows;
}

export function getShelfRowWidth(
  layout: ReturnType<typeof getCollectionLayout>,
  gameCount: number,
) {
  const slots = Math.min(layout.columns, Math.max(0, Math.floor(gameCount)));
  if (slots === 0) return 0;
  return Math.min(
    layout.contentWidth,
    layout.padding * 2 + slots * layout.slotWidth + (slots - 1) * layout.gap,
  );
}
