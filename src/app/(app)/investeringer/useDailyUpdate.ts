"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { UpdateStatus } from "@/lib/investments/types";
import { refreshInvestmentQuotes, runDailyUpdateStep, startDailyUpdate } from "./actions";

const QUOTE_MAX_AGE_MS = 10 * 60_000;
const IDLE_WAIT_MS = 3000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Den daglige opdatering set fra browseren. Når fanen åbnes, startes dagens
 * kørsel (højst én gang pr. dag), og browseren beder serveren om ét skridt ad
 * gangen. Visningen opdateres efter hvert skridt. Kører en anden fane
 * skridtene, ventes der 3 sekunder mellem hvert kig på status. Kørslen holder
 * pause, når man forlader fanen, og fortsætter, næste gang den åbnes.
 */
export function useDailyUpdate(initial: UpdateStatus, oldestQuoteAt: number | null) {
  const router = useRouter();
  const [status, setStatus] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const looping = useRef(false);
  const alive = useRef(true);

  const loop = useCallback(async () => {
    if (looping.current) return;
    looping.current = true;
    try {
      let lastDone = -1;
      while (alive.current) {
        const r = await runDailyUpdateStep();
        if (!alive.current) break;
        if (r.status === "error") {
          setError(r.message);
          break;
        }
        setStatus(r.update);
        router.refresh();
        if (!r.update.running) break;
        if (r.update.done === lastDone) await sleep(IDLE_WAIT_MS);
        lastDone = r.update.done;
      }
    } finally {
      looping.current = false;
    }
  }, [router]);

  const start = useCallback(
    async (force: boolean) => {
      setError(null);
      const r = await startDailyUpdate(force);
      if (!alive.current) return false;
      if (r.status === "error") {
        setError(r.message);
        return false;
      }
      setStatus(r.update);
      if (r.update.running) void loop();
      return r.update.running;
    },
    [loop],
  );

  const booted = useRef(false);
  const quoteAge = useRef(oldestQuoteAt);
  useEffect(() => {
    alive.current = true;
    if (!booted.current) {
      booted.current = true;
      void (async () => {
        const running = await start(false);
        // Ellers: kurserne opdateres, når fanen åbnes, dog højst hvert 10. minut.
        if (!running && quoteAge.current !== null && Date.now() - quoteAge.current > QUOTE_MAX_AGE_MS) {
          const q = await refreshInvestmentQuotes();
          if (q.status === "success" && alive.current) router.refresh();
        }
      })();
    } else if (status.running) {
      void loop();
    }
    return () => {
      alive.current = false;
    };
    // Kun ved åbning af fanen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { status, error, startNow: () => start(true), setStatus };
}
