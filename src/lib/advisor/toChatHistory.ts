import type { ChatMessage } from "./chatWithAdvisor";

/** Så mange tidligere beskeder får rådgiveren med - også skjulte. */
export const MAX_HISTORY_MESSAGES = 40;

/**
 * Spørgsmål og svar gemmes i samme kald og har derfor samme tidspunkt. Ved
 * ens tidspunkt skal spørgsmålet stå før svaret.
 */
export function sortChatOldestFirst<T extends { role: string; created_at: string }>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || b.role.localeCompare(a.role),
  );
}

/**
 * Historikken til AI'en: de seneste beskeder i rækkefølge. Starter altid med et
 * spørgsmål, så et svar aldrig står uden det, det svarer på.
 */
export function toChatHistory(
  rows: { role: string; content: string; created_at: string }[],
): ChatMessage[] {
  const recent = sortChatOldestFirst(rows).slice(-MAX_HISTORY_MESSAGES);
  const firstQuestion = recent.findIndex((m) => m.role === "user");
  if (firstQuestion === -1) return [];
  return recent
    .slice(firstQuestion)
    .map((m) => ({ role: m.role as ChatMessage["role"], content: m.content }));
}
