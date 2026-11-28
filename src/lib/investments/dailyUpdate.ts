// Kun til serveren. Daglig opdatering af alle papirer: kurser, nyheder for
// 7, 14 og 28 dage og en ny AI analyse for de perioder, der allerede havde én.
//
// Vercel kan ikke køre et langt job i baggrunden, så kørslen er delt op i
// skridt, som browseren beder om ét ad gangen (runNextUpdateStep). Planen og
// fremdriften gemmes i investment_settings, så en lukket fane bare fortsætter,
// næste gang fanen åbnes - og to åbne faner aldrig kører samme skridt.
import { createClient } from "@/lib/supabase/server";
import { copenhagenDay } from "./copenhagenDate";
import {
  analyseAndSave,
  describeError,
  fetchAndSaveNews,
  refreshQuotes,
  UserFacingError,
} from "./investmentRepo";
import type { UpdateJob, UpdateStatus, UpdateStep } from "./types";
import { isPeriod, PERIODS } from "./types";

type Supabase = Awaited<ReturnType<typeof createClient>>;

type SettingsRow = {
  auto_update: boolean;
  auto_update_ai: boolean;
  last_update_date: string | null;
  last_update_at: string | null;
  update_job: UpdateJob | null;
  update_cursor: number;
};

/** Et skridt, der er taget, men aldrig meldt færdigt, regnes som opgivet efter 15 min. */
const STALE_MS = 15 * 60_000;

export function stepLabel(step: UpdateStep): string {
  if (step.kind === "quotes") return "Henter kurser";
  if (step.kind === "news") return `${step.name}: nyheder for ${step.period} dage`;
  return `${step.name}: AI analyse for ${step.period} dage`;
}

/**
 * Planen for en kørsel. AI analyser laves for de perioder, der allerede har
 * en analyse (7 dage, hvis der ingen er), og kun hvis useAi er slået til.
 */
export function planUpdate(
  stocks: { id: string; name: string; analysedPeriods: number[] }[],
  useAi: boolean,
): UpdateStep[] {
  const steps: UpdateStep[] = [{ kind: "quotes" }];
  for (const s of stocks) {
    for (const period of PERIODS) steps.push({ kind: "news", id: s.id, name: s.name, period });
    if (!useAi) continue;
    const aiPeriods = PERIODS.filter((p) => s.analysedPeriods.includes(p));
    for (const period of aiPeriods.length ? aiPeriods : [7 as const]) {
      steps.push({ kind: "analysis", id: s.id, name: s.name, period });
    }
  }
  return steps;
}

async function readSettings(supabase: Supabase): Promise<SettingsRow> {
  const { data, error } = await supabase
    .from("investment_settings")
    .select("auto_update, auto_update_ai, last_update_date, last_update_at, update_job, update_cursor")
    .eq("id", 1)
    .single();
  if (error) {
    console.error("dailyUpdate: kunne ikke læse indstillinger:", error.code, error.message);
    throw new UserFacingError("Indstillingerne for opdateringen kunne ikke læses. Genindlæs siden.");
  }
  return data as SettingsRow;
}

export function toStatus(s: SettingsRow): UpdateStatus {
  const job = s.update_job;
  const total = job?.steps.length ?? 0;
  const done = Math.min(s.update_cursor, total);
  const running = !!job?.running;
  return {
    running,
    done,
    total,
    current: running && done > 0 ? stepLabel(job!.steps[done - 1]) : running ? "Starter" : "",
    errors: job?.errors ?? [],
    lastRunAt: s.last_update_at ? Date.parse(s.last_update_at) : null,
    autoUpdate: s.auto_update,
    autoUpdateAi: s.auto_update_ai,
  };
}

export async function getUpdateStatus(supabase: Supabase): Promise<UpdateStatus> {
  return toStatus(await readSettings(supabase));
}

/**
 * Starter en kørsel. Uden force kører den højst én gang pr. kalenderdag (dansk
 * tid) og kun, hvis automatisk opdatering er slået til. Datoen gemmes, når
 * kørslen starter, så en fejl ikke får den til at starte igen og igen.
 */
export async function startUpdate(supabase: Supabase, force: boolean): Promise<UpdateStatus> {
  const settings = await readSettings(supabase);
  if (settings.update_job?.running) return toStatus(settings);
  const today = copenhagenDay();
  if (!force && (settings.last_update_date === today || !settings.auto_update)) return toStatus(settings);

  const [stocksRes, analysesRes] = await Promise.all([
    supabase.from("investments").select("id, name"),
    supabase.from("investment_analyses").select("investment_id, period"),
  ]);
  if (stocksRes.error || analysesRes.error) {
    console.error("dailyUpdate: kunne ikke læse listen:", stocksRes.error ?? analysesRes.error);
    throw new UserFacingError("Listen kunne ikke læses. Genindlæs siden og prøv igen.");
  }
  const analysed = new Map<string, number[]>();
  for (const a of analysesRes.data as { investment_id: string; period: number }[]) {
    if (isPeriod(a.period)) analysed.set(a.investment_id, [...(analysed.get(a.investment_id) ?? []), a.period]);
  }
  const useAi = settings.auto_update_ai && !!process.env.ANTHROPIC_API_KEY?.trim();
  const steps = planUpdate(
    (stocksRes.data as { id: string; name: string }[])
      .sort((a, b) => a.name.localeCompare(b.name, "da", { sensitivity: "base" }))
      .map((s) => ({ ...s, analysedPeriods: analysed.get(s.id) ?? [] })),
    useAi,
  );
  const now = Date.now();
  const job: UpdateJob = { running: true, steps, current: "Starter", errors: [], startedAt: now, finishedAt: null };

  // Betinget opdatering: kun hvis ingen anden fane har startet dagens kørsel imens.
  let query = supabase
    .from("investment_settings")
    .update({
      update_job: job,
      update_cursor: 0,
      last_update_date: today,
      last_update_at: new Date(now).toISOString(),
      updated_at: new Date(now).toISOString(),
    })
    .eq("id", 1)
    .or("update_job.is.null,update_job->>running.eq.false");
  if (!force) query = query.or(`last_update_date.is.null,last_update_date.neq.${today}`);
  const { error } = await query;
  if (error) {
    console.error("dailyUpdate: kunne ikke starte:", error.code, error.message);
    throw new UserFacingError("Opdateringen kunne ikke startes. Prøv igen.");
  }
  return getUpdateStatus(supabase);
}

async function finish(supabase: Supabase, job: UpdateJob, extraErrors: string[] = []) {
  const { error } = await supabase
    .from("investment_settings")
    .update({
      update_job: { ...job, running: false, errors: [...job.errors, ...extraErrors], finishedAt: Date.now() },
      updated_at: new Date().toISOString(),
    })
    .eq("id", 1);
  if (error) console.error("dailyUpdate: kunne ikke afslutte:", error.code, error.message);
}

async function addError(supabase: Supabase, message: string) {
  const s = await readSettings(supabase);
  if (!s.update_job) return;
  const { error } = await supabase
    .from("investment_settings")
    .update({ update_job: { ...s.update_job, errors: [...s.update_job.errors, message] } })
    .eq("id", 1);
  if (error) console.error("dailyUpdate: kunne ikke gemme fejl:", error.code, error.message);
}

async function runStep(supabase: Supabase, step: UpdateStep): Promise<string | null> {
  try {
    if (step.kind === "quotes") {
      const failed = await refreshQuotes(supabase);
      return failed ? `Kurser: ${failed} ${failed === 1 ? "papir" : "papirer"} kunne ikke opdateres` : null;
    }
    if (step.kind === "news") {
      await fetchAndSaveNews(supabase, step.id, step.period);
      return null;
    }
    const { data } = await supabase
      .from("investment_news_counts")
      .select("item_count")
      .eq("investment_id", step.id)
      .eq("period", step.period)
      .maybeSingle();
    if (!data?.item_count) return null; // ingen overskrifter at analysere
    await analyseAndSave(supabase, step.id, step.period);
    return null;
  } catch (err) {
    if (err instanceof UserFacingError && err.message.includes("findes ikke længere")) return null;
    if (step.kind === "quotes") return "Kurserne kunne ikke hentes";
    if (step.kind === "news") return `${step.name}: nyheder for ${step.period} dage kunne ikke hentes`;
    return `${step.name}: ${describeError(err, "AI analysen kunne ikke laves")}`;
  }
}

/** Tager næste skridt i kørslen og kører det. Returnerer den nye status. */
export async function runNextUpdateStep(supabase: Supabase): Promise<UpdateStatus> {
  const settings = await readSettings(supabase);
  const job = settings.update_job;
  if (!job?.running) return toStatus(settings);
  const n = settings.update_cursor;

  if (n >= job.steps.length) {
    // Det sidste skridt er taget af en anden fane. Er den forsvundet, lukkes kørslen.
    const startedAgo = Date.now() - (settings.last_update_at ? Date.parse(settings.last_update_at) : 0);
    if (startedAgo > STALE_MS) await finish(supabase, job);
    return getUpdateStatus(supabase);
  }

  // Tag skridtet: lykkes kun, hvis ingen anden fane har taget det imens.
  const { data: claimed, error } = await supabase
    .from("investment_settings")
    .update({ update_cursor: n + 1, last_update_at: new Date().toISOString() })
    .eq("id", 1)
    .eq("update_cursor", n)
    .select("id");
  if (error) {
    console.error("dailyUpdate: kunne ikke tage skridt:", error.code, error.message);
    throw new UserFacingError("Opdateringen kunne ikke fortsætte. Prøv igen.");
  }
  if (!claimed?.length) return getUpdateStatus(supabase);

  const stepError = await runStep(supabase, job.steps[n]);
  if (n + 1 >= job.steps.length) {
    const latest = await readSettings(supabase);
    await finish(supabase, latest.update_job ?? job, stepError ? [stepError] : []);
  } else if (stepError) {
    await addError(supabase, stepError);
  }
  return getUpdateStatus(supabase);
}
