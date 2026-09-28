export const GAME_FACTS_VERSION = 1;
export const GAME_FACT_LOCALES = ["en", "de", "fr", "es"] as const;
export type GameFactLocale = (typeof GAME_FACT_LOCALES)[number];

export type GameFact = {
  id: string;
  title: string;
  text: string;
  sourceTitle: string;
  sourceUrl: string;
  licenseUrl: string;
  spoiler: false;
};

export type GameFactsResponse = {
  status: "missing" | "pending" | "ready" | "empty" | "unavailable";
  facts: GameFact[];
  generatedAt?: string;
};

export function getGameFactLocale(language: string): GameFactLocale {
  const locale = language.split(/[-_]/)[0];
  return GAME_FACT_LOCALES.includes(locale as GameFactLocale)
    ? (locale as GameFactLocale)
    : "en";
}

export function parseGameFactParams(params: { id: string; locale: string }) {
  const gameId = Number(params.id);
  if (!/^\d+$/.test(params.id) || !Number.isSafeInteger(gameId) || gameId < 1 || gameId > 2_147_483_647) return null;
  if (!GAME_FACT_LOCALES.includes(params.locale as GameFactLocale)) return null;
  return { gameId, locale: params.locale as GameFactLocale };
}

export function shouldCycleFact(translation: number, velocity: number, width: number) {
  "worklet";
  return Math.abs(translation) > width * 0.24 || (Math.abs(translation) > 12 && Math.abs(velocity) > 650);
}

export function factPosition(index: number, activeIndex: number, count: number) {
  "worklet";
  return (index - activeIndex + count) % count;
}
