"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "../../ConfirmDialog";
import { formatAgo, safeUrl } from "@/lib/investments/formatInvestment";
import type { Analysis, InvestmentDetail, NewsPack, Period } from "@/lib/investments/types";
import { PERIODS } from "@/lib/investments/types";
import {
  analyseInvestment,
  describeInvestment,
  fetchInvestmentNews,
  removeInvestment,
  updateInvestment,
} from "../actions";
import { PerfLine, PriceLine, StancePill } from "../QuoteParts";

type Busy = { kind: "news" | "ai"; text: string } | null;
type Msg = { text: string; bad?: boolean } | null;

const btn =
  "rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50";
const primary =
  "rounded-lg bg-forest-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-forest-800 disabled:opacity-50";

export function StockDetail({ stock, aiAvailable }: { stock: InvestmentDetail; aiAvailable: boolean }) {
  const router = useRouter();
  const [period, setPeriod] = useState<Period>(7);
  const [filter, setFilter] = useState<"alle" | "analyse" | "nyhed">("alle");
  const [busy, setBusy] = useState<Busy>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  // Stiger, når man trykker "Stop", så et svar der kommer bagefter ignoreres.
  const run = useRef(0);

  const pack = stock.news[period];

  async function analyse(p: Period) {
    const token = ++run.current;
    setBusy({ kind: "ai", text: "Claude læser overskrifterne og skriver analysen…" });
    setMsg(null);
    const r = await analyseInvestment(stock.id, p);
    if (token !== run.current) return;
    setBusy(null);
    if (r.status === "error") setMsg({ text: r.message, bad: true });
    router.refresh();
  }

  async function fetchNews(p: Period, thenAnalyse: boolean) {
    const token = ++run.current;
    setBusy({ kind: "news", text: `Henter nyheder og analyser for de seneste ${p} dage…` });
    setMsg(null);
    const r = await fetchInvestmentNews(stock.id, p);
    if (token !== run.current) return;
    setBusy(null);
    router.refresh();
    if (r.status === "error") {
      setMsg({ text: r.message, bad: true });
      return;
    }
    if (!r.count) {
      setMsg({ text: `Ingen nyheder fundet for de seneste ${p} dage. Prøv et andet søgeord.` });
      return;
    }
    if (thenAnalyse && aiAvailable) await analyse(p);
  }

  function stop() {
    run.current++;
    setBusy(null);
    setMsg({ text: "Visningen blev stoppet. Analysen gemmes stadig, hvis den bliver færdig. Genindlæs siden om lidt." });
  }

  async function remove() {
    setConfirmRemove(false);
    const r = await removeInvestment(stock.id);
    if (r.status === "error") {
      setMsg({ text: r.message, bad: true });
      return;
    }
    router.push("/investeringer");
    router.refresh();
  }

  if (editing) {
    return (
      <EditForm
        stock={stock}
        onCancel={() => setEditing(false)}
        onSaved={(nameChanged) => {
          setEditing(false);
          setMsg(
            nameChanged
              ? { text: "Navnet er rettet. Klik “Hent igen” for at hente nyheder med det nye navn." }
              : null,
          );
          router.refresh();
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-2xl font-semibold text-white">{stock.name}</h2>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
            {stock.ticker && <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-stone-700">{stock.ticker}</span>}
            <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-stone-700">Søger på: {stock.name}</span>
          </div>
        </div>
        <div className="flex gap-1.5">
          <button type="button" disabled={!!busy} onClick={() => setEditing(true)} className={`${btn} bg-white`}>
            Ret
          </button>
          <button type="button" onClick={() => setConfirmRemove(true)} className={`${btn} bg-white text-red-700`}>
            Fjern
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-stone-200 bg-white px-4 py-3">
        <PriceLine quote={stock.quote} />
        <PerfLine quote={stock.quote} />
      </div>

      <ProfileBox stock={stock} aiAvailable={aiAvailable} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex gap-0.5 rounded-xl bg-white/20 p-1" role="group" aria-label="Periode">
          {PERIODS.map((p) => {
            const pk = stock.news[p];
            return (
              <button
                key={p}
                type="button"
                aria-pressed={period === p}
                onClick={() => {
                  setPeriod(p);
                  setFilter("alle");
                  setMsg(null);
                }}
                className={`flex flex-col items-center rounded-lg px-3.5 py-1.5 leading-tight transition ${
                  period === p ? "bg-white text-stone-900 shadow-sm" : "text-white hover:bg-white/10"
                }`}
              >
                <b className="text-sm font-semibold">{p} dage</b>
                <small className={`text-xs ${period === p ? "text-stone-500" : "text-white/80"}`}>
                  {pk ? `${pk.items.length} stk.` : "ikke hentet"}
                </small>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => fetchNews(period, !pack)}
            className={pack ? `${btn} bg-white` : primary}
          >
            {pack ? "Hent igen" : aiAvailable ? "Hent og analyser" : "Hent nyheder"}
          </button>
          {pack && (
            <button
              type="button"
              disabled={!!busy || !aiAvailable || !pack.items.length}
              onClick={() => analyse(period)}
              className={primary}
            >
              {stock.analysis[period] ? "Lav ny AI analyse" : "Lav AI analyse"}
            </button>
          )}
          {busy?.kind === "ai" && (
            <button type="button" onClick={stop} className={`${btn} bg-white`}>
              Stop
            </button>
          )}
        </div>
      </div>

      <div role="status" className={`flex min-h-5 items-center gap-2 text-sm ${msg?.bad ? "text-red-100" : "text-white/90"}`}>
        {busy ? (
          <>
            <span
              className="h-3.5 w-3.5 flex-none animate-spin rounded-full border-2 border-white/40 border-t-white"
              aria-hidden="true"
            />
            {busy.text}
          </>
        ) : msg ? (
          <span className={msg.bad ? "rounded-lg bg-red-50 px-3 py-1.5 text-red-800" : ""}>{msg.text}</span>
        ) : null}
      </div>

      <AnalysisCard analysis={stock.analysis[period]} pack={pack} period={period} aiAvailable={aiAvailable} />
      {pack && <NewsList pack={pack} period={period} filter={filter} onFilter={setFilter} />}

      {confirmRemove && (
        <ConfirmDialog
          title={`Fjern ${stock.name}?`}
          description="Papiret fjernes fra listen sammen med dets nyheder, analyser og beskrivelse."
          confirmLabel="Fjern fra listen"
          cancelLabel="Behold"
          onConfirm={remove}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Om selskabet

function ProfileBox({ stock, aiAvailable }: { stock: InvestmentDetail; aiAvailable: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Navnet, beskrivelsen sidst blev bestilt for - så den hentes igen efter en rettelse.
  const requestedFor = useRef<string | null>(null);
  const pr = stock.profile;

  async function load() {
    requestedFor.current = stock.name;
    setLoading(true);
    setError(null);
    const r = await describeInvestment(stock.id);
    setLoading(false);
    if (r.status === "error") setError(r.message);
    router.refresh();
  }

  useEffect(() => {
    // Hentes automatisk første gang papiret åbnes og gemmes derefter.
    if (!pr && aiAvailable && requestedFor.current !== stock.name) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pr, aiAvailable, stock.name]);

  if (!pr) {
    if (!aiAvailable) return null;
    return (
      <section aria-label="Om selskabet" className="rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-500">
        {error ? (
          <>
            {error}{" "}
            <button type="button" onClick={load} className="font-medium text-forest-800 underline">
              Prøv igen
            </button>
          </>
        ) : (
          "Henter beskrivelse af selskabet…"
        )}
      </section>
    );
  }

  const facts = (
    [
      ["Hovedsæde", pr.hq],
      ["Branche", pr.sector],
      ["Børs", pr.exchange],
      ["Grundlagt", pr.founded],
    ] as const
  ).filter(([, v]) => v);

  return (
    <section aria-label="Om selskabet" className="rounded-xl border border-stone-200 bg-white px-4 py-3">
      <p className="text-sm text-stone-800">{pr.summary}</p>
      {facts.length > 0 && (
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wide text-stone-500">{k}</dt>
              <dd className="text-sm text-stone-800">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {pr.offerings.length > 0 && (
        <div className="mt-3">
          <span className="text-[11px] uppercase tracking-wide text-stone-500">Kerneydelser</span>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {pr.offerings.map((o, i) => (
              <li key={i} className="rounded-full border border-stone-200 px-2.5 py-0.5 text-xs text-stone-700">
                {o}
              </li>
            ))}
          </ul>
        </div>
      )}
      {pr.note && <p className="mt-3 text-xs text-stone-500">{pr.note}</p>}
      <p className="mt-3 text-xs text-stone-400">
        AI beskrivelse af {pr.by || "AI"}, {formatAgo(pr.createdAt)}. Kan være forældet.{" "}
        {loading ? (
          "Opdaterer…"
        ) : (
          <button type="button" onClick={load} disabled={!aiAvailable} className="font-medium text-forest-800 underline disabled:text-stone-400">
            Opdater
          </button>
        )}
      </p>
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </section>
  );
}

// ---------------------------------------------------------------- AI analyse

const dtFmt = new Intl.DateTimeFormat("da-DK", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Copenhagen",
});

function AnalysisCard({
  analysis: a,
  pack,
  period,
  aiAvailable,
}: {
  analysis: Analysis | undefined;
  pack: NewsPack | undefined;
  period: Period;
  aiAvailable: boolean;
}) {
  const eyebrow = <span className="text-xs font-semibold uppercase tracking-wide text-stone-500">AI analyse · {period} dage</span>;
  if (!a) {
    let txt: string;
    if (!pack) txt = `Hent nyheder for de seneste ${period} dage. Derefter samler AI dem til en kort analyse med et bud på udviklingen.`;
    else if (!pack.items.length) txt = "Der er ingen overskrifter at analysere for denne periode.";
    else if (!aiAvailable) txt = "Der er ingen Claude API nøgle på serveren. Tilføj ANTHROPIC_API_KEY for at lave AI analyser. Nyhederne står herunder.";
    else txt = `${pack.items.length} overskrifter er klar. Tryk på “Lav AI analyse” for at få en samlet vurdering.`;
    return (
      <section aria-label="AI analyse" className="rounded-xl border border-stone-200 bg-white p-4">
        {eyebrow}
        <p className="mt-2 max-w-prose text-sm text-stone-500">{txt}</p>
      </section>
    );
  }

  const items = pack?.items ?? [];
  const n = { "+": 0, "0": 0, "-": 0 };
  for (const it of items) if (it.tone) n[it.tone]++;
  const tot = n["+"] + n["0"] + n["-"];
  const w = (k: keyof typeof n) => `${((100 * n[k]) / tot).toFixed(1)}%`;
  const stale = pack && a.newsFetchedAt && pack.fetchedAt > a.newsFetchedAt;

  return (
    <section aria-label="AI analyse" className="space-y-4 rounded-xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        {eyebrow}
        <StancePill stance={a.stance} />
        <span className="text-xs text-stone-500">Sikkerhed: {a.confidence}</span>
      </div>
      {a.headline && <p className="max-w-prose text-lg font-medium leading-snug text-stone-900">{a.headline}</p>}
      {a.summary && <p className="max-w-prose text-sm text-stone-700">{a.summary}</p>}

      {tot > 0 && (
        <div className="space-y-1.5">
          <div
            className="flex h-2 overflow-hidden rounded bg-stone-100"
            role="img"
            aria-label={`${n["+"]} positive, ${n["0"]} neutrale og ${n["-"]} negative overskrifter`}
          >
            <i className="block h-full bg-green-600" style={{ width: w("+") }} />
            <i className="block h-full bg-stone-400" style={{ width: w("0") }} />
            <i className="block h-full bg-red-600" style={{ width: w("-") }} />
          </div>
          <div className="flex flex-wrap gap-x-4 text-xs text-stone-500">
            <span>
              <b className="font-semibold text-stone-800">{n["+"]}</b> positive
            </span>
            <span>
              <b className="font-semibold text-stone-800">{n["0"]}</b> neutrale
            </span>
            <span>
              <b className="font-semibold text-stone-800">{n["-"]}</b> negative
            </span>
          </div>
        </div>
      )}

      {(a.drivers.length > 0 || a.risks.length > 0) && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Drivere</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-stone-700 marker:text-green-600">
              {a.drivers.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500">Risici</h3>
            <ul className="list-disc space-y-1 pl-5 text-sm text-stone-700 marker:text-red-600">
              {a.risks.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {a.outlook && (
        <div className="rounded-lg bg-forest-50 px-4 py-3">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-forest-800">Bud på fremtiden</h3>
          <p className="max-w-prose text-sm text-stone-800">{a.outlook}</p>
          {a.watch.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {a.watch.map((w, i) => (
                <span key={i} className="rounded-md bg-white px-2 py-0.5 text-xs text-stone-700">
                  {w}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="space-y-0.5 border-t border-stone-200 pt-3 text-xs text-stone-500">
        <p>
          Baseret på {a.basedOn} overskrifter · lavet {dtFmt.format(a.createdAt)}
          {a.by ? ` af ${a.by}` : ""}
          {stale ? " · der er hentet nyere nyheder siden" : ""}
        </p>
        <p>Et AI bud ud fra overskrifter, ikke personlig rådgivning eller investeringsrådgivning.</p>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- Nyheder

const dayFmt = new Intl.DateTimeFormat("da-DK", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Europe/Copenhagen",
});
const tFmt = new Intl.DateTimeFormat("da-DK", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Copenhagen" });

const TONE = {
  "+": { dot: "bg-green-600", label: "Positiv" },
  "-": { dot: "bg-red-600", label: "Negativ" },
  "0": { dot: "bg-stone-400", label: "Neutral" },
} as const;

function NewsList({
  pack,
  period,
  filter,
  onFilter,
}: {
  pack: NewsPack;
  period: Period;
  filter: "alle" | "analyse" | "nyhed";
  onFilter: (f: "alle" | "analyse" | "nyhed") => void;
}) {
  const all = pack.items;
  const counts = {
    alle: all.length,
    analyse: all.filter((i) => i.kind === "analyse").length,
    nyhed: all.filter((i) => i.kind !== "analyse").length,
  };
  const shown = all.filter((i) => filter === "alle" || (filter === "analyse" ? i.kind === "analyse" : i.kind !== "analyse"));

  const dayOf = (date: number) => (date ? dayFmt.format(date) : "Ukendt dato");
  return (
    <section aria-label="Nyhedsliste" className="rounded-xl border border-stone-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-stone-900">Nyheder og analyser · {period} dage</h3>
          <p className="text-xs text-stone-500">Hentet {formatAgo(pack.fetchedAt)} fra Google News · internationale kilder</p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Filtrer">
          {(
            [
              ["alle", "Alle"],
              ["analyse", "Analyser"],
              ["nyhed", "Nyheder"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => onFilter(k)}
              className={`rounded-full border px-2.5 py-0.5 text-xs transition ${
                filter === k ? "border-forest-900 bg-forest-900 text-white" : "border-stone-300 text-stone-700 hover:bg-stone-100"
              }`}
            >
              {l} {counts[k]}
            </button>
          ))}
        </div>
      </div>

      {!shown.length ? (
        <p className="mt-3 text-sm text-stone-500">Ingen overskrifter i denne visning.</p>
      ) : (
        <div className="mt-2">
          {shown.map((it, i) => {
            const day = dayOf(it.date);
            const header = i === 0 || dayOf(shown[i - 1].date) !== day ? day : null;
            const url = safeUrl(it.url);
            const tone = it.tone ? TONE[it.tone] : null;
            return (
              <div key={i}>
                {header && (
                  <div className="border-b border-stone-200 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-stone-500">
                    {header}
                  </div>
                )}
                <article className="grid grid-cols-[0.5rem_minmax(0,1fr)] gap-x-3 border-b border-stone-100 py-2.5 last:border-0">
                  <span
                    className={`mt-1.5 h-2 w-2 rounded-full ${tone?.dot ?? "bg-stone-200"}`}
                    title={tone ? `AI tone: ${tone.label}` : "Ikke vurderet af AI"}
                  />
                  {url ? (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-words text-sm font-medium text-stone-900 hover:text-forest-800 hover:underline"
                    >
                      {it.title}
                    </a>
                  ) : (
                    <span className="break-words text-sm font-medium text-stone-900">{it.title}</span>
                  )}
                  <div className="col-start-2 mt-0.5 flex flex-wrap items-center gap-2 text-xs text-stone-500">
                    {it.kind === "analyse" && (
                      <span className="rounded bg-forest-100 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-forest-800">
                        Analyse
                      </span>
                    )}
                    <span>{it.source || "Ukendt kilde"}</span>
                    {it.date ? <span>{tFmt.format(it.date)}</span> : null}
                  </div>
                </article>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Ret papir

function EditForm({
  stock,
  onCancel,
  onSaved,
}: {
  stock: InvestmentDetail;
  onCancel: () => void;
  onSaved: (nameChanged: boolean) => void;
}) {
  const [name, setName] = useState(stock.name);
  const [ticker, setTicker] = useState(stock.ticker);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    const r = await updateInvestment({ id: stock.id, name, ticker });
    setSaving(false);
    if (r.status === "error") setError(r.message);
    else onSaved(r.nameChanged);
  }

  const input =
    "w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-forest-700 focus:outline-none";
  return (
    <form onSubmit={save} autoComplete="off" className="max-w-lg space-y-3 rounded-xl border border-stone-200 bg-white p-4">
      <h2 className="text-lg font-semibold text-stone-900">Ret papir</h2>
      <div>
        <label htmlFor="edit-name" className="text-xs text-stone-600">
          Navn (bruges som søgeord til nyheder)
        </label>
        <input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus className={input} />
      </div>
      <div>
        <label htmlFor="edit-ticker" className="text-xs text-stone-600">
          Ticker (valgfri)
        </label>
        <input id="edit-ticker" value={ticker} onChange={(e) => setTicker(e.target.value)} maxLength={20} placeholder="NOVO B" className={input} />
      </div>
      <p className="text-xs text-stone-500">
        Nyheder og analyser bliver liggende. Kurs og beskrivelse hentes igen ud fra det nye navn og den nye ticker.
      </p>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving || !name.trim()} className={primary}>
          {saving ? "Gemmer…" : "Gem"}
        </button>
        <button type="button" onClick={onCancel} className={btn}>
          Annuller
        </button>
      </div>
    </form>
  );
}

