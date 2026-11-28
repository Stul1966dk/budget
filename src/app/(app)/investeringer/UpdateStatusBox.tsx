"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatAgo } from "@/lib/investments/formatInvestment";
import type { UpdateStatus } from "@/lib/investments/types";
import { updateInvestmentSettings } from "./actions";

export function UpdateStatusBox({
  status,
  error,
  onStartNow,
  onSettingsSaved,
}: {
  status: UpdateStatus;
  error: string | null;
  onStartNow: () => void;
  onSettingsSaved: (s: { autoUpdate: boolean; autoUpdateAi: boolean }) => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  async function save(next: { autoUpdate: boolean; autoUpdateAi: boolean }) {
    setSaving(true);
    setSettingsError(null);
    const r = await updateInvestmentSettings(next);
    setSaving(false);
    if (r.status === "error") setSettingsError(r.message);
    else {
      onSettingsSaved(next);
      router.refresh();
    }
  }

  const pct = status.total ? Math.round((status.done / status.total) * 100) : 0;

  return (
    <div className="space-y-2 rounded-lg bg-stone-100 px-3 py-2 text-xs text-stone-600">
      {status.running ? (
        <>
          <div>Opdaterer alle papirer… {pct} %</div>
          <div
            className="h-1 overflow-hidden rounded bg-stone-200"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Opdatering af alle papirer"
          >
            <div className="h-full bg-forest-700 transition-all" style={{ width: `${pct}%` }} />
          </div>
          {status.current && <div>{status.current}</div>}
        </>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <span>{status.lastRunAt ? `Sidst opdateret ${formatAgo(status.lastRunAt)}` : "Ikke opdateret endnu"}</span>
          <button
            type="button"
            onClick={onStartNow}
            className="font-medium text-forest-800 underline hover:text-forest-900"
          >
            Opdater alle nu
          </button>
        </div>
      )}
      {!status.running && status.errors.length > 0 && (
        <div className="cursor-help text-red-700" title={status.errors.join("\n")}>
          {status.errors.length} {status.errors.length === 1 ? "del" : "dele"} kunne ikke opdateres. Hold musen over for
          detaljer.
        </div>
      )}
      {error && <div className="text-red-700">{error}</div>}
      <details className="pt-1">
        <summary className="cursor-pointer select-none text-stone-500 hover:text-stone-800">Indstillinger</summary>
        <div className="mt-2 space-y-1.5">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={status.autoUpdate}
              disabled={saving}
              onChange={(e) => save({ autoUpdate: e.target.checked, autoUpdateAi: status.autoUpdateAi })}
            />
            <span>Opdater alle papirer automatisk én gang om dagen, når fanen åbnes</span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={status.autoUpdateAi}
              disabled={saving || !status.autoUpdate}
              onChange={(e) => save({ autoUpdate: status.autoUpdate, autoUpdateAi: e.target.checked })}
            />
            <span>Lav også nye AI analyser ved den automatiske opdatering (koster penge hos Anthropic)</span>
          </label>
          {settingsError && <div className="text-red-700">{settingsError}</div>}
        </div>
      </details>
    </div>
  );
}
