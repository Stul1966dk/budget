import type { Analysis, Stance } from "./types";

const numFmt = new Intl.NumberFormat("da-DK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "280,60" - to decimaler, dansk format. */
export function formatNumber(v: number): string {
  return numFmt.format(v);
}

/** "+1,21 %", "−0,40 %" (rigtigt minustegn) eller "0,00 %". */
export function formatPct(v: number): string {
  const sign = v >= 0.005 ? "+" : v <= -0.005 ? "−" : "";
  return `${sign}${numFmt.format(Math.abs(v))} %`;
}

/** Tailwind farve til en ændring: grøn op, rød ned, grå uændret. */
export function changeClass(v: number | null | undefined): string {
  if (v == null || Math.abs(v) < 0.005) return "text-stone-500";
  return v > 0 ? "text-green-700" : "text-red-700";
}

/** "lige nu", "for 5 min. siden", "for 3 t. siden", "i går", "for 4 dage siden". */
export function formatAgo(ms: number, now: number = Date.now()): string {
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return "lige nu";
  if (m < 60) return `for ${m} min. siden`;
  const hrs = Math.round(m / 60);
  if (hrs < 24) return `for ${hrs} t. siden`;
  const d = Math.round(hrs / 24);
  return d === 1 ? "i går" : `for ${d} dage siden`;
}

export const STANCE: Record<Stance, { label: string; arrow: string; pill: string; text: string }> = {
  positiv: { label: "Positiv", arrow: "↑", pill: "bg-green-100 text-green-800", text: "text-green-700" },
  neutral: { label: "Neutral", arrow: "→", pill: "bg-stone-100 text-stone-700", text: "text-stone-500" },
  negativ: { label: "Negativ", arrow: "↓", pill: "bg-red-100 text-red-800", text: "text-red-700" },
};

/** Kun https:// links må åbnes fra nyhedslisten. */
export function safeUrl(u: unknown): string | null {
  return typeof u === "string" && /^https:\/\//i.test(u) ? u : null;
}

export function latestOf(analyses: (Analysis | undefined)[]): Analysis | undefined {
  return analyses
    .filter((a): a is Analysis => !!a)
    .sort((a, b) => b.createdAt - a.createdAt)[0];
}
