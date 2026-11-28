const isoDay = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Copenhagen",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Dato i dansk tid som "YYYY-MM-DD" - serveren på Vercel kører i UTC. */
export function copenhagenDay(ms: number = Date.now()): string {
  return isoDay.format(new Date(ms));
}
