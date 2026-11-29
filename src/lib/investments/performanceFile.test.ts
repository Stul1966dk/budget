import { describe, expect, it } from "vitest";
import { paperFor, parsePerformanceRows, returnPct, suggestPaper, sumHoldings } from "./performanceFile";

const header = {
  A: "Værdipapir",
  B: "Primo<br>kursværdi",
  C: "Transaktioner",
  D: "Udbytte<br>& renter",
  E: "Ultimo<br>kursværdi",
  F: "Realiseret",
  G: "Urealiseret",
  H: "Afkast",
};

describe("Performance fil", () => {
  it("læser linjerne og springer Total over", () => {
    const rows = parsePerformanceRows([
      header,
      { A: "Novo Nordisk B", B: "1000", C: "0", D: "50", E: "900", F: "0", G: "-100", H: "-50" },
      { A: "Total", B: "1000", H: "-50" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Novo Nordisk B", ultimo: 900, total: -50 });
    expect(returnPct(rows[0])).toBe(-5);
    expect(sumHoldings([rows[0], rows[0]]).total).toBe(-100);
    expect(returnPct({ ...rows[0], primo: 0, transactions: -10 })).toBeNull();
  });

  it("afviser andre regneark", () => {
    expect(() => parsePerformanceRows([{ A: "Noget andet" }])).toThrow(/Performance fil/);
  });

  it("bruger jeres valg før gættet", () => {
    const papers = [{ id: "novo", name: "Novo Nordisk" }];
    expect(paperFor({}, "Novo Nordisk B", papers)).toBe("novo");
    expect(paperFor({ "Novo Nordisk B": "" }, "Novo Nordisk B", papers)).toBe("");
    expect(paperFor({ "Novo Nordisk B": "slettet" }, "Novo Nordisk B", papers)).toBe("novo");
    expect(paperFor({}, "constructor", papers)).toBe("");
  });

  it("gætter kun papiret, når ét passer klart bedst", () => {
    const papers = [
      { id: "tek", name: "Danske Invest Teknologi Indeks" },
      { id: "glo", name: "Danske Invest Global Indeks" },
      { id: "novo", name: "Novo Nordisk" },
      { id: "atro", name: "Astronics Corporation" },
      { id: "eq", name: "Danske Invest Select Gl. Equity Sol. KL" },
    ];
    expect(suggestPaper("DI Tekno Indeks", papers)).toBe("tek");
    expect(suggestPaper("DI Global Indeks", papers)).toBe("glo");
    expect(suggestPaper("Novo Nordisk B", papers)).toBe("novo");
    expect(suggestPaper("Astronics Corp.", papers)).toBe("atro");
    expect(suggestPaper("DIS Glb Eqt Sol", papers)).toBe("eq");
    expect(suggestPaper("DIE DK Obl.Allok", papers)).toBeNull();
  });
});
