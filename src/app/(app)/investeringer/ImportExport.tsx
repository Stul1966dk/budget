"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  chunkStocks,
  isDuplicate,
  MAX_IMPORT_BYTES,
  parseExportFile,
  type ExportStock,
} from "@/lib/investments/exportFormat";
import type { InvestmentSummary } from "@/lib/investments/types";
import { importInvestments, refreshInvestmentQuotes } from "./actions";

type Preview = { fileName: string; fresh: ExportStock[]; duplicates: number; invalid: number };

/**
 * Eksport og import i Aktieradars format. Filen læses og tjekkes i browseren
 * til forhåndsvisningen og sendes derefter i bidder til serveren, som tjekker
 * hver post igen. Alt fra filen vises som tekst, aldrig som HTML.
 */
export function ImportExport({ summaries }: { summaries: InvestmentSummary[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  function reset() {
    setPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function onFile(file: File | undefined) {
    setError(null);
    setResult(null);
    setPreview(null);
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setError("Filen er større end 20 MB. Eksporter igen med \"kun listen\", og prøv med den fil.");
      return;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      setError("Filen kunne ikke læses som JSON. Vælg den fil, Aktieradar eller Budget appen har eksporteret.");
      return;
    }
    try {
      const parsed = parseExportFile(raw);
      const known: { name: string; symbol?: string | null }[] = [...summaries];
      const fresh: ExportStock[] = [];
      let duplicates = 0;
      for (const s of parsed.stocks) {
        if (known.some((k) => isDuplicate(k, s))) duplicates++;
        else {
          fresh.push(s);
          known.push(s);
        }
      }
      setPreview({ fileName: file.name, fresh, duplicates, invalid: parsed.skippedInvalid });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Filen kunne ikke bruges.");
    }
  }

  async function confirm() {
    if (!preview) return;
    setError(null);
    const chunks = chunkStocks(preview.fresh);
    const added: string[] = [];
    let skipped = preview.duplicates;
    let invalid = preview.invalid;
    for (let i = 0; i < chunks.length; i++) {
      setBusy(chunks.length > 1 ? `Importerer… del ${i + 1} af ${chunks.length}` : "Importerer…");
      const r = await importInvestments(chunks[i]);
      if (r.status === "error") {
        setError(r.message);
        break;
      }
      added.push(...r.added);
      skipped += r.skipped;
      invalid += r.invalid;
    }
    if (added.length) {
      setBusy("Henter kurser for de nye papirer…");
      await refreshInvestmentQuotes(added);
    }
    setBusy(null);
    reset();
    setResult(
      `${added.length} ${added.length === 1 ? "papir" : "papirer"} importeret` +
        (skipped ? `, ${skipped} sprunget over, fordi de allerede fandtes` : "") +
        (invalid ? `, ${invalid} ugyldige sprunget over` : "") +
        ".",
    );
    router.refresh();
  }

  const btn =
    "inline-flex items-center rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50";

  return (
    <div className="space-y-3 border-t border-stone-200 px-4 pb-4 pt-3 text-xs text-stone-600">
      <div className="space-y-1.5">
        <h3 className="font-semibold uppercase tracking-wide text-stone-500">Eksporter listen</h3>
        <div className="flex flex-wrap gap-1.5">
          <a className={btn} href="/api/investeringer/eksport?history=0" download title="Navne, tickere og kurssymboler. Lille fil.">
            Kun listen
          </a>
          <a
            className={btn}
            href="/api/investeringer/eksport?history=1"
            download
            title="Også nyheder, AI analyser og beskrivelser. Større fil."
          >
            Listen med nyheder, analyser og beskrivelser
          </a>
        </div>
      </div>

      <div className="space-y-1.5">
        <h3 className="font-semibold uppercase tracking-wide text-stone-500">Importer fra fil</h3>
        <label className="block">
          <span className="sr-only">Vælg eksportfil</span>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            disabled={!!busy}
            onChange={(e) => onFile(e.target.files?.[0])}
            className="block w-full text-xs file:mr-2 file:rounded-lg file:border file:border-stone-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-stone-700 hover:file:bg-stone-100"
          />
        </label>
        <p className="text-stone-500">JSON fil fra Aktieradar eller fra Budget appens egen eksport.</p>

        {preview && (
          <div className="space-y-2 rounded-lg bg-stone-100 p-3">
            <p className="break-words font-medium text-stone-800">{preview.fileName}</p>
            <ul className="space-y-0.5">
              <li>
                {preview.fresh.length} {preview.fresh.length === 1 ? "nyt papir" : "nye papirer"}
              </li>
              <li>{preview.duplicates} springes over, fordi de allerede findes</li>
              {preview.invalid > 0 && <li>{preview.invalid} ugyldige poster springes over</li>}
            </ul>
            {preview.fresh.length > 0 && (
              <p className="break-words text-stone-500">
                {preview.fresh
                  .slice(0, 8)
                  .map((s) => s.name)
                  .join(", ")}
                {preview.fresh.length > 8 ? ` og ${preview.fresh.length - 8} mere` : ""}
              </p>
            )}
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={confirm}
                disabled={!!busy || !preview.fresh.length}
                className="rounded-lg bg-forest-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-forest-800 disabled:opacity-50"
              >
                Importer {preview.fresh.length}
              </button>
              <button type="button" onClick={reset} disabled={!!busy} className={btn}>
                Annuller
              </button>
            </div>
          </div>
        )}
        {busy && <p role="status">{busy}</p>}
        {error && <p className="text-red-700">{error}</p>}
        {result && <p className="text-green-800">{result}</p>}
      </div>
    </div>
  );
}
