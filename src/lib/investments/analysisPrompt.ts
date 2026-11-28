import { copenhagenDay } from "./copenhagenDate";
import type { NewsItem, Period } from "./types";

/** Prompten fra build_prompt() i Aktieradars server.py, ordret. */
export function buildAnalysisPrompt(
  stock: { name: string; ticker: string },
  period: Period,
  items: NewsItem[],
  now: number = Date.now(),
): string {
  const today = copenhagenDay(now);
  const lines = items.map((it, i) => {
    const d = it.date ? copenhagenDay(it.date) : "ukendt dato";
    const kind = it.kind === "analyse" ? "ANALYSE" : "NYHED";
    return `[${i}] ${d} | ${it.source || "ukendt kilde"} | ${kind} | ${it.title}`;
  });
  const ticker = stock.ticker ? ` (${stock.ticker})` : "";
  return `Du er en erfaren, nøgtern aktieanalytiker. I dag er ${today}.
Herunder står ${items.length} nyhedsoverskrifter og analytikeromtaler om ${stock.name}${ticker} fra de seneste ${period} dage.

Opgave: Saml nyhederne til én kortfattet analyse og giv et begrundet bud på aktiens udvikling de kommende uger og måneder.
Regler:
- Byg kun på overskrifterne. Opfind ikke tal, kursmål eller begivenheder, der ikke står i dem. Hvis noget er usikkert, så sig det.
- Overskrifter kan handle om andre selskaber med lignende navn. Ignorer dem, der tydeligvis ikke handler om ${stock.name}.
- Skriv på dansk, kort og konkret. Sammensatte ord, der normalt får bindestreg, skrives som to ord uden bindestreg (fx "Q3 regnskab", "AI analyse").
- Det er en generel vurdering, ikke personlig rådgivning.

Svar KUN med ét JSON objekt i præcis denne form, uden anden tekst:
{"stance":"positiv"|"neutral"|"negativ","confidence":"lav"|"middel"|"høj","headline":"én sætning der fanger billedet","summary":"3-5 sætninger","drivers":["positive drivere, 2-4 punkter"],"risks":["risici, 2-4 punkter"],"outlook":"2-3 sætninger: bud på fremtiden for aktien og hvad der skal til","watch":["kommende begivenheder at holde øje med, 0-4 korte punkter"],"tones":[{"i":0,"t":"+"}]}
"tones" angiver for hver overskrift (indeks i) om den er positiv (+), negativ (-) eller neutral (0) for aktien.

Overskrifter:
` + lines.join("\n");
}

/** Prompten fra run_profile() i Aktieradars server.py, ordret. */
export function buildProfilePrompt(stock: { name: string; ticker: string }): string {
  const who = stock.name + (stock.ticker ? ` (ticker ${stock.ticker})` : "");
  return `Giv en kort, faktuel beskrivelse af det børsnoterede selskab ${who}.

Skriv på dansk. Sammensatte ord, der normalt har bindestreg, skrives som to ord uden bindestreg (fx "IT support", "AI analyse").
Hvis du ikke er sikker på, hvilket selskab der menes, så vælg det mest kendte børsnoterede selskab med navnet og sig det i "note".
Gæt ikke på tal, du ikke kender. Skriv hellere mindre.

Svar KUN med JSON i denne form:
{
  "summary": "2-3 sætninger: hvad selskabet laver, og hvordan det tjener penge",
  "hq": "by, land",
  "sector": "branche, kort",
  "offerings": ["kerneprodukt eller ydelse", "..."],
  "founded": "årstal eller tom streng",
  "exchange": "primær børs, fx Nasdaq Copenhagen, eller tom streng",
  "note": "tom streng, eller en kort bemærkning hvis navnet er tvetydigt"
}`;
}
