import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { copenhagenDay } from "@/lib/investments/copenhagenDate";
import { EXPORT_FORMAT, EXPORT_VERSION, type ExportFile, type ExportStock } from "@/lib/investments/exportFormat";
import type { Analysis, InvestmentRow, NewsItem, NewsPack } from "@/lib/investments/types";
import { isPeriod } from "@/lib/investments/types";
import { byName } from "@/lib/investments/investmentRepo";

/**
 * Eksporterer listen som JSON i samme format som Aktieradar.
 * ?history=1 tager nyheder, analyser og beskrivelser med.
 */
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Du er ikke logget ind." }, { status: 401 });

  const history = request.nextUrl.searchParams.get("history") === "1";
  const [stocksRes, newsRes, analysesRes] = await Promise.all([
    supabase.from("investments").select("*"),
    history
      ? supabase.from("investment_news").select("investment_id, period, fetched_at, items")
      : Promise.resolve({ data: [], error: null }),
    history
      ? supabase.from("investment_analyses").select("investment_id, period, data")
      : Promise.resolve({ data: [], error: null }),
  ]);
  const error = stocksRes.error ?? newsRes.error ?? analysesRes.error;
  if (error) {
    console.error("eksport:", error.code, error.message);
    return NextResponse.json({ error: "Listen kunne ikke eksporteres. Prøv igen." }, { status: 500 });
  }

  const news = new Map<string, Record<string, NewsPack>>();
  for (const n of (newsRes.data ?? []) as { investment_id: string; period: number; fetched_at: string; items: NewsItem[] }[]) {
    if (!isPeriod(n.period)) continue;
    const rec = news.get(n.investment_id) ?? {};
    rec[String(n.period)] = { fetchedAt: Date.parse(n.fetched_at), items: n.items };
    news.set(n.investment_id, rec);
  }
  const analyses = new Map<string, Record<string, Analysis>>();
  for (const a of (analysesRes.data ?? []) as { investment_id: string; period: number; data: Analysis }[]) {
    if (!isPeriod(a.period)) continue;
    const rec = analyses.get(a.investment_id) ?? {};
    rec[String(a.period)] = a.data;
    analyses.set(a.investment_id, rec);
  }

  const stocks: ExportStock[] = (stocksRes.data as InvestmentRow[]).sort(byName).map((s) => {
    const e: ExportStock = { name: s.name, ticker: s.ticker, addedAt: Date.parse(s.added_at) };
    if (s.symbol) e.symbol = s.symbol;
    if (history) {
      if (s.profile) e.profile = s.profile;
      if (news.has(s.id)) e.news = news.get(s.id);
      if (analyses.has(s.id)) e.analysis = analyses.get(s.id);
    }
    return e;
  });

  const doc: ExportFile = {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    includesHistory: history,
    stocks,
  };
  const fname = `aktieradar-export-${copenhagenDay()}${history ? "-med-historik" : ""}.json`;
  return new NextResponse(JSON.stringify(doc, null, 1), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fname}"`,
      "Cache-Control": "no-store",
    },
  });
}
