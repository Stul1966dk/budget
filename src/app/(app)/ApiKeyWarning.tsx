import { getApiKeyStatus } from "@/lib/advisor/apiKeyStatus";

/** Advarsel øverst på alle sider, når AI funktionerne ikke kan virke. */
export async function ApiKeyWarning() {
  const status = await getApiKeyStatus();
  if (status !== "rejected" && status !== "missing") return null;

  return (
    <div role="alert" className="mx-4 mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:mx-6 lg:mx-8">
      <b className="font-semibold">
        {status === "missing" ? "Der mangler en Claude API nøgle." : "Claude API nøglen bliver afvist."}
      </b>{" "}
      {status === "rejected" && "Den er udløbet, slettet eller forkert. "}
      AI rådgiveren og AI analyserne virker ikke, før det er rettet: Opret en ny nøgle på console.anthropic.com, sæt den
      ind som ANTHROPIC_API_KEY på Vercel (Settings → Environment Variables), og deploy igen. Lokalt står den i
      .env.local.
    </div>
  );
}
