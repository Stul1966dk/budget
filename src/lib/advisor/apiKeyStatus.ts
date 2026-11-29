// Kun til serveren: tjekker om Anthropic stadig godkender ANTHROPIC_API_KEY,
// så appen kan advare, før man løber ind i en fejl midt i en AI analyse.
import { createHash } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { unstable_cache } from "next/cache";

export type ApiKeyStatus = "ok" | "missing" | "rejected" | "unknown";

/**
 * Kun 401 og 403 betyder, at selve nøglen er problemet (udløbet, slettet,
 * spærret eller forkert). Netværksfejl og serverfejl hos Anthropic giver
 * "unknown" og dermed ingen advarsel - det er ikke nøglens skyld.
 */
export function classifyApiKeyError(err: unknown): ApiKeyStatus {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return "rejected";
  }
  return "unknown";
}

async function probe(apiKey: string): Promise<ApiKeyStatus> {
  try {
    // Opslag i modellisten koster ikke noget.
    await new Anthropic({ apiKey, maxRetries: 0, timeout: 8000 }).models.list({ limit: 1 });
    return "ok";
  } catch (err) {
    const status = classifyApiKeyError(err);
    // Et svar vi ikke kan bruge gemmes ikke, så næste visning prøver igen.
    if (status === "unknown") throw err;
    return status;
  }
}

/**
 * Status gemmes i 10 minutter, så sidevisninger ikke venter på Anthropic.
 * Nøglen selv gemmes aldrig - kun et fingeraftryk indgår i cachenøglen, så en
 * ny nøgle tjekkes med det samme.
 */
export async function getApiKeyStatus(): Promise<ApiKeyStatus> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return "missing";
  const fingerprint = createHash("sha256").update(apiKey).digest("hex").slice(0, 16);
  try {
    return await unstable_cache(() => probe(apiKey), ["anthropic-key-status", fingerprint], {
      revalidate: 10 * 60,
    })();
  } catch (err) {
    console.error("getApiKeyStatus: kunne ikke tjekke nøglen:", err instanceof Error ? err.name : err);
    return "unknown";
  }
}
