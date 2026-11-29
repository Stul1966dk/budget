import { describe, expect, it } from "vitest";
import { MAX_HISTORY_MESSAGES, toChatHistory } from "./toChatHistory";

const pair = (n: number) => {
  const created_at = new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
  return [
    { role: "assistant", content: `svar ${n}`, created_at },
    { role: "user", content: `spørgsmål ${n}`, created_at },
  ];
};

describe("toChatHistory", () => {
  it("sætter spørgsmålet før svaret, også når tidspunktet er ens", () => {
    expect(toChatHistory([...pair(2), ...pair(1)]).map((m) => m.content)).toEqual([
      "spørgsmål 1",
      "svar 1",
      "spørgsmål 2",
      "svar 2",
    ]);
  });

  it("tager kun de seneste beskeder og starter med et spørgsmål", () => {
    const rows = Array.from({ length: 30 }, (_, i) => pair(i)).flat();
    const out = toChatHistory(rows);
    expect(out).toHaveLength(MAX_HISTORY_MESSAGES);
    expect(out[0]).toEqual({ role: "user", content: "spørgsmål 10" });
    expect(out.at(-1)?.content).toBe("svar 29");
    expect(toChatHistory([pair(1)[0]])).toEqual([]);
  });
});
