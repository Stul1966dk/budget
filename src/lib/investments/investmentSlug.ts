const LETTERS: Record<string, string> = { æ: "ae", ø: "oe", å: "aa", Æ: "AE", Ø: "OE", Å: "AA" };

/**
 * Læsbart id til adressen /investeringer/<id>, fx "NOVO B" -> "NOVO-B".
 * Kun A-Z, 0-9, _ og -, så det kan bruges direkte i en URL.
 */
export function investmentSlug(s: string): string {
  const ascii = s
    .replace(/[æøåÆØÅ]/g, (c) => LETTERS[c])
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "");
  return (
    ascii
      .replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "papir"
  );
}

/** Et id, der ikke er i brug: slug, eller slug med fire tilfældige tegn bagpå. */
export function uniqueSlug(base: string, taken: Set<string>): string {
  const slug = investmentSlug(base);
  if (!taken.has(slug)) return slug;
  for (;;) {
    const candidate = `${slug}-${Math.random().toString(16).slice(2, 6)}`;
    if (!taken.has(candidate)) return candidate;
  }
}
