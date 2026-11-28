import { z } from "zod";
import type { Analysis, NewsItem, NewsPack, Period, Profile } from "./types";
import { PERIODS } from "./types";

// Fælles fil til at flytte listen mellem Aktieradar og Budget appen:
// { format: "aktieradar-export", version: 1, exportedAt, includesHistory, stocks: [...] }
// Kun name er påkrævet pr. papir. Alt fra filen er data: det tjekkes for type
// og længde, og ugyldige dele springes over i stedet for at fejle hele importen.

export const EXPORT_FORMAT = "aktieradar-export";
export const EXPORT_VERSION = 1;
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

export type ExportStock = {
  name: string;
  ticker?: string;
  symbol?: string;
  addedAt?: number;
  profile?: Profile;
  news?: Partial<Record<string, NewsPack>>;
  analysis?: Partial<Record<string, Analysis>>;
};

export type ExportFile = {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  includesHistory: boolean;
  stocks: ExportStock[];
};

const text = (max: number) => z.string().transform((s) => s.trim().slice(0, max));
const ms = z.number().finite().nonnegative();
const strList = (maxItems: number, maxLen: number) =>
  z
    .array(z.unknown())
    .transform((arr) =>
      arr
        .filter((s): s is string => typeof s === "string" && s.trim() !== "")
        .map((s) => s.trim().slice(0, maxLen))
        .slice(0, maxItems),
    );

const newsItemSchema = z.object({
  title: text(500).pipe(z.string().min(1)),
  source: text(200).catch(""),
  url: z.string().max(2000).regex(/^https:\/\//i).catch(""),
  date: ms.catch(0),
  kind: z.enum(["analyse", "nyhed"]).catch("nyhed"),
  tone: z.enum(["+", "-", "0"]).optional().catch(undefined),
});

/** Ugyldige overskrifter springes over én for én. */
const newsPackSchema = z.object({
  fetchedAt: ms.catch(0),
  items: z.array(z.unknown()).transform((arr) =>
    arr.flatMap((i) => {
      const r = newsItemSchema.safeParse(i);
      return r.success ? [r.data as NewsItem] : [];
    }).slice(0, 120),
  ),
});

const analysisSchema = z.object({
  stance: z.enum(["positiv", "neutral", "negativ"]).catch("neutral"),
  confidence: z.enum(["lav", "middel", "høj"]).catch("middel"),
  headline: text(1000).catch(""),
  summary: text(4000).catch(""),
  drivers: strList(5, 600).catch([]),
  risks: strList(5, 600).catch([]),
  outlook: text(3000).catch(""),
  watch: strList(5, 600).catch([]),
  createdAt: ms.catch(0),
  basedOn: z.number().int().nonnegative().catch(0),
  newsFetchedAt: ms.nullable().catch(null),
  by: text(120).catch(""),
});

const profileSchema = z.object({
  summary: text(600).catch(""),
  hq: text(600).catch(""),
  sector: text(600).catch(""),
  founded: text(600).catch(""),
  exchange: text(600).catch(""),
  note: text(600).catch(""),
  offerings: strList(6, 80).catch([]),
  createdAt: ms.catch(0),
  by: text(120).catch(""),
});

/** { "7": ..., "14": ..., "28": ... } - andre nøgler og ugyldige værdier springes over. */
function byPeriod<T>(schema: z.ZodType<T>) {
  return z.record(z.string(), z.unknown()).transform((rec) => {
    const out: Partial<Record<string, T>> = {};
    for (const p of PERIODS) {
      const r = schema.safeParse(rec[String(p)]);
      if (r.success) out[String(p)] = r.data;
    }
    return out;
  });
}

export const exportStockSchema = z.object({
  name: text(80).pipe(z.string().min(1)),
  ticker: text(20).transform((s) => s.toUpperCase()).optional().catch(undefined),
  symbol: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z0-9.^=_-]+$/)
    .optional()
    .catch(undefined),
  addedAt: ms.optional().catch(undefined),
  profile: profileSchema.optional().catch(undefined),
  news: byPeriod(newsPackSchema).optional().catch(undefined),
  analysis: byPeriod(analysisSchema).optional().catch(undefined),
});

export type ParsedImport = { stocks: ExportStock[]; skippedInvalid: number; includesHistory: boolean };

/** Læser en eksportfil. Kaster med en dansk besked, hvis filen ikke kan bruges. */
export function parseExportFile(raw: unknown): ParsedImport {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Filen er ikke en eksportfil fra Aktieradar eller Budget appen.");
  }
  const doc = raw as Record<string, unknown>;
  if (doc.format !== EXPORT_FORMAT) {
    throw new Error("Filen er ikke en eksportfil fra Aktieradar eller Budget appen (forkert format).");
  }
  if (typeof doc.version !== "number" || doc.version > EXPORT_VERSION) {
    throw new Error(
      `Filen er lavet med en nyere version (${String(doc.version)}) end Budget appen kan læse. Opdater appen, eller eksporter igen fra en ældre version.`,
    );
  }
  if (!Array.isArray(doc.stocks)) {
    throw new Error("Filen indeholder ingen liste over papirer.");
  }
  const stocks: ExportStock[] = [];
  let skippedInvalid = 0;
  for (const s of doc.stocks) {
    const r = exportStockSchema.safeParse(s);
    if (r.success) stocks.push(r.data as ExportStock);
    else skippedInvalid++;
  }
  return { stocks, skippedInvalid, includesHistory: doc.includesHistory === true };
}

/** Nøgle til at genkende dubletter: symbol, hvis begge har et, ellers navn uden forskel på store og små bogstaver. */
export function isDuplicate(
  a: { name: string; symbol?: string | null },
  b: { name: string; symbol?: string | null },
): boolean {
  if (a.symbol && b.symbol) return a.symbol.toUpperCase() === b.symbol.toUpperCase();
  return a.name.toLowerCase() === b.name.toLowerCase();
}

/** Deler importen op i bidder, der hver fylder under maxBytes som JSON (Vercel tager højst 4,5 MB pr. kald). */
export function chunkStocks(stocks: ExportStock[], maxBytes = 1_500_000): ExportStock[][] {
  const chunks: ExportStock[][] = [];
  let current: ExportStock[] = [];
  let size = 0;
  for (const s of stocks) {
    const n = JSON.stringify(s).length * 2; // groft overslag, så æøå og andre tegn ikke sprænger grænsen
    if (current.length && size + n > maxBytes) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(s);
    size += n;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export function periodKeys(rec: Partial<Record<string, unknown>> | undefined): Period[] {
  return PERIODS.filter((p) => rec?.[String(p)] !== undefined);
}
