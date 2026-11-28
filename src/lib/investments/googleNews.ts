import type { NewsItem, NewsKind, Period } from "./types";

// Nyheder fra Google News RSS. Ingen nøgle, men Google tillader ikke kald
// direkte fra browseren, så det sker på serveren.

/** Overskrifter, der handler om analytikere - samme ord som ANALYST_RX i Aktieradar. */
export const ANALYST_RX =
  /analyst|price target|upgrade|downgrade|rating|overweight|underweight|outperform|underperform|buy rating|sell rating|kursmål|anbefal|analytiker/i;

/**
 * Kun den internationale udgave virker: Google News har ingen dansk udgave
 * (da/DK sender videre til den norske).
 */
export function feedUrl(query: string): string {
  return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
}

/**
 * De to forespørgsler pr. periode. Analytikerforespørgslen kommer først, så
 * dens hits beholder typen "analyse", når nyhedsforespørgslen også finder dem.
 * when: må ikke kombineres med site: OR grupper - det virker ikke hos Google.
 */
export function newsQueries(name: string, period: Period): [string, NewsKind][] {
  const base = `"${name}"`;
  return [
    [`${base} (analyst OR analysts OR "price target" OR upgrade OR downgrade OR "rating") when:${period}d`, "analyse"],
    [`${base} when:${period}d`, "nyhed"],
  ];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeXml(s: string): string {
  return s
    .replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

function tag(xml: string, name: string): string | null {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? decodeXml(m[1]).trim() : null;
}

type FeedItem = Omit<NewsItem, "kind" | "tone">;

/** Læser <item>-elementerne i et RSS feed og fjerner " - Kilde" fra titlen. */
export function parseFeed(xml: string): FeedItem[] {
  const out: FeedItem[] = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const body = m[1];
    let title = tag(body, "title") ?? "";
    const source = tag(body, "source") ?? "";
    if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    const parsed = Date.parse(tag(body, "pubDate") ?? "");
    if (title) {
      out.push({
        title,
        source,
        url: tag(body, "link") ?? "",
        date: Number.isFinite(parsed) ? parsed : 0,
      });
    }
  }
  return out;
}

const titleKey = (title: string) =>
  title.toLowerCase().replace(/[^\p{L}\p{N}_]+/gu, " ").trim();

/**
 * Samler resultaterne fra de to forespørgsler: dubletter (ud fra normaliseret
 * titel) fjernes, nyheder ældre end perioden fjernes, nyeste først, højst 120.
 */
export function combineFeeds(
  feeds: [FeedItem[], NewsKind][],
  period: Period,
  now: number,
): NewsItem[] {
  const seen = new Map<string, NewsItem>();
  for (const [items, kind] of feeds) {
    for (const it of items) {
      const key = titleKey(it.title);
      if (seen.has(key)) continue;
      seen.set(key, {
        ...it,
        kind: kind === "analyse" || ANALYST_RX.test(it.title) ? "analyse" : "nyhed",
      });
    }
  }
  const since = now - period * 86_400_000 - 3_600_000;
  return [...seen.values()]
    .filter((i) => !i.date || i.date >= since)
    .sort((a, b) => b.date - a.date)
    .slice(0, 120);
}

export class NewsFetchError extends Error {
  constructor() {
    super("Google News kunne ikke nås. Tjek internetforbindelsen og prøv igen.");
    this.name = "NewsFetchError";
  }
}

async function readFeed(url: string): Promise<FeedItem[]> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Budget Investeringer)" },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new NewsFetchError();
  }
  if (!res.ok) throw new NewsFetchError();
  return parseFeed(await res.text());
}

export async function fetchNews(name: string, period: Period): Promise<NewsItem[]> {
  const queries = newsQueries(name, period);
  const feeds: [FeedItem[], NewsKind][] = [];
  // Rækkefølgen betyder noget (analyse først), men begge kan hentes samtidig.
  const results = await Promise.all(queries.map(([q]) => readFeed(feedUrl(q))));
  results.forEach((items, i) => feeds.push([items, queries[i][1]]));
  return combineFeeds(feeds, period, Date.now());
}
