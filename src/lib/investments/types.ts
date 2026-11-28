// Datatyper for fanen Investeringer. Formen på quote, profile, nyheder og
// analyser er den samme som i Aktieradar, så eksportfiler kan læses direkte.

export const PERIODS = [7, 14, 28] as const;
export type Period = (typeof PERIODS)[number];

export function isPeriod(value: unknown): value is Period {
  return PERIODS.includes(value as Period);
}

export type Quote = {
  symbol?: string;
  price?: number | null;
  currency?: string;
  changePct?: number | null;
  ytdPct?: number | null;
  m6Pct?: number | null;
  y1Pct?: number | null;
  /** Tidspunkt for seneste handel i ms. */
  marketTime?: number;
  exchange?: string;
  /** Hvornår kursen blev hentet, i ms. */
  at: number;
  error?: string;
};

export type Profile = {
  summary: string;
  hq: string;
  sector: string;
  founded: string;
  exchange: string;
  note: string;
  offerings: string[];
  createdAt: number;
  by: string;
};

export type NewsKind = "analyse" | "nyhed";
export type Tone = "+" | "-" | "0";

export type NewsItem = {
  title: string;
  source: string;
  url: string;
  /** Udgivelsestidspunkt i ms (0 = ukendt). */
  date: number;
  kind: NewsKind;
  tone?: Tone;
};

export type NewsPack = { fetchedAt: number; items: NewsItem[] };

export type Stance = "positiv" | "neutral" | "negativ";
export type Confidence = "lav" | "middel" | "høj";

export type Analysis = {
  stance: Stance;
  confidence: Confidence;
  headline: string;
  summary: string;
  drivers: string[];
  risks: string[];
  outlook: string;
  watch: string[];
  createdAt: number;
  /** Antal overskrifter analysen bygger på. */
  basedOn: number;
  newsFetchedAt: number | null;
  /** Hvilken model der lavede analysen. */
  by: string;
};

/** Rækken i budget.investments. */
export type InvestmentRow = {
  id: string;
  name: string;
  ticker: string;
  symbol: string | null;
  quote: Quote | null;
  profile: Profile | null;
  added_at: string;
  updated_at: string;
};

/** Et papir som listen, linkrækken og oversigten viser det - uden overskrifter. */
export type InvestmentSummary = {
  id: string;
  name: string;
  ticker: string;
  symbol: string | null;
  quote: Quote | null;
  /** Antal nyheder pr. hentet periode. */
  newsCounts: Partial<Record<Period, number>>;
  latestAnalysis: { stance: Stance; headline: string; createdAt: number } | null;
};

/** Et papir med alt til papirets egen side. */
export type InvestmentDetail = {
  id: string;
  name: string;
  ticker: string;
  symbol: string | null;
  quote: Quote | null;
  profile: Profile | null;
  news: Partial<Record<Period, NewsPack>>;
  analysis: Partial<Record<Period, Analysis>>;
};

export type UpdateStep =
  | { kind: "quotes" }
  | { kind: "news"; id: string; name: string; period: Period }
  | { kind: "analysis"; id: string; name: string; period: Period };

export type UpdateJob = {
  running: boolean;
  steps: UpdateStep[];
  current: string;
  errors: string[];
  startedAt: number;
  finishedAt: number | null;
};

export type UpdateStatus = {
  running: boolean;
  done: number;
  total: number;
  current: string;
  errors: string[];
  lastRunAt: number | null;
  autoUpdate: boolean;
  autoUpdateAi: boolean;
};
