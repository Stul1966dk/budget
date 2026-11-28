import { describe, expect, it } from "vitest";
import { computeQuote, normalizeTicker, pickSymbol } from "./yahooQuote";
import { combineFeeds, decodeXml, newsQueries, parseFeed } from "./googleNews";
import { normalizeAnalysis, normalizeProfile, parseJsonReply } from "./investmentAi";
import { chunkStocks, isDuplicate, parseExportFile } from "./exportFormat";
import { investmentSlug, uniqueSlug } from "./investmentSlug";
import { formatPct } from "./formatInvestment";
import { buildAnalysisPrompt } from "./analysisPrompt";
import type { NewsItem } from "./types";

const DAY = 86400;

describe("ticker og symbol", () => {
  it("normaliserer tickeren", () => {
    expect(normalizeTicker(" novo b ")).toBe("NOVO-B");
    expect(normalizeTicker("DKIGI.CO")).toBe("DKIGI-CO");
  });

  it("vælger præcist match, så ticker + punktum, så første", () => {
    const quotes = [{ symbol: "NVO" }, { symbol: "NOVO-B.CO" }, { symbol: "NOVO-B.DE" }];
    expect(pickSymbol(quotes, "NOVO B")).toBe("NOVO-B.CO");
    expect(pickSymbol([{ symbol: "AAPL.MX" }, { symbol: "AAPL" }], "AAPL")).toBe("AAPL");
    expect(pickSymbol(quotes, "")).toBe("NVO");
    expect(pickSymbol([], "X")).toBeNull();
  });
});

describe("computeQuote", () => {
  // Seneste handel 2026-11-27 (fredag). Lukkekurser hver dag fra 2024-11-01.
  const last = Date.UTC(2026, 10, 27, 15) / 1000;
  const start = Date.UTC(2024, 10, 1, 15) / 1000;
  const timestamp: number[] = [];
  const close: (number | null)[] = [];
  for (let t = start; t <= last; t += DAY) {
    timestamp.push(t);
    close.push(100 + (t - start) / DAY / 10);
  }
  const closeAt = (iso: string) => close[timestamp.findIndex((t) => new Date(t * 1000).toISOString().startsWith(iso))]!;

  it("beregner dag, ÅTD, 6 md. og 12 md.", () => {
    const q = computeQuote(
      "TEST",
      { meta: { regularMarketPrice: 200, regularMarketTime: last, currency: "DKK", exchangeName: "CPH" }, timestamp, indicators: { quote: [{ close }] } },
      1,
    );
    const pct = (base: number) => ((200 - base) / base) * 100;
    expect(q.changePct).toBeCloseTo(pct(closeAt("2026-11-26")));
    expect(q.ytdPct).toBeCloseTo(pct(closeAt("2025-12-31")));
    expect(q.m6Pct).toBeCloseTo(pct(closeAt("2026-05-29"))); // 182 dage før
    expect(q.y1Pct).toBeCloseTo(pct(closeAt("2025-11-27"))); // 365 dage før
    expect(q.currency).toBe("DKK");
    expect(q.marketTime).toBe(last * 1000);
  });

  it("giver null, når papiret ikke er handlet så længe", () => {
    const recent = timestamp.slice(-30);
    const q = computeQuote(
      "NY",
      { meta: { regularMarketPrice: 10, regularMarketTime: last }, timestamp: recent, indicators: { quote: [{ close: close.slice(-30) }] } },
      1,
    );
    expect(q.ytdPct).toBeNull();
    expect(q.m6Pct).toBeNull();
    expect(q.y1Pct).toBeNull();
    expect(q.changePct).not.toBeNull();
  });
});

describe("Google News", () => {
  it("kører analytikerforespørgslen først", () => {
    const [[q1, k1], [q2, k2]] = newsQueries("Novo Nordisk", 7);
    expect(k1).toBe("analyse");
    expect(q1).toContain('"Novo Nordisk" (analyst OR');
    expect(q1).toMatch(/when:7d$/);
    expect(q2).toBe('"Novo Nordisk" when:7d');
    expect(k2).toBe("nyhed");
  });

  it("læser feedet og fjerner kilden fra titlen", () => {
    const xml = `<rss><channel><item><title>Novo &amp; Lilly rise - Reuters</title><link>https://news.google.com/a</link>
      <pubDate>Thu, 26 Nov 2026 10:00:00 GMT</pubDate><source url="https://reuters.com">Reuters</source></item>
      <item><title><![CDATA[Uden kilde]]></title><link>https://x</link><pubDate>ugyldig</pubDate></item></channel></rss>`;
    const items = parseFeed(xml);
    expect(items[0]).toEqual({ title: "Novo & Lilly rise", source: "Reuters", url: "https://news.google.com/a", date: Date.UTC(2026, 10, 26, 10) });
    expect(items[1].title).toBe("Uden kilde");
    expect(items[1].date).toBe(0);
    expect(decodeXml("&#228;&#x2014;")).toBe("ä—");
  });

  it("fjerner dubletter og gamle nyheder, sorterer nyeste først og markerer analyser", () => {
    const now = Date.UTC(2026, 10, 28);
    const it = (title: string, daysAgo: number) => ({ title, source: "S", url: "https://a", date: now - daysAgo * DAY * 1000 });
    const out = combineFeeds(
      [
        [[it("Analysts like it", 1)], "analyse"],
        [[it("analysts LIKE it!", 2), it("Price target raised", 3), it("Plain news", 0.5), it("Old news", 9)], "nyhed"],
      ],
      7,
      now,
    );
    expect(out.map((i) => i.title)).toEqual(["Plain news", "Analysts like it", "Price target raised"]);
    expect(out.map((i) => i.kind)).toEqual(["nyhed", "analyse", "analyse"]);
  });
});

describe("AI svar", () => {
  it("læser JSON også i kodeblok", () => {
    expect(parseJsonReply('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonReply('Her: {"a":2} tak')).toEqual({ a: 2 });
    expect(() => parseJsonReply("intet")).toThrow(/JSON/);
  });

  it("tjekker felterne og sætter toner på overskrifterne", () => {
    const items: NewsItem[] = [
      { title: "A", source: "", url: "", date: 0, kind: "nyhed" },
      { title: "B", source: "", url: "", date: 0, kind: "analyse" },
    ];
    const { analysis, items: out } = normalizeAnalysis(
      {
        stance: "meget positiv",
        confidence: "høj",
        headline: "H",
        drivers: ["x", "", 3, "y"],
        tones: [{ i: 0, t: "+" }, { i: 5, t: "-" }, { i: 1, t: "?" }],
      },
      { fetchedAt: 42, items },
      items,
      7,
    );
    expect(analysis.stance).toBe("neutral");
    expect(analysis.confidence).toBe("høj");
    expect(analysis.drivers).toEqual(["x", "y"]);
    expect(analysis.risks).toEqual([]);
    expect(analysis.basedOn).toBe(2);
    expect(analysis.newsFetchedAt).toBe(42);
    expect(analysis.by).toBe("Claude API (claude-opus-5-5)");
    expect(out[0].tone).toBe("+");
    expect(out[1].tone).toBeUndefined();
  });

  it("begrænser beskrivelsens felter", () => {
    const p = normalizeProfile({ summary: " S ", offerings: ["a", "", ...Array(10).fill("b")] }, 1);
    expect(p.summary).toBe("S");
    expect(p.offerings).toHaveLength(6);
    expect(p.hq).toBe("");
  });

  it("bygger prompten med nummererede overskrifter", () => {
    const prompt = buildAnalysisPrompt(
      { name: "Novo Nordisk", ticker: "NOVO B" },
      7,
      [{ title: "T", source: "", url: "", date: Date.UTC(2026, 10, 27, 12), kind: "analyse" }],
      Date.UTC(2026, 10, 28, 12),
    );
    expect(prompt).toContain("I dag er 2026-11-28.");
    expect(prompt).toContain("om Novo Nordisk (NOVO B) fra de seneste 7 dage");
    expect(prompt).toContain('"tones":[{"i":0,"t":"+"}]');
    expect(prompt.endsWith("[0] 2026-11-27 | ukendt kilde | ANALYSE | T")).toBe(true);
  });
});

describe("eksportfil", () => {
  it("afviser forkert format og for ny version", () => {
    expect(() => parseExportFile({ format: "andet", version: 1, stocks: [] })).toThrow(/forkert format/);
    expect(() => parseExportFile({ format: "aktieradar-export", version: 2, stocks: [] })).toThrow(/nyere version/);
    expect(() => parseExportFile([])).toThrow();
  });

  it("springer ugyldige poster og dele over", () => {
    const r = parseExportFile({
      format: "aktieradar-export",
      version: 1,
      includesHistory: true,
      stocks: [
        { name: "Novo Nordisk", ticker: "novo b", symbol: "NOVO-B.CO", addedAt: 5 },
        { ticker: "UDEN NAVN" },
        { name: "  " },
        "tekst",
        {
          name: "Med historik",
          symbol: "<script>",
          news: {
            "7": { fetchedAt: 1, items: [{ title: "Ok", url: "javascript:alert(1)" }, { title: 5 }] },
            "99": { fetchedAt: 1, items: [] },
          },
          analysis: { "7": { stance: "positiv", headline: "H" }, "14": "x" },
        },
      ],
    });
    expect(r.stocks).toHaveLength(2);
    expect(r.skippedInvalid).toBe(3);
    expect(r.stocks[0].ticker).toBe("NOVO B");
    const h = r.stocks[1];
    expect(h.symbol).toBeUndefined();
    expect(h.news?.["7"]?.items).toEqual([{ title: "Ok", source: "", url: "", date: 0, kind: "nyhed" }]);
    expect(h.news?.["99"]).toBeUndefined();
    expect(h.analysis?.["7"]?.stance).toBe("positiv");
    expect(h.analysis?.["14"]).toBeUndefined();
  });

  it("genkender dubletter på symbol, ellers navn", () => {
    expect(isDuplicate({ name: "A", symbol: "X.CO" }, { name: "B", symbol: "x.co" })).toBe(true);
    expect(isDuplicate({ name: "Novo", symbol: "X" }, { name: "novo", symbol: "Y" })).toBe(false);
    expect(isDuplicate({ name: "Novo", symbol: null }, { name: "NOVO", symbol: "Y" })).toBe(true);
  });

  it("deler store importer op i bidder", () => {
    const stocks = Array.from({ length: 10 }, (_, i) => ({ name: "x".repeat(50) + i }));
    const chunks = chunkStocks(stocks, 300);
    expect(chunks.flat()).toHaveLength(10);
    expect(chunks.length).toBeGreaterThan(1);
  });
});

describe("id og tal", () => {
  it("laver læsbare id'er", () => {
    expect(investmentSlug("NOVO B")).toBe("NOVO-B");
    expect(investmentSlug("Ørsted")).toBe("OErsted");
    expect(investmentSlug("0P00000KRH.CO")).toBe("0P00000KRH-CO");
    expect(investmentSlug("!!!")).toBe("papir");
    expect(uniqueSlug("NOVO B", new Set(["NOVO-B"]))).toMatch(/^NOVO-B-[0-9a-f]{1,4}$/);
  });

  it("formaterer procent på dansk med rigtigt minus", () => {
    expect(formatPct(1.2083)).toBe("+1,21 %");
    expect(formatPct(-13.7279)).toBe("−13,73 %");
    expect(formatPct(0.001)).toBe("0,00 %");
  });
});
