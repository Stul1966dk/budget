// Små visningsdele til kurser og AI vurderinger. Ingen state, så de kan
// bruges fra både server og client komponenter.
import { changeClass, formatNumber, formatPct, STANCE } from "@/lib/investments/formatInvestment";
import type { Quote, Stance } from "@/lib/investments/types";

const timeFmt = new Intl.DateTimeFormat("da-DK", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Copenhagen",
});

const MISSING = "Papiret er ikke handlet så længe, så tallet kan ikke beregnes.";

function Pct({ value, title }: { value: number | null | undefined; title?: string }) {
  if (value == null) {
    return (
      <b className="cursor-help font-semibold text-stone-400" title={title ?? MISSING}>
        –
      </b>
    );
  }
  return <b className={`font-semibold ${changeClass(value)}`}>{formatPct(value)}</b>;
}

/** "280,60 DKK +1,21 %" med kilden i tooltip. */
export function PriceLine({ quote }: { quote: Quote | null }) {
  if (!quote || quote.price == null) {
    return (
      <span className="cursor-help text-sm text-stone-400" title={quote?.error ?? "Ingen kurs endnu"}>
        –
      </span>
    );
  }
  const when = quote.marketTime ? timeFmt.format(quote.marketTime) : "ukendt tidspunkt";
  return (
    <span
      className="whitespace-nowrap text-sm tabular-nums"
      title={`${quote.symbol ?? ""} ${quote.exchange ?? ""}, seneste handel ${when}. Kurser fra Yahoo Finance, kan være forsinkede.`.trim()}
    >
      <b className="font-semibold text-stone-900">
        {formatNumber(quote.price)} {quote.currency}
      </b>{" "}
      {quote.changePct != null && (
        <span className={changeClass(quote.changePct)}>{formatPct(quote.changePct)}</span>
      )}
    </span>
  );
}

/** "ÅTD +1,00 %  6 md. −2,00 %  12 md. –" */
export function PerfLine({ quote }: { quote: Quote | null }) {
  if (!quote || quote.price == null) return null;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums text-stone-500">
      <span title="Ændring siden årets start (år til dato)">
        ÅTD <Pct value={quote.ytdPct} />
      </span>
      <span title="Ændring de seneste 6 måneder">
        6 md. <Pct value={quote.m6Pct} />
      </span>
      <span title="Ændring de seneste 12 måneder">
        12 md. <Pct value={quote.y1Pct} />
      </span>
    </span>
  );
}

export function StanceArrow({ stance }: { stance: Stance | null | undefined }) {
  if (!stance) return null;
  const st = STANCE[stance] ?? STANCE.neutral;
  return (
    <span className={`font-bold ${st.text}`} title={`Seneste AI vurdering: ${st.label}`} aria-label={`AI vurdering: ${st.label}`}>
      {st.arrow}
    </span>
  );
}

export function StancePill({ stance }: { stance: Stance }) {
  const st = STANCE[stance] ?? STANCE.neutral;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.pill}`}>
      {st.arrow} {st.label}
    </span>
  );
}
