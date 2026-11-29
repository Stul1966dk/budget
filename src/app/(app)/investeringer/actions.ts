"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  analyseAndSave,
  describeError,
  fetchAndSaveNews,
  profileAndSave,
  refreshQuote,
  refreshQuotes,
} from "@/lib/investments/investmentRepo";
import { getUpdateStatus, runNextUpdateStep, startUpdate } from "@/lib/investments/dailyUpdate";
import { exportStockSchema, isDuplicate, type ExportStock } from "@/lib/investments/exportFormat";
import { uniqueSlug } from "@/lib/investments/investmentSlug";
import type { InvestmentRow, UpdateStatus } from "@/lib/investments/types";
import { PERIODS } from "@/lib/investments/types";

type Result<T = object> = ({ status: "success" } & T) | { status: "error"; message: string };

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const periodSchema = z.union([z.literal(7), z.literal(14), z.literal(28)]);
const nameSchema = z.string().trim().min(1, "Skriv papirets navn.").max(80, "Navnet må højst være 80 tegn.");
const tickerSchema = z
  .string()
  .trim()
  .max(20, "Tickeren må højst være 20 tegn.")
  .transform((s) => s.toUpperCase());

function done() {
  revalidatePath("/investeringer", "layout");
}

function firstIssue(err: z.ZodError): string {
  return err.issues[0]?.message ?? "Ugyldige oplysninger.";
}

const stockInput = z.object({ name: nameSchema, ticker: tickerSchema });

export async function addInvestment(input: { name: string; ticker: string }): Promise<Result<{ id: string }>> {
  const parsed = stockInput.safeParse(input);
  if (!parsed.success) return { status: "error", message: firstIssue(parsed.error) };
  const { name, ticker } = parsed.data;
  const supabase = await createClient();

  const { data: existing, error: listError } = await supabase.from("investments").select("id, name");
  if (listError) {
    console.error("addInvestment:", listError.code, listError.message);
    return { status: "error", message: "Papiret kunne ikke gemmes. Prøv igen." };
  }
  const same = existing.find((s) => s.name.toLowerCase() === name.toLowerCase());
  if (same) return { status: "success", id: same.id };

  const id = uniqueSlug(ticker || name, new Set(existing.map((s) => s.id)));
  const { data: row, error } = await supabase
    .from("investments")
    .insert({ id, name, ticker })
    .select("*")
    .single();
  if (error) {
    console.error("addInvestment:", error.code, error.message);
    return {
      status: "error",
      message: error.code === "23505" ? "Der er allerede et papir med det navn på listen." : "Papiret kunne ikke gemmes. Prøv igen.",
    };
  }
  await refreshQuote(supabase, row as InvestmentRow);
  done();
  return { status: "success", id };
}

/** Retter navn og ticker. id bliver det samme, så links virker. Nyheder og analyser bliver liggende. */
export async function updateInvestment(input: {
  id: string;
  name: string;
  ticker: string;
}): Promise<Result<{ nameChanged: boolean }>> {
  const parsed = stockInput.extend({ id: idSchema }).safeParse(input);
  if (!parsed.success) return { status: "error", message: firstIssue(parsed.error) };
  const { id, name, ticker } = parsed.data;
  const supabase = await createClient();

  const { data: current, error: readError } = await supabase
    .from("investments")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (readError) {
    console.error("updateInvestment:", readError.code, readError.message);
    return { status: "error", message: "Rettelsen kunne ikke gemmes. Prøv igen." };
  }
  if (!current) return { status: "error", message: "Papiret findes ikke længere på listen." };

  const nameChanged = name !== current.name;
  const changed = nameChanged || ticker !== current.ticker;
  if (!changed) return { status: "success", nameChanged: false };

  // Kurssymbol, kurs og beskrivelse er slået op ud fra det gamle navn og den gamle ticker.
  const { data: row, error } = await supabase
    .from("investments")
    .update({ name, ticker, symbol: null, quote: null, profile: null, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error) {
    console.error("updateInvestment:", error.code, error.message);
    return {
      status: "error",
      message: error.code === "23505" ? "Der er allerede et papir med det navn på listen." : "Rettelsen kunne ikke gemmes. Prøv igen.",
    };
  }
  await refreshQuote(supabase, row as InvestmentRow);
  done();
  return { status: "success", nameChanged };
}

export async function removeInvestment(id: string): Promise<Result> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { status: "error", message: "Ugyldigt papir." };
  const supabase = await createClient();
  const { error } = await supabase.from("investments").delete().eq("id", parsed.data);
  if (error) {
    console.error("removeInvestment:", error.code, error.message);
    return { status: "error", message: "Papiret kunne ikke fjernes. Prøv igen." };
  }
  done();
  return { status: "success" };
}

/** Henter kurser for alle papirer (eller de valgte) samtidig. */
export async function refreshInvestmentQuotes(ids?: string[]): Promise<Result> {
  const parsed = z.array(idSchema).max(1000).optional().safeParse(ids);
  if (!parsed.success) return { status: "error", message: "Ugyldig liste." };
  const supabase = await createClient();
  try {
    await refreshQuotes(supabase, parsed.data);
  } catch (err) {
    return { status: "error", message: describeError(err, "Kurserne kunne ikke hentes. Prøv igen.") };
  }
  done();
  return { status: "success" };
}

export async function fetchInvestmentNews(id: string, period: number): Promise<Result<{ count: number }>> {
  const parsed = z.object({ id: idSchema, period: periodSchema }).safeParse({ id, period });
  if (!parsed.success) return { status: "error", message: "Ugyldig periode." };
  const supabase = await createClient();
  try {
    const count = await fetchAndSaveNews(supabase, parsed.data.id, parsed.data.period);
    done();
    return { status: "success", count };
  } catch (err) {
    return {
      status: "error",
      message: describeError(err, "Google News kunne ikke nås. Tjek internetforbindelsen og prøv igen."),
    };
  }
}

export async function analyseInvestment(id: string, period: number): Promise<Result> {
  const parsed = z.object({ id: idSchema, period: periodSchema }).safeParse({ id, period });
  if (!parsed.success) return { status: "error", message: "Ugyldig periode." };
  const supabase = await createClient();
  try {
    await analyseAndSave(supabase, parsed.data.id, parsed.data.period);
    done();
    return { status: "success" };
  } catch (err) {
    return { status: "error", message: describeError(err, "AI analysen kunne ikke laves. Prøv igen.") };
  }
}

export async function describeInvestment(id: string): Promise<Result> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { status: "error", message: "Ugyldigt papir." };
  const supabase = await createClient();
  try {
    await profileAndSave(supabase, parsed.data);
    done();
    return { status: "success" };
  } catch (err) {
    return { status: "error", message: describeError(err, "Beskrivelsen kunne ikke hentes. Prøv igen.") };
  }
}

// ---------------------------------------------------------------- daglig opdatering

export async function startDailyUpdate(force: boolean): Promise<Result<{ update: UpdateStatus }>> {
  const parsed = z.boolean().safeParse(force);
  if (!parsed.success) return { status: "error", message: "Ugyldig forespørgsel." };
  const supabase = await createClient();
  try {
    return { status: "success", update: await startUpdate(supabase, parsed.data) };
  } catch (err) {
    return { status: "error", message: describeError(err, "Opdateringen kunne ikke startes. Prøv igen.") };
  }
}

export async function runDailyUpdateStep(): Promise<Result<{ update: UpdateStatus }>> {
  const supabase = await createClient();
  try {
    const update = await runNextUpdateStep(supabase);
    if (!update.running) done();
    return { status: "success", update };
  } catch (err) {
    return { status: "error", message: describeError(err, "Opdateringen kunne ikke fortsætte. Prøv igen.") };
  }
}

export async function getDailyUpdateStatus(): Promise<Result<{ update: UpdateStatus }>> {
  const supabase = await createClient();
  try {
    return { status: "success", update: await getUpdateStatus(supabase) };
  } catch (err) {
    return { status: "error", message: describeError(err, "Status kunne ikke hentes.") };
  }
}

const settingsSchema = z.object({ autoUpdate: z.boolean(), autoUpdateAi: z.boolean() });

export async function updateInvestmentSettings(input: {
  autoUpdate: boolean;
  autoUpdateAi: boolean;
}): Promise<Result> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "Ugyldige indstillinger." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("investment_settings")
    .update({
      auto_update: parsed.data.autoUpdate,
      auto_update_ai: parsed.data.autoUpdateAi,
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);
  if (error) {
    console.error("updateInvestmentSettings:", error.code, error.message);
    return { status: "error", message: "Indstillingerne kunne ikke gemmes. Prøv igen." };
  }
  done();
  return { status: "success" };
}

// ---------------------------------------------------------------- import

const importSchema = z.array(z.unknown()).max(1000);

/**
 * Importerer en bid af en eksportfil. Hver post tjekkes igen her (browserens
 * tjek er kun til forhåndsvisningen), ugyldige poster springes over, og
 * dubletter overskrives ikke. Returnerer id'erne på de nye papirer.
 */
export async function importInvestments(
  stocks: unknown[],
): Promise<Result<{ added: string[]; skipped: number; invalid: number }>> {
  const parsed = importSchema.safeParse(stocks);
  if (!parsed.success) return { status: "error", message: "Importen er for stor til ét kald. Prøv igen." };

  const valid: ExportStock[] = [];
  let invalid = 0;
  for (const s of parsed.data) {
    const r = exportStockSchema.safeParse(s);
    if (r.success) valid.push(r.data as ExportStock);
    else invalid++;
  }

  const supabase = await createClient();
  const { data: existing, error: listError } = await supabase.from("investments").select("id, name, symbol");
  if (listError) {
    console.error("importInvestments:", listError.code, listError.message);
    return { status: "error", message: "Importen kunne ikke gemmes. Prøv igen." };
  }
  const known: { name: string; symbol: string | null }[] = [...existing];
  const taken = new Set(existing.map((s) => s.id));
  const added: string[] = [];
  let skipped = 0;

  for (const s of valid) {
    if (known.some((k) => isDuplicate(k, s))) {
      skipped++;
      continue;
    }
    const id = uniqueSlug(s.ticker || s.name, taken);
    const { error } = await supabase.from("investments").insert({
      id,
      name: s.name,
      ticker: s.ticker ?? "",
      symbol: s.symbol ?? null,
      profile: s.profile ?? null,
      added_at: new Date(s.addedAt && s.addedAt > 0 ? s.addedAt : Date.now()).toISOString(),
    });
    if (error) {
      if (error.code === "23505") {
        skipped++;
        continue;
      }
      console.error("importInvestments:", error.code, error.message);
      return { status: "error", message: "Importen stoppede undervejs. Det, der nåede at komme med, er gemt. Prøv igen." };
    }
    taken.add(id);
    known.push({ name: s.name, symbol: s.symbol ?? null });
    added.push(id);

    const news = PERIODS.flatMap((p) => {
      const pack = s.news?.[String(p)];
      return pack
        ? [{ investment_id: id, period: p, fetched_at: new Date(pack.fetchedAt || Date.now()).toISOString(), items: pack.items }]
        : [];
    });
    const analyses = PERIODS.flatMap((p) => {
      const a = s.analysis?.[String(p)];
      return a ? [{ investment_id: id, period: p, data: a, created_at: new Date(a.createdAt || Date.now()).toISOString() }] : [];
    });
    const [n, a] = await Promise.all([
      news.length ? supabase.from("investment_news").insert(news) : Promise.resolve({ error: null }),
      analyses.length ? supabase.from("investment_analyses").insert(analyses) : Promise.resolve({ error: null }),
    ]);
    if (n.error || a.error) {
      const e = n.error ?? a.error!;
      console.error("importInvestments: historik:", e.code, e.message);
    }
  }

  done();
  return { status: "success", added, skipped, invalid };
}

// ---------------------------------------------------------------- beholdning

const amount = z.number().finite().min(-1e12).max(1e12);
const bankName = z.string().trim().min(1).max(80);

const holdingsSchema = z.object({
  files: z.number().int().min(1).max(20),
  holdings: z
    .array(
      z.object({
        name: bankName,
        primo: amount,
        transactions: amount,
        dividends: amount,
        ultimo: amount,
        realised: amount,
        unrealised: amount,
        total: amount,
      }),
    )
    .min(1, "Filerne indeholder ingen værdipapirer.")
    .max(500),
});

/** Erstatter den gemte beholdning med indholdet af de uploadede filer. */
export async function saveHoldings(input: unknown): Promise<Result> {
  const parsed = holdingsSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: firstIssue(parsed.error) };
  const supabase = await createClient();
  const now = new Date().toISOString();
  const { error } = await supabase
    .from("investment_holdings")
    .update({ holdings: parsed.data.holdings, files: parsed.data.files, imported_at: now, updated_at: now })
    .eq("id", 1);
  if (error) {
    console.error("saveHoldings:", error.code, error.message);
    return { status: "error", message: "Beholdningen kunne ikke gemmes. Prøv igen." };
  }
  done();
  return { status: "success" };
}

export async function linkHolding(name: string, paperId: string): Promise<Result> {
  const parsed = z.object({ name: bankName, paperId: z.union([z.literal(""), idSchema]) }).safeParse({ name, paperId });
  if (!parsed.success) return { status: "error", message: "Ugyldig tilknytning." };
  const supabase = await createClient();
  const { data, error: readError } = await supabase.from("investment_holdings").select("links").eq("id", 1).single();
  const links = { ...(data?.links as Record<string, string> | undefined), [parsed.data.name]: parsed.data.paperId };
  const { error } = readError
    ? { error: readError }
    : await supabase
        .from("investment_holdings")
        .update({ links, updated_at: new Date().toISOString() })
        .eq("id", 1);
  if (error) {
    console.error("linkHolding:", error.code, error.message);
    return { status: "error", message: "Tilknytningen kunne ikke gemmes. Prøv igen." };
  }
  done();
  return { status: "success" };
}

/** Fjerner tallene. Tilknytningerne huskes til næste upload. */
export async function clearHoldings(): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("investment_holdings")
    .update({ holdings: [], files: 0, imported_at: null, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) {
    console.error("clearHoldings:", error.code, error.message);
    return { status: "error", message: "Tallene kunne ikke fjernes. Prøv igen." };
  }
  done();
  return { status: "success" };
}
