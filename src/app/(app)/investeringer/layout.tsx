import { createClient } from "@/lib/supabase/server";
import { loadInvestmentSummaries } from "@/lib/investments/investmentRepo";
import { getUpdateStatus } from "@/lib/investments/dailyUpdate";
import { InvestmentsShell } from "./InvestmentsShell";

// AI analyser kan tage op mod et par minutter, og server actions på disse
// sider kører i samme funktion som siden.
export const maxDuration = 300;

export default async function InvestmentsLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const [summaries, update] = await Promise.all([loadInvestmentSummaries(), getUpdateStatus(supabase)]);

  return (
    <div className="w-full px-4 py-6 sm:px-6 lg:px-8">
      <h1 className="text-xl font-semibold text-white">Investeringer</h1>
      <p className="mt-1 text-sm text-white/80">
        Kurser, nyheder og AI analyser for de aktier, ETF&apos;er og investeringsforeninger, I holder øje med.
      </p>
      <InvestmentsShell summaries={summaries} update={update}>
        {children}
      </InvestmentsShell>
      <p className="mt-6 text-center text-xs text-white/70">
        Nyhederne er offentlige overskrifter fra Google News, og kurserne kommer fra Yahoo Finance og kan være
        forsinkede. AI analysen er et kortfattet bud ud fra overskrifterne og er ikke personlig rådgivning eller
        investeringsrådgivning.
      </p>
    </div>
  );
}
