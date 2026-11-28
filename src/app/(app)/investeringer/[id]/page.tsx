import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadInvestmentDetail } from "@/lib/investments/investmentRepo";
import { StockDetail } from "./StockDetail";

export const maxDuration = 300;

export default async function InvestmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) notFound();
  const supabase = await createClient();
  const detail = await loadInvestmentDetail(supabase, id);
  if (!detail) notFound();

  return <StockDetail key={detail.id} stock={detail} aiAvailable={!!process.env.ANTHROPIC_API_KEY?.trim()} />;
}
