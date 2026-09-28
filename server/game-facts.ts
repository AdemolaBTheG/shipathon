import { createClient } from "@supabase/supabase-js";

import { GAME_FACTS_VERSION, type GameFactLocale, type GameFactsResponse } from "../lib/game-facts";
import { FactGenerationError, GAME_FACT_MODEL, generateFactsFromSources, loadFactSources } from "./game-fact-generator";
import type { ReviewedFact } from "./game-fact-validation";

export function factsAreConfigured() {
  return Boolean((process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY) && (process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL));
}

function factsDatabase() {
  const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new FactGenerationError("database_not_configured");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false }, global: {
    fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(5000) }),
  } });
}

export async function readGameFacts(gameId: number, locale: GameFactLocale): Promise<GameFactsResponse> {
  if (!factsAreConfigured()) return { status: "unavailable", facts: [] };
  const { data, error } = await factsDatabase().from("game_fact_sets").select("status,facts,review_status,generated_at,lease_until,retry_after,attempts")
    .eq("game_id", gameId).eq("locale", locale).eq("content_version", GAME_FACTS_VERSION).maybeSingle();
  if (error) throw new FactGenerationError(`database_${error.code}`);
  if (!data) return { status: "missing", facts: [] };
  if (data.review_status === "rejected") return { status: "empty", facts: [] };
  if (data.status === "ready" && ["ai-reviewed", "human-reviewed"].includes(data.review_status)) {
    return { status: "ready", generatedAt: data.generated_at, facts: (data.facts as ReviewedFact[]).map(({ evidence: _evidence, sourceId: _sourceId, ...fact }) => fact) };
  }
  if (data.status === "empty") return { status: "empty", facts: [] };
  if (data.status === "pending" && Date.parse(data.lease_until) > Date.now()) return { status: "pending", facts: [] };
  const retryable = data.attempts < 3 && (!data.retry_after || Date.parse(data.retry_after) <= Date.now());
  return { status: retryable ? "missing" : "unavailable", facts: [] };
}

export async function claimGameFacts(gameId: number, locale: GameFactLocale, userId: string) {
  const { data, error } = await factsDatabase().rpc("claim_game_facts", { p_game_id: gameId, p_locale: locale, p_version: GAME_FACTS_VERSION, p_user_id: userId });
  if (error) throw new FactGenerationError(`claim_${error.code}`);
  return data as { status: "claimed" | "pending" | "ready" | "empty" | "unavailable"; leaseId?: string };
}

export async function buildGameFacts(gameId: number, locale: GameFactLocale, leaseId: string) {
  const database = factsDatabase();
  const signal = AbortSignal.timeout(24_000);
  let patch: Record<string, unknown>;
  try {
    const game = await loadFactSources(gameId, signal);
    const facts = game ? await generateFactsFromSources(game.name, game.sources, locale, signal) : [];
    patch = { status: facts.length ? "ready" : "empty", facts, review_status: "ai-reviewed", model: GAME_FACT_MODEL, generated_at: new Date().toISOString(), error_code: null, retry_after: null };
  } catch (error) {
    const code = signal.aborted ? "deadline_exceeded" : error instanceof FactGenerationError ? error.code : "generation_failed";
    console.warn("[game-facts] generation failed", { gameId, locale, code });
    patch = { status: "failed", error_code: code, retry_after: new Date(Date.now() + 86_400_000).toISOString() };
  }
  // A worker that outlives its lease must never overwrite a newer result.
  const { error } = await database.from("game_fact_sets").update({ ...patch, lease_id: null, lease_until: null, updated_at: new Date().toISOString() })
    .eq("game_id", gameId).eq("locale", locale).eq("content_version", GAME_FACTS_VERSION).eq("lease_id", leaseId).eq("status", "pending");
  if (error) console.warn("[game-facts] could not finish lease", { gameId, locale, code: error.code });
}
