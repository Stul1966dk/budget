import Anthropic from "@anthropic-ai/sdk";
import { buildAnalysisPrompt, buildProfilePrompt } from "./analysisPrompt";
import type { Analysis, NewsItem, NewsPack, Period, Profile, Tone } from "./types";

// AI analyse og virksomhedsbeskrivelse med Claude. Kører kun på serveren;
// ANTHROPIC_API_KEY læses fra miljøet og sendes aldrig til browseren.

export const INVESTMENT_MODEL = "claude-opus-5-5";
const MODEL_LABEL = `Claude API (${INVESTMENT_MODEL})`;
const MAX_HEADLINES = 80;

/** Fejl med en dansk besked, der kan vises direkte i brugerfladen. */
export class AiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiError";
  }
}

export function parseJsonReply(text: string): Record<string, unknown> {
  let t = text.trim();
  const fenced = t.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/);
  if (fenced) t = fenced[1];
  else {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) t = t.slice(a, b + 1);
  }
  let data: unknown;
  try {
    data = JSON.parse(t);
  } catch {
    throw new AiError("AI svaret kunne ikke læses som JSON. Prøv igen.");
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new AiError("AI svaret havde ikke den forventede form. Prøv igen.");
  }
  return data as Record<string, unknown>;
}

async function askClaude(prompt: string, effort: "low" | "medium"): Promise<Record<string, unknown>> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) {
    throw new AiError(
      "Der er ingen Claude API nøgle på serveren. Tilføj ANTHROPIC_API_KEY i .env.local eller på Vercel, og prøv igen.",
    );
  }
  const client = new Anthropic({ apiKey });
  let resp: Anthropic.Message;
  try {
    resp = await client.messages.create({
      model: INVESTMENT_MODEL,
      max_tokens: 16000,
      output_config: { effort },
      messages: [{ role: "user", content: prompt }],
    });
  } catch (err) {
    // Beskeden fra SDK'et kan indeholde detaljer om kaldet - den logges uden
    // nøglen (SDK'et skriver den aldrig i fejlbeskeden) og vises ikke rå.
    console.error(
      "investmentAi: Claude kaldet fejlede:",
      err instanceof Anthropic.APIError ? `${err.status ?? "ingen status"} ${err.constructor.name}` : String(err),
    );
    if (err instanceof Anthropic.AuthenticationError) {
      throw new AiError("Claude API nøglen blev afvist. Tjek ANTHROPIC_API_KEY i .env.local eller på Vercel.");
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AiError("Claude API er overbelastet eller jeres grænse er nået. Prøv igen om lidt.");
    }
    if (err instanceof Anthropic.APIConnectionError) {
      throw new AiError("Kunne ikke komme i kontakt med Claude API. Tjek internetforbindelsen og prøv igen.");
    }
    if (err instanceof Anthropic.APIError && err.status) {
      throw new AiError(`Claude API svarede med fejl ${err.status}. Prøv igen om lidt.`);
    }
    throw new AiError("Claude API kunne ikke kaldes. Prøv igen om lidt.");
  }
  if (resp.stop_reason === "refusal") {
    throw new AiError("Claude afviste at lave analysen ud fra disse overskrifter.");
  }
  if (resp.stop_reason === "max_tokens") {
    throw new AiError("AI svaret blev for langt og blev afbrudt. Vælg en kortere periode.");
  }
  const text = resp.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return parseJsonReply(text);
}

const strs = (x: unknown, max = 5) =>
  Array.isArray(x) ? x.filter((s): s is string => typeof s === "string" && s.trim() !== "").slice(0, max) : [];

const STANCES = ["positiv", "neutral", "negativ"] as const;
const CONFIDENCES = ["lav", "middel", "høj"] as const;
const TONES: Tone[] = ["+", "-", "0"];

/**
 * Tjekker hvert felt i AI svaret som run_analysis() i Aktieradar og sætter
 * tonen på de overskrifter, AI'en har vurderet. Returnerer både analysen og
 * nyhederne med tone.
 */
export function normalizeAnalysis(
  r: Record<string, unknown>,
  pack: NewsPack,
  items: NewsItem[],
  now: number,
): { analysis: Analysis; items: NewsItem[] } {
  const tones = new Map<string, Tone>();
  for (const t of Array.isArray(r.tones) ? r.tones : []) {
    if (!t || typeof t !== "object") continue;
    const i = Number((t as { i?: unknown }).i);
    const tone = (t as { t?: unknown }).t as Tone;
    if (Number.isInteger(i) && i >= 0 && i < items.length && TONES.includes(tone)) {
      tones.set(items[i].title, tone);
    }
  }
  const withTones = pack.items.map((it) => (tones.has(it.title) ? { ...it, tone: tones.get(it.title) } : it));

  const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(v as T) ? (v as T) : fallback;

  return {
    analysis: {
      stance: pick(r.stance, STANCES, "neutral"),
      confidence: pick(r.confidence, CONFIDENCES, "middel"),
      headline: String(r.headline ?? ""),
      summary: String(r.summary ?? ""),
      drivers: strs(r.drivers),
      risks: strs(r.risks),
      outlook: String(r.outlook ?? ""),
      watch: strs(r.watch),
      createdAt: now,
      basedOn: items.length,
      newsFetchedAt: pack.fetchedAt ?? null,
      by: MODEL_LABEL,
    },
    items: withTones,
  };
}

export async function runAnalysis(
  stock: { name: string; ticker: string },
  period: Period,
  pack: NewsPack | undefined,
): Promise<{ analysis: Analysis; items: NewsItem[] }> {
  if (!pack || !pack.items.length) throw new AiError("Hent nyheder for perioden først.");
  const items = pack.items.slice(0, MAX_HEADLINES);
  const r = await askClaude(buildAnalysisPrompt(stock, period, items), "medium");
  return normalizeAnalysis(r, pack, items, Date.now());
}

export function normalizeProfile(r: Record<string, unknown>, now: number): Profile {
  const st = (k: string) => String(r[k] ?? "").trim().slice(0, 600);
  const offers = Array.isArray(r.offerings) ? r.offerings : [];
  return {
    summary: st("summary"),
    hq: st("hq"),
    sector: st("sector"),
    founded: st("founded"),
    exchange: st("exchange"),
    note: st("note"),
    offerings: offers
      .map((o) => String(o ?? "").trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 6),
    createdAt: now,
    by: MODEL_LABEL,
  };
}

export async function runProfile(stock: { name: string; ticker: string }): Promise<Profile> {
  const r = await askClaude(buildProfilePrompt(stock), "low");
  return normalizeProfile(r, Date.now());
}
