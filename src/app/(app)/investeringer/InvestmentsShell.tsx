"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import type { InvestmentSummary, UpdateStatus } from "@/lib/investments/types";
import { addInvestment } from "./actions";
import { ImportExport } from "./ImportExport";
import { UpdateStatusBox } from "./UpdateStatusBox";
import { useDailyUpdate } from "./useDailyUpdate";

/**
 * Rammen om fanen: listen over papirer (til venstre på store skærme,
 * sammenklappet på mobil), et link til oversigten og selve indholdet.
 * Ligger i layoutet, så den daglige opdatering fortsætter, når man skifter
 * mellem oversigten og et papir.
 */
export function InvestmentsShell({
  summaries,
  update,
  children,
}: {
  summaries: InvestmentSummary[];
  update: UpdateStatus;
  children: React.ReactNode;
}) {
  const params = useParams<{ id?: string }>();
  const selected = params.id ?? null;
  const [listOpen, setListOpen] = useState(false);

  const oldestQuoteAt = summaries.length ? Math.min(...summaries.map((s) => s.quote?.at ?? 0)) : null;
  const daily = useDailyUpdate(update, oldestQuoteAt);

  return (
    <div className="mt-4 grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <aside className="rounded-xl border border-stone-200 bg-white" aria-label="Jeres liste">
        <div className="flex items-baseline justify-between px-4 pb-2 pt-3">
          <h2 className="text-sm font-semibold text-stone-900">Jeres liste</h2>
          <span className="text-xs text-stone-500">
            {summaries.length} {summaries.length === 1 ? "papir" : "papirer"}
          </span>
        </div>
        <div className="px-3 pb-2">
          <UpdateStatusBox
            status={daily.status}
            error={daily.error}
            onStartNow={() => void daily.startNow()}
            onSettingsSaved={(s) => daily.setStatus((prev) => ({ ...prev, ...s }))}
          />
        </div>

        <button
          type="button"
          onClick={() => setListOpen(!listOpen)}
          aria-expanded={listOpen}
          aria-controls="investment-list"
          className="mx-3 mb-2 flex w-[calc(100%-1.5rem)] items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50 lg:hidden"
        >
          {listOpen ? "Skjul listen" : "Vis listen"}
          <span aria-hidden="true">{listOpen ? "▴" : "▾"}</span>
        </button>

        <div id="investment-list" className={`${listOpen ? "block" : "hidden"} lg:block`}>
          <StockList summaries={summaries} selected={selected} />
          <AddForm />
          <ImportExport summaries={summaries} />
        </div>
      </aside>

      <div className="min-w-0 space-y-4">
        {summaries.length > 0 && <OverviewLink selected={selected} />}
        {children}
      </div>
    </div>
  );
}

function StockList({ summaries, selected }: { summaries: InvestmentSummary[]; selected: string | null }) {
  if (!summaries.length) {
    return <p className="px-4 pb-3 text-sm text-stone-500">Listen er tom. Tilføj jeres første papir herunder.</p>;
  }
  return (
    <ul className="space-y-0.5 px-2 pb-2">
      {summaries.map((s) => (
        <li key={s.id}>
          <Link
            href={`/investeringer/${s.id}`}
            aria-current={s.id === selected ? "page" : undefined}
            className={`block rounded-lg px-2.5 py-1.5 transition ${
              s.id === selected ? "bg-forest-100" : "hover:bg-stone-100"
            }`}
          >
            <span className="block break-words text-sm font-medium text-stone-900">{s.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Link til fanens forside. Markeret, når man står på oversigten. */
function OverviewLink({ selected }: { selected: string | null }) {
  return (
    <nav aria-label="Investeringer">
      <Link
        href="/investeringer"
        aria-current={selected ? undefined : "page"}
        className={`inline-flex items-center rounded-full border px-3 py-1 text-sm transition ${
          selected
            ? "border-white/40 bg-white text-stone-800 hover:border-forest-700"
            : "border-forest-900 bg-forest-900 text-white"
        }`}
      >
        Oversigt
      </Link>
    </nav>
  );
}

function AddForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    const r = await addInvestment({ name, ticker });
    setBusy(false);
    if (r.status === "error") {
      setError(r.message);
      return;
    }
    setName("");
    setTicker("");
    router.push(`/investeringer/${r.id}`);
    router.refresh();
  }

  const input =
    "w-full min-w-0 rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-forest-700 focus:outline-none";
  return (
    <form onSubmit={submit} autoComplete="off" className="space-y-2 border-t border-stone-200 px-4 pb-4 pt-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Tilføj papir</h3>
      <div>
        <label htmlFor="inv-name" className="text-xs text-stone-600">
          Navn (bruges som søgeord til nyheder)
        </label>
        <input
          id="inv-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="fx Novo Nordisk"
          maxLength={80}
          required
          className={input}
        />
      </div>
      <div>
        <label htmlFor="inv-ticker" className="text-xs text-stone-600">
          Ticker (valgfri, bruges til at finde kursen)
        </label>
        <input
          id="inv-ticker"
          value={ticker}
          onChange={(e) => setTicker(e.target.value)}
          placeholder="NOVO B"
          maxLength={20}
          className={input}
        />
      </div>
      <button
        type="submit"
        disabled={busy || !name.trim()}
        className="w-full rounded-lg bg-forest-900 px-4 py-2 text-sm font-medium text-white hover:bg-forest-800 disabled:opacity-50"
      >
        {busy ? "Tilføjer…" : "Tilføj til listen"}
      </button>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </form>
  );
}
