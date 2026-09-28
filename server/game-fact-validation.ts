import type { GameFact } from "../lib/game-facts";

export const WIKIPEDIA_LICENSE = "https://creativecommons.org/licenses/by-sa/4.0/";
export type FactSource = { id: string; title: string; url: string; text: string };
export type ReviewedFact = GameFact & { evidence: string; sourceId: string };

export function wikipediaTitle(value: string): string | null {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.hostname !== "en.wikipedia.org" || url.username || url.password || url.port) return null;
    if (!url.pathname.startsWith("/wiki/")) return null;
    const title = decodeURIComponent(url.pathname.slice(6)).replaceAll("_", " ");
    return title && title.length <= 200 && !title.includes(":") ? title : null;
  } catch { return null; }
}

export function extractDevelopmentSources(extract: string, title: string, revision: number): FactSource[] {
  const parts = extract.split(/\n\s*(={2,6})\s*([^=\n]+?)\s*\1\s*\n/g);
  const sources: FactSource[] = [];
  let eligible = false;
  let spoilerSection = false;
  let section = "";
  for (let i = 1; i < parts.length; i += 3) {
    const level = parts[i].length;
    const heading = parts[i + 1].trim();
    if (level === 2) {
      eligible = /^(development|production|design|audio|music|soundtrack)(\b|$)/i.test(heading);
      section = heading;
    }
    spoilerSection = /\b(story|plot|ending|characters|secrets|synopsis)\b/i.test(heading);
    if (!eligible || spoilerSection) continue;
    for (const paragraph of (parts[i + 2] ?? "").split(/\n\s*\n|\n/)) {
      const text = paragraph.trim();
      if (text.length < 90 || text.length > 3500 || sources.length >= 12) continue;
      sources.push({ id: `source-${sources.length + 1}`, title: `${title} · ${section}`, url: `https://en.wikipedia.org/w/index.php?oldid=${revision}`, text });
    }
  }
  // Keep the model's input cost bounded even for unusually long development sections.
  let size = 0;
  return sources.filter((source) => (size += source.text.length) <= 14000);
}

function normalized(value: string) { return value.normalize("NFKC").replace(/\s+/g, " ").trim(); }

export function validateGeneratedFacts(value: unknown, sources: FactSource[]): ReviewedFact[] {
  if (!value || typeof value !== "object" || !('facts' in value) || !Array.isArray(value.facts)) return [];
  const seen = new Set<string>();
  return value.facts.slice(0, 3).flatMap((fact: Record<string, unknown>, index) => {
    if (!fact || typeof fact !== "object") return [];
    const { title, text, sourceId, evidence, spoiler } = fact;
    if (typeof title !== "string" || typeof text !== "string" || typeof sourceId !== "string" || typeof evidence !== "string" || spoiler !== false) return [];
    const source = sources.find((item) => item.id === sourceId);
    const quote = normalized(evidence);
    if (!source || !title.trim() || title.length > 80 || text.trim().length < 40 || text.length > 320 || quote.length < 40 || quote.length > 1600) return [];
    if (!normalized(source.text).includes(quote) || seen.has(normalized(text).toLowerCase())) return [];
    seen.add(normalized(text).toLowerCase());
    return [{ id: `fact-${index + 1}`, title: title.trim(), text: text.trim(), sourceId, evidence: quote, sourceTitle: source.title,
      sourceUrl: source.url, licenseUrl: WIKIPEDIA_LICENSE, spoiler: false as const }];
  });
}
