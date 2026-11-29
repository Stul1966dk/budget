// Læser bankens "Performance.xlsx" (afkast pr. værdipapir) uden ekstra
// biblioteker: en xlsx fil er et zip arkiv med XML. Kører i browseren og i
// Node. Alt fra filen behandles som data.

export type Holding = {
  /** Bankens (ofte forkortede) navn på værdipapiret. */
  name: string;
  primo: number;
  transactions: number;
  dividends: number;
  ultimo: number;
  realised: number;
  unrealised: number;
  /** Afkast = realiseret + urealiseret + udbytte og renter. */
  total: number;
};

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_ENTRY_BYTES = 10 * 1024 * 1024;

const WRONG_FILE = "Filen er ikke en Performance fil (Excel) fra banken.";

/** Udpakker de ønskede filer fra zip arkivet. */
async function unzip(buffer: ArrayBuffer, wanted: string[]): Promise<Map<string, string>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i > bytes.length - 65_558; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error(WRONG_FILE);

  const out = new Map<string, string>();
  let p = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(p + 10, true);
    const compressed = view.getUint32(p + 20, true);
    const size = view.getUint32(p + 24, true);
    const nameLength = view.getUint16(p + 28, true);
    const extra = view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + extra;
    if (!wanted.includes(name)) continue;
    if (size > MAX_ENTRY_BYTES) throw new Error(WRONG_FILE);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.slice(start, start + compressed);
    const plain =
      method === 0
        ? data
        : new Uint8Array(
            await new Response(
              new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw")),
            ).arrayBuffer(),
          );
    out.set(name, new TextDecoder().decode(plain));
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] !== "#") return ENTITIES[e] ?? m;
    const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });

const texts = (xml: string) =>
  [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1])).join("");

/** Arkets rækker som { kolonnebogstav: værdi }. */
export async function readSheetRows(buffer: ArrayBuffer): Promise<Record<string, string>[]> {
  if (buffer.byteLength > MAX_FILE_BYTES) throw new Error("Filen er større end 2 MB.");
  const files = await unzip(buffer, ["xl/sharedStrings.xml", "xl/worksheets/sheet1.xml"]);
  const sheet = files.get("xl/worksheets/sheet1.xml");
  if (!sheet) throw new Error(WRONG_FILE);
  const shared = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) =>
    texts(m[1]),
  );

  return [...sheet.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)].map((row) => {
    const cells: Record<string, string> = {};
    for (const c of row[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const column = c[1].match(/\br="([A-Z]+)\d+"/)?.[1];
      if (!column) continue;
      const type = c[1].match(/\bt="(\w+)"/)?.[1];
      const body = c[2] ?? "";
      const value = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? "";
      cells[column] =
        type === "s" ? (shared[Number(value)] ?? "") : type === "inlineStr" ? texts(body) : decode(value);
    }
    return cells;
  });
}

const HEADERS: Record<keyof Holding, string> = {
  name: "værdipapir",
  primo: "primokursværdi",
  transactions: "transaktioner",
  dividends: "udbytte&renter",
  ultimo: "ultimokursværdi",
  realised: "realiseret",
  unrealised: "urealiseret",
  total: "afkast",
};

const headerKey = (s: string) => s.toLowerCase().replace(/<br\s*\/?>/g, "").replace(/\s+/g, "");

/** Finder kolonnerne ud fra overskrifterne og springer "Total" rækken over. */
export function parsePerformanceRows(rows: Record<string, string>[]): Holding[] {
  const [header, ...body] = rows;
  const columns = {} as Record<keyof Holding, string>;
  for (const key of Object.keys(HEADERS) as (keyof Holding)[]) {
    const found = Object.entries(header ?? {}).find(([, v]) => headerKey(v) === HEADERS[key]);
    if (!found) throw new Error(WRONG_FILE);
    columns[key] = found[0];
  }
  return body.flatMap((row) => {
    const name = (row[columns.name] ?? "").trim().slice(0, 80);
    if (!name || name.toLowerCase() === "total") return [];
    const num = (key: keyof Holding) => {
      const v = Number(row[columns[key]] || 0);
      return Number.isFinite(v) ? v : 0;
    };
    return [
      {
        name,
        primo: num("primo"),
        transactions: num("transactions"),
        dividends: num("dividends"),
        ultimo: num("ultimo"),
        realised: num("realised"),
        unrealised: num("unrealised"),
        total: num("total"),
      },
    ];
  });
}

export async function readPerformanceFile(buffer: ArrayBuffer): Promise<Holding[]> {
  return parsePerformanceRows(await readSheetRows(buffer));
}

/** Lægger flere linjer for samme papir sammen, fx samme aktie i to depoter. */
export function sumHoldings(holdings: Holding[]): Holding {
  return holdings.reduce(
    (a, b) => ({
      name: a.name || b.name,
      primo: a.primo + b.primo,
      transactions: a.transactions + b.transactions,
      dividends: a.dividends + b.dividends,
      ultimo: a.ultimo + b.ultimo,
      realised: a.realised + b.realised,
      unrealised: a.unrealised + b.unrealised,
      total: a.total + b.total,
    }),
    { name: "", primo: 0, transactions: 0, dividends: 0, ultimo: 0, realised: 0, unrealised: 0, total: 0 },
  );
}

/** Afkast i procent af værdien ved periodens start plus køb og salg. null, hvis det ikke giver mening. */
export function returnPct(h: Holding): number | null {
  const base = h.primo + h.transactions;
  return base > 0 ? (h.total / base) * 100 : null;
}

// ---------------------------------------------------------------- tilknytning

/** Den gemte beholdning for husstanden. */
export type HoldingsSnapshot = {
  holdings: Holding[];
  files: number;
  /** null = ingen filer indlæst. */
  importedAt: number | null;
  /** Bankens navn -> papirets id ("" = hører ikke til et papir på listen). */
  links: Record<string, string>;
};

/**
 * Papiret en linje hører til: jeres eget valg, ellers gættet. Er det valgte
 * papir fjernet fra listen, gættes der igen.
 */
export function paperFor(
  links: Record<string, string>,
  bankName: string,
  papers: { id: string; name: string }[],
): string {
  const chosen = Object.hasOwn(links, bankName) ? links[bankName] : undefined;
  if (chosen === "" || (chosen !== undefined && papers.some((p) => p.id === chosen))) return chosen;
  return suggestPaper(bankName, papers) ?? "";
}

const ALIASES: Record<string, string> = { di: "danske invest", dis: "danske invest select", die: "danske invest" };

const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .flatMap((w) => (Object.hasOwn(ALIASES, w) ? ALIASES[w] : w).split(" "));

/** "glb" passer på "global": samme forbogstav, og bogstaverne i samme rækkefølge. */
function abbreviates(short: string, long: string): boolean {
  if (short[0] !== long[0]) return false;
  let i = 0;
  for (const ch of long) if (ch === short[i]) i++;
  return i === short.length;
}

/** Hvor stor en del af bankens navn (vægtet på bogstaver) der findes i papirets navn. */
function score(bankName: string, paperName: string): number {
  const paper = words(paperName);
  const bank = words(bankName);
  let matched = 0;
  let from = 0;
  for (const w of bank) {
    const i = paper.findIndex((p, idx) => idx >= from && abbreviates(w, p));
    if (i < 0) continue;
    matched += w.length;
    from = i + 1;
  }
  const length = bank.reduce((n, w) => n + w.length, 0);
  return length ? matched / length : 0;
}

/**
 * Gætter hvilket papir på listen en linje fra banken hører til. Returnerer kun
 * et svar, når ét papir passer klart bedst - ellers vælger man selv.
 */
export function suggestPaper(bankName: string, papers: { id: string; name: string }[]): string | null {
  const ranked = papers
    .map((p) => ({ id: p.id, score: score(bankName, p.name) }))
    .sort((a, b) => b.score - a.score);
  const [best, next] = ranked;
  if (!best || best.score < 0.8) return null;
  if (next && best.score - next.score < 0.1) return null;
  return best.id;
}
