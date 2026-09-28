import type { GameFactsResponse } from "./game-facts";
import {
  createLinkedTimeoutSignal,
  throwIfSignalAborted,
} from "./abort-signal";

const unavailable: GameFactsResponse = { status: "unavailable", facts: [] };

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    throwIfSignalAborted(signal);
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export async function fetchGameFacts({
  url,
  signal,
  getAccessToken,
  pollIntervalMs = 2000,
  pollTimeoutMs = 30_000,
}: {
  url: string;
  signal: AbortSignal;
  getAccessToken: () => Promise<string | null>;
  pollIntervalMs?: number;
  pollTimeoutMs?: number;
}): Promise<GameFactsResponse> {
  async function request(requestSignal: AbortSignal, token?: string): Promise<GameFactsResponse> {
    throwIfSignalAborted(requestSignal);
    const requestDeadline = createLinkedTimeoutSignal(requestSignal, 10_000);
    try {
      const response = await fetch(url, {
        method: token ? "POST" : "GET",
        signal: requestDeadline.signal,
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if ([401, 429, 503].includes(response.status)) return unavailable;
      if (!response.ok) throw new Error(`Facts request failed (${response.status})`);
      return response.json();
    } finally {
      requestDeadline.dispose();
    }
  }

  let result = await request(signal);
  if (result.status === "missing") {
    throwIfSignalAborted(signal);
    const token = await getAccessToken();
    throwIfSignalAborted(signal);
    if (!token) return unavailable;
    result = await request(signal, token);
  }
  if (result.status !== "pending") return result.status === "missing" ? unavailable : result;

  // The deadline also aborts an in-flight request, not just the delay between polls.
  const deadline = createLinkedTimeoutSignal(signal, pollTimeoutMs);
  try {
    while (result.status === "pending") {
      await wait(pollIntervalMs, deadline.signal);
      result = await request(deadline.signal);
    }
    // A lost/expired lease is recovered on a later visit, never by this polling loop.
    return result.status === "missing" ? unavailable : result;
  } catch (error) {
    throwIfSignalAborted(signal);
    if (deadline.timedOut()) return unavailable;
    throw error;
  } finally {
    deadline.dispose();
  }
}
