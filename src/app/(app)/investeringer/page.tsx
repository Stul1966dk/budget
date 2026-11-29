import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loadHoldings, loadInvestmentSummaries } from "@/lib/investments/investmentRepo";
import { formatAgo } from "@/lib/investments/formatInvestment";
import { PERIODS } from "@/lib/investments/types";
import { HoldingLine, HoldingsPanel } from "./Holdings";
import { PerfLine, PriceLine, StancePill } from "./QuoteParts";

export const maxDuration = 300;

/** Fanens forside: alle papirer som kort. */
export default async function InvestmentsOverviewPage() {
  const [summaries, snapshot] = await Promise.all([
    loadInvestmentSummaries(),
    createClient().then(loadHoldings),
  ]);
  // Siden er dynamisk (cookies), så tidspunktet beregnes ved hver visning.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();

  if (!summaries.length) {
    return (
      <section className="rounded-xl border border-stone-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-stone-900">Følg jeres investeringer gennem nyhedsstrømmen</h2>
        <p className="mt-2 max-w-prose text-sm text-stone-600">
          Tilføj de aktier, ETF&apos;er og investeringsforeninger, I holder øje med. Appen henter kurser og de seneste
          nyheder og analytikeromtaler for 7, 14 eller 28 dage, og AI samler dem til en kort analyse med et bud på
          udviklingen.
        </p>
        <ol className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
          <li className="rounded-lg bg-stone-100 p-3">
            <b className="block text-xs text-forest-800">1 · TILFØJ</b>Skriv navn og eventuelt ticker i listen.
          </li>
          <li className="rounded-lg bg-stone-100 p-3">
            <b className="block text-xs text-forest-800">2 · HENT</b>Vælg periode og hent nyheder og analyser.
          </li>
          <li className="rounded-lg bg-stone-100 p-3">
            <b className="block text-xs text-forest-800">3 · ANALYSER</b>AI giver en samlet vurdering.
          </li>
        </ol>
        <p className="mt-4 text-sm text-stone-600">Har I en liste i Aktieradar, kan den importeres under listen.</p>
      </section>
    );
  }

  const papers = summaries.map((s) => ({ id: s.id, name: s.name }));

  return (
    <section aria-label="Oversigt">
      <HoldingsPanel snapshot={snapshot} papers={papers} />
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(15rem,1fr))]">
        {summaries.map((s) => {
          const a = s.latestAnalysis;
          const counts = PERIODS.filter((p) => s.newsCounts[p] !== undefined).map((p) => `${p} dage: ${s.newsCounts[p]}`);
          return (
            <Link
              key={s.id}
              href={`/investeringer/${s.id}`}
              className="flex min-w-0 flex-col gap-2 rounded-xl border border-stone-200 bg-white p-4 transition hover:border-forest-700"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-words font-semibold text-stone-900">{s.name}</h3>
                  <span className="text-xs text-stone-500">{s.ticker || "Ingen ticker"}</span>
                </div>
                {a ? (
                  <StancePill stance={a.stance} />
                ) : (
                  <span className="whitespace-nowrap rounded-full border border-stone-200 px-2.5 py-0.5 text-xs text-stone-500">
                    Ingen analyse
                  </span>
                )}
              </div>
              <div className="space-y-0.5">
                <PriceLine quote={s.quote} />
                <PerfLine quote={s.quote} />
              </div>
              <p className="line-clamp-3 text-sm text-stone-600">
                {a?.headline || "Hent nyheder og lav en AI analyse for at se en vurdering her."}
              </p>
              <HoldingLine id={s.id} snapshot={snapshot} papers={papers} />
              <div className="mt-auto flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-stone-500">
                <span>{counts.length ? `Nyheder · ${counts.join(" · ")}` : "Ingen nyheder hentet"}</span>
                {a && <span>Analyse {formatAgo(a.createdAt, now)}</span>}
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
