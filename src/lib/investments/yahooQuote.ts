import type { Quote } from "./types";

// Kurser fra Yahoo Finance. Ingen nøgle, men Yahoo afviser kald uden en
// almindelig browser User-Agent. Kaldes kun fra serveren (Yahoo tillader
// ikke kald direkte fra browseren).

const YF_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36",
};

const ALLOWED_TYPES = new Set(["EQUITY", "ETF", "MUTUALFUND"]);

type SearchQuote = { symbol: string; quoteType?: string };

async function yfGet(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: YF_HEADERS,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Yahoo Finance svarede ${res.status}`);
  return res.json();
}

export async function yfSearch(q: string): Promise<SearchQuote[]> {
  const params = new URLSearchParams({ q, quotesCount: "10", newsCount: "0" });
  const data = (await yfGet(`https://query1.finance.yahoo.com/v1/finance/search?${params}`)) as {
    quotes?: { symbol?: unknown; quoteType?: unknown }[];
  };
  return (data.quotes ?? []).flatMap((x) =>
    typeof x.symbol === "string" && x.symbol && ALLOWED_TYPES.has(String(x.quoteType))
      ? [{ symbol: x.symbol, quoteType: String(x.quoteType) }]
      : [],
  );
}

/** "NOVO B" -> "NOVO-B", "dkigi.co" -> "DKIGI-CO". */
export function normalizeTicker(ticker: string): string {
  return ticker.trim().toUpperCase().replace(/[\s.]+/g, "-");
}

/**
 * Vælger symbolet blandt søgeresultaterne: præcis lig tickeren, ellers det
 * første der starter med ticker + "." (NOVO-B -> NOVO-B.CO), ellers det første.
 */
export function pickSymbol(quotes: SearchQuote[], ticker: string): string | null {
  const t = normalizeTicker(ticker);
  if (t) {
    const exact = quotes.find((q) => q.symbol.toUpperCase() === t);
    if (exact) return exact.symbol;
    const prefixed = quotes.find((q) => q.symbol.toUpperCase().startsWith(t + "."));
    if (prefixed) return prefixed.symbol;
  }
  return quotes[0]?.symbol ?? null;
}

export async function resolveSymbol(name: string, ticker: string): Promise<string | null> {
  let quotes = await yfSearch(name);
  const t = normalizeTicker(ticker);
  if (!quotes.length && t) quotes = await yfSearch(t);
  return pickSymbol(quotes, ticker);
}

type ChartResult = {
  meta: {
    regularMarketPrice?: number;
    regularMarketTime?: number;
    currency?: string;
    exchangeName?: string;
  };
  timestamp?: number[];
  indicators?: { quote?: { close?: (number | null)[] }[] };
};

const utcDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

/**
 * Beregner kurs og ændringer ud fra Yahoos daglige lukkekurser:
 * - Dag: sidste lukkekurs fra en dag før seneste handelsdag.
 * - ÅTD: sidste lukkekurs før 1. januar i år.
 * - 6 md. / 12 md.: sidste lukkekurs på eller før dagen 182 / 365 dage før seneste handel.
 * Mangler historikken (papiret er ikke handlet så længe), bliver tallet null.
 */
export function computeQuote(symbol: string, result: ChartResult, now: number): Quote {
  const meta = result.meta ?? {};
  const price = typeof meta.regularMarketPrice === "number" ? meta.regularMarketPrice : null;
  const mtime = meta.regularMarketTime ?? 0;
  const ts = result.timestamp ?? [];
  const closes = result.indicators?.quote?.[0]?.close ?? [];

  const day = utcDay(mtime);
  const yearStart = `${day.slice(0, 4)}-01-01`;
  const yearAgo = utcDay(mtime - 365 * 86400);
  const halfAgo = utcDay(mtime - 182 * 86400);

  let prev: number | null = null;
  let ytdBase: number | null = null;
  let m6Base: number | null = null;
  let y1Base: number | null = null;
  ts.forEach((t, i) => {
    const c = closes[i];
    if (c == null) return;
    const d = utcDay(t);
    if (d < day) prev = c;
    if (d < yearStart) ytdBase = c;
    if (d <= halfAgo) m6Base = c;
    if (d <= yearAgo) y1Base = c;
  });

  const pct = (base: number | null) =>
    price !== null && base ? ((price - base) / base) * 100 : null;

  return {
    symbol,
    price,
    currency: meta.currency ?? "",
    changePct: pct(prev),
    ytdPct: pct(ytdBase),
    m6Pct: pct(m6Base),
    y1Pct: pct(y1Base),
    marketTime: mtime * 1000,
    exchange: meta.exchangeName ?? "",
    at: now,
  };
}

/** Henter kursen. Kaster ved netværksfejl - kalderen beholder så den gamle kurs. */
export async function fetchQuote(stock: {
  name: string;
  ticker: string;
  symbol: string | null;
}): Promise<Quote> {
  const now = Date.now();
  const symbol = stock.symbol || (await resolveSymbol(stock.name, stock.ticker));
  if (!symbol) return { error: "Ingen kurs fundet", at: now };
  const data = (await yfGet(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1d`,
  )) as { chart?: { result?: ChartResult[] } };
  const result = data.chart?.result?.[0];
  if (!result) return { symbol, error: "Ingen kurs fundet", at: now };
  return computeQuote(symbol, result, now);
}
