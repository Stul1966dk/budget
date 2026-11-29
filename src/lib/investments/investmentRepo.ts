// Kun til serveren: bruger serverens Supabase klient (cookies) og kalder
// Yahoo, Google News og Claude.
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { fetchQuote } from "./yahooQuote";
import type { Holding, HoldingsSnapshot } from "./performanceFile";
import { fetchNews } from "./googleNews";
import { AiError, runAnalysis, runProfile } from "./investmentAi";
import type {
  Analysis,
  InvestmentDetail,
  InvestmentRow,
  InvestmentSummary,
  NewsItem,
  NewsPack,
  Period,
  Quote,
  Stance,
} from "./types";
import { isPeriod } from "./types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Fejl der må vises for brugeren. Databasefejl logges og vises aldrig rå. */
export class UserFacingError extends Error {}

function dbFail(where: string, error: { code?: string; message?: string }): never {
  console.error(`investments: ${where}:`, error.code, error.message);
  throw new UserFacingError("Databasen kunne ikke nås. Genindlæs siden og prøv igen.");
}

export const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, "da", { sensitivity: "base" });

/** Listen til venstre, linkrækken og oversigten. Deles af layout og side i samme request. */
export const loadInvestmentSummaries = cache(async (): Promise<InvestmentSummary[]> => {
  const supabase = await createClient();
  const [stocksRes, countsRes, analysesRes] = await Promise.all([
    supabase.from("investments").select("id, name, ticker, symbol, quote"),
    supabase.from("investment_news_counts").select("investment_id, period, item_count"),
    supabase
      .from("investment_analyses")
      .select("investment_id, period, stance:data->>stance, headline:data->>headline, createdAt:data->createdAt"),
  ]);
  if (stocksRes.error) dbFail("listen", stocksRes.error);
  if (countsRes.error) dbFail("antal nyheder", countsRes.error);
  if (analysesRes.error) dbFail("analyser", analysesRes.error);

  const counts = new Map<string, Partial<Record<Period, number>>>();
  for (const c of countsRes.data as { investment_id: string; period: number; item_count: number }[]) {
    if (!isPeriod(c.period)) continue;
    const m = counts.get(c.investment_id) ?? {};
    m[c.period] = c.item_count;
    counts.set(c.investment_id, m);
  }
  const latest = new Map<string, InvestmentSummary["latestAnalysis"]>();
  for (const a of analysesRes.data as unknown as {
    investment_id: string;
    stance: Stance;
    headline: string | null;
    createdAt: number | null;
  }[]) {
    const createdAt = Number(a.createdAt) || 0;
    const prev = latest.get(a.investment_id);
    if (!prev || createdAt > prev.createdAt) {
      latest.set(a.investment_id, { stance: a.stance, headline: a.headline ?? "", createdAt });
    }
  }
  return (stocksRes.data as Pick<InvestmentRow, "id" | "name" | "ticker" | "symbol" | "quote">[])
    .map((s) => ({
      id: s.id,
      name: s.name,
      ticker: s.ticker,
      symbol: s.symbol,
      quote: s.quote,
      newsCounts: counts.get(s.id) ?? {},
      latestAnalysis: latest.get(s.id) ?? null,
    }))
    .sort(byName);
});

export async function loadHoldings(supabase: Supabase): Promise<HoldingsSnapshot> {
  const { data, error } = await supabase
    .from("investment_holdings")
    .select("holdings, files, imported_at, links")
    .eq("id", 1)
    .single();
  if (error) dbFail("beholdningen", error);
  return {
    holdings: data.holdings as Holding[],
    files: data.files as number,
    importedAt: data.imported_at ? Date.parse(data.imported_at) : null,
    links: data.links as Record<string, string>,
  };
}

export async function loadInvestmentDetail(supabase: Supabase, id: string): Promise<InvestmentDetail | null> {
  const [stockRes, newsRes, analysesRes] = await Promise.all([
    supabase.from("investments").select("*").eq("id", id).maybeSingle(),
    supabase.from("investment_news").select("period, fetched_at, items").eq("investment_id", id),
    supabase.from("investment_analyses").select("period, data").eq("investment_id", id),
  ]);
  if (stockRes.error) dbFail("papiret", stockRes.error);
  if (newsRes.error) dbFail("nyheder", newsRes.error);
  if (analysesRes.error) dbFail("analyser", analysesRes.error);
  const row = stockRes.data as InvestmentRow | null;
  if (!row) return null;

  const news: InvestmentDetail["news"] = {};
  for (const n of newsRes.data as { period: number; fetched_at: string; items: NewsItem[] }[]) {
    if (isPeriod(n.period)) news[n.period] = { fetchedAt: Date.parse(n.fetched_at), items: n.items };
  }
  const analysis: InvestmentDetail["analysis"] = {};
  for (const a of analysesRes.data as { period: number; data: Analysis }[]) {
    if (isPeriod(a.period)) analysis[a.period] = a.data;
  }
  return {
    id: row.id,
    name: row.name,
    ticker: row.ticker,
    symbol: row.symbol,
    quote: row.quote,
    profile: row.profile,
    news,
    analysis,
  };
}

async function requireStock(supabase: Supabase, id: string): Promise<InvestmentRow> {
  const { data, error } = await supabase.from("investments").select("*").eq("id", id).maybeSingle();
  if (error) dbFail("papiret", error);
  if (!data) throw new UserFacingError("Papiret findes ikke længere på listen.");
  return data as InvestmentRow;
}

/**
 * Henter kursen for ét papir. Fejler opslaget, beholdes den gamle kurs.
 * Returnerer false, hvis kursen ikke kunne hentes.
 */
export async function refreshQuote(supabase: Supabase, row: InvestmentRow): Promise<boolean> {
  let q: Quote;
  try {
    q = await fetchQuote(row);
  } catch (err) {
    console.error(`investments: kursfejl (${row.name}):`, err instanceof Error ? err.message : err);
    return false;
  }
  const patch: Partial<InvestmentRow> = { updated_at: new Date().toISOString() };
  if (q.symbol) patch.symbol = q.symbol;
  if (q.price != null || !row.quote) patch.quote = q;
  const { error } = await supabase.from("investments").update(patch).eq("id", row.id);
  if (error) {
    console.error("investments: kunne ikke gemme kurs:", error.code, error.message);
    return false;
  }
  return q.price != null;
}

/** Henter kurser for alle (eller de valgte) papirer samtidig. */
export async function refreshQuotes(supabase: Supabase, ids?: string[]): Promise<number> {
  let query = supabase.from("investments").select("*");
  if (ids) query = query.in("id", ids);
  const { data, error } = await query;
  if (error) dbFail("kurser", error);
  const results = await Promise.all((data as InvestmentRow[]).map((r) => refreshQuote(supabase, r)));
  return results.filter((ok) => !ok).length;
}

export async function fetchAndSaveNews(supabase: Supabase, id: string, period: Period): Promise<number> {
  const row = await requireStock(supabase, id);
  const items = await fetchNews(row.name, period);
  const { error } = await supabase
    .from("investment_news")
    .upsert({ investment_id: id, period, fetched_at: new Date().toISOString(), items });
  if (error) dbFail("gem nyheder", error);
  return items.length;
}

export async function analyseAndSave(supabase: Supabase, id: string, period: Period): Promise<void> {
  const row = await requireStock(supabase, id);
  const { data, error } = await supabase
    .from("investment_news")
    .select("fetched_at, items")
    .eq("investment_id", id)
    .eq("period", period)
    .maybeSingle();
  if (error) dbFail("nyheder", error);
  const pack: NewsPack | undefined = data
    ? { fetchedAt: Date.parse(data.fetched_at), items: data.items as NewsItem[] }
    : undefined;
  const { analysis, items } = await runAnalysis(row, period, pack);
  const [a, n] = await Promise.all([
    supabase
      .from("investment_analyses")
      .upsert({ investment_id: id, period, data: analysis, created_at: new Date(analysis.createdAt).toISOString() }),
    supabase.from("investment_news").update({ items }).eq("investment_id", id).eq("period", period),
  ]);
  if (a.error) dbFail("gem analyse", a.error);
  if (n.error) dbFail("gem toner", n.error);
}

export async function profileAndSave(supabase: Supabase, id: string): Promise<void> {
  const row = await requireStock(supabase, id);
  const profile = await runProfile(row);
  const { error } = await supabase.from("investments").update({ profile }).eq("id", id);
  if (error) dbFail("gem beskrivelse", error);
}

/** Besked til brugeren for en fejl fra en af funktionerne ovenfor. */
export function describeError(err: unknown, fallback: string): string {
  if (err instanceof AiError || err instanceof UserFacingError) return err.message;
  if (err instanceof Error && err.name === "NewsFetchError") return err.message;
  console.error("investments: uventet fejl:", err);
  return fallback;
}
