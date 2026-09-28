import { deferTask } from "expo-server";

import { parseGameFactParams } from "@/lib/game-facts";
import { buildGameFacts, claimGameFacts, factsAreConfigured, readGameFacts } from "@/server/game-facts";
import { getAuthenticatedSupabaseRequest } from "@/server/supabase-request";

type Params = { id: string; locale: string };
const unavailable = { status: "unavailable", facts: [] };
function json(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(_request: Request, params: Params) {
  const parsed = parseGameFactParams(params);
  if (!parsed) return json({ error: "Invalid game or language" }, 400);
  try { return json(await readGameFacts(parsed.gameId, parsed.locale)); }
  catch (error) {
    console.warn("[game-facts] cache unavailable", { message: error instanceof Error ? error.message : "unknown" });
    return json(unavailable, 503);
  }
}

export async function POST(request: Request, params: Params) {
  const parsed = parseGameFactParams(params);
  if (!parsed) return json({ error: "Invalid game or language" }, 400);
  if (!factsAreConfigured() || !process.env.GEMINI_API_KEY) return json(unavailable, 503);
  try {
    const auth = await getAuthenticatedSupabaseRequest(request);
    if (!auth) return json({ error: "Authentication required" }, 401);
    const claim = await claimGameFacts(parsed.gameId, parsed.locale, auth.user.id);
    if (claim.status === "claimed" && claim.leaseId) {
      const leaseId = claim.leaseId;
      deferTask(() => buildGameFacts(parsed.gameId, parsed.locale, leaseId));
      return json({ status: "pending", facts: [] }, 202);
    }
    if (claim.status === "unavailable") return json(unavailable, 429);
    return json(await readGameFacts(parsed.gameId, parsed.locale));
  } catch (error) {
    console.warn("[game-facts] request failed", { message: error instanceof Error ? error.message : "unknown" });
    return json(unavailable, 503);
  }
}
