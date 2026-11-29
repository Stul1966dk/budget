"use client";

// Beholdning fra bankens Performance filer: gevinst/tab pr. papir. Filerne
// læses i browseren; kun tallene sendes til serveren og gemmes.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "../ConfirmDialog";
import { changeClass, formatPct } from "@/lib/investments/formatInvestment";
import {
  paperFor,
  readPerformanceFile,
  returnPct,
  sumHoldings,
  type Holding,
  type HoldingsSnapshot,
} from "@/lib/investments/performanceFile";
import { clearHoldings, linkHolding, saveHoldings } from "./actions";

type Paper = { id: string; name: string };

const krFmt = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 0 });
const kr = (v: number) => `${krFmt.format(v).replace("-", "−")} kr.`;
const signedKr = (v: number) => `${Math.round(v) > 0 ? "+" : ""}${kr(v)}`;

function breakdown(h: Holding) {
  return [
    `Urealiseret: ${signedKr(h.unrealised)}`,
    `Realiseret: ${signedKr(h.realised)}`,
    `Udbytte og renter: ${signedKr(h.dividends)}`,
    `Værdi ved periodens start: ${kr(h.primo)}`,
    `Køb og salg i perioden: ${signedKr(h.transactions)}`,
  ].join("\n");
}

function Gain({ holding }: { holding: Holding }) {
  const pct = returnPct(holding);
  return (
    <span className="tabular-nums" title={breakdown(holding)}>
      <b className={`whitespace-nowrap font-semibold ${changeClass(holding.total)}`}>
        {signedKr(holding.total)}
        {pct !== null && ` (${formatPct(pct)})`}
      </b>
      {" "}
      <span className="whitespace-nowrap text-stone-500">· værdi {kr(holding.ultimo)}</span>
    </span>
  );
}

/** Linjen på et papirs kort i oversigten. */
export function HoldingLine({ id, snapshot, papers }: { id: string; snapshot: HoldingsSnapshot; papers: Paper[] }) {
  const mine = snapshot.holdings.filter((h) => paperFor(snapshot.links, h.name, papers) === id);
  if (!mine.length) return null;
  return (
    <div className="border-t border-stone-200 pt-2 text-xs">
      <span className="text-stone-500">Gevinst/tab </span>
      <Gain holding={sumHoldings(mine)} />
    </div>
  );
}

const dateFmt = new Intl.DateTimeFormat("da-DK", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Copenhagen",
});

/** Upload, samlet resultat og tilknytning af bankens navne til papirerne. */
export function HoldingsPanel({ snapshot, papers }: { snapshot: HoldingsSnapshot; papers: Paper[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  // Den første prøveudgave gemte tallene i browseren - ryd dem væk.
  useEffect(() => {
    try {
      localStorage.removeItem("budget.investments.holdings");
    } catch {
      // Lagring kan være slået fra.
    }
  }, []);

  async function run(action: () => Promise<{ status: "success" } | { status: "error"; message: string }>) {
    setBusy(true);
    setError(null);
    const r = await action();
    setBusy(false);
    if (r.status === "error") setError(r.message);
    else router.refresh();
  }

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    setError(null);
    const holdings: Holding[] = [];
    const files = [...list];
    if (fileRef.current) fileRef.current.value = "";
    for (const file of files) {
      try {
        holdings.push(...(await readPerformanceFile(await file.arrayBuffer())));
      } catch (err) {
        setError(`${file.name}: ${err instanceof Error ? err.message : "Filen kunne ikke læses."}`);
        return;
      }
    }
    await run(() => saveHoldings({ holdings, files: files.length }));
  }

  const { holdings, importedAt } = snapshot;
  const names = [...new Set(holdings.map((h) => h.name))];
  const unlinked = names.filter((n) => !paperFor(snapshot.links, n, papers));
  const total = sumHoldings(holdings);

  return (
    <section aria-label="Beholdning" className="mb-3 space-y-2 rounded-xl border border-stone-200 bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-stone-900">Jeres beholdning</h2>
        <label
          className={`rounded-lg bg-forest-900 px-3 py-1.5 text-xs font-medium text-white ${
            busy ? "opacity-50" : "cursor-pointer hover:bg-forest-800"
          }`}
        >
          {busy ? "Gemmer…" : holdings.length ? "Upload nye filer" : "Upload Performance filer"}
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx"
            multiple
            disabled={busy}
            className="sr-only"
            onChange={(e) => onFiles(e.target.files)}
          />
        </label>
      </div>
      {error && <p className="text-xs text-red-700">{error}</p>}

      {!holdings.length ? (
        <p className="text-xs text-stone-500">
          Vælg alle bankens Performance filer på én gang. De erstatter den forrige upload.
        </p>
      ) : (
        <>
          <p>
            <span className="text-stone-500">Samlet gevinst/tab </span>
            <Gain holding={total} />
          </p>
          <p className="text-xs text-stone-500">
            {snapshot.files} {snapshot.files === 1 ? "fil" : "filer"}, {holdings.length} linjer
            {importedAt ? `, indlæst ${dateFmt.format(importedAt)}` : ""}.{" "}
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmClear(true)}
              className="font-medium text-forest-800 underline"
            >
              Fjern tallene
            </button>
          </p>

          <details className="text-xs">
            <summary className="cursor-pointer select-none font-medium text-stone-700">
              Tilknytning til listen
              {unlinked.length > 0 && ` · ${unlinked.length} uden papir på listen`}
            </summary>
            <ul className="mt-2 space-y-1.5">
              {names.map((name) => (
                <li key={name} className="grid items-center gap-1 sm:grid-cols-[10rem_minmax(0,18rem)_1fr] sm:gap-3">
                  <span className="break-words font-medium text-stone-800">{name}</span>
                  <select
                    aria-label={`Papir for ${name}`}
                    value={paperFor(snapshot.links, name, papers)}
                    disabled={busy}
                    onChange={(e) => {
                      const paperId = e.target.value;
                      void run(() => linkHolding(name, paperId));
                    }}
                    className="w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-stone-800"
                  >
                    <option value="">Ikke på listen</option>
                    {papers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <Gain holding={sumHoldings(holdings.filter((h) => h.name === name))} />
                </li>
              ))}
            </ul>
          </details>
        </>
      )}

      {confirmClear && (
        <ConfirmDialog
          title="Fjern tallene?"
          description="Gevinst/tab fjernes for hele husstanden. Tilknytningerne huskes, og I kan uploade filerne igen."
          confirmLabel="Fjern tallene"
          cancelLabel="Behold"
          onConfirm={() => {
            setConfirmClear(false);
            void run(clearHoldings);
          }}
          onCancel={() => setConfirmClear(false)}
        />
      )}
    </section>
  );
}
