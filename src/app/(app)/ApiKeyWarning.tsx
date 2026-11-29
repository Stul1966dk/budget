import { getApiKeyStatus } from "@/lib/advisor/apiKeyStatus";

const link = "font-medium underline hover:text-red-950";
const code = "rounded bg-red-100 px-1 font-mono text-[0.8em]";

/**
 * Advarsel øverst på alle sider, når AI funktionerne ikke kan virke, med en
 * kort vejledning - nøglen skiftes så sjældent, at man ikke husker hvordan.
 */
export async function ApiKeyWarning() {
  const status = await getApiKeyStatus();
  if (status !== "rejected" && status !== "missing") return null;

  return (
    <div role="alert" className="mx-4 mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:mx-6 lg:mx-8">
      <p>
        <b className="font-semibold">
          {status === "missing" ? "Der mangler en Claude API nøgle." : "Claude API nøglen bliver afvist."}
        </b>{" "}
        {status === "rejected" && "Den er udløbet, slettet eller forkert. "}
        AI rådgiveren og AI analyserne virker ikke, før det er rettet. Resten af appen virker som normalt.
      </p>
      {/* Åben fra start, så vejledningen ses med det samme, men kan foldes væk. */}
      <details open className="mt-2">
        <summary className="cursor-pointer select-none font-semibold">Sådan skifter I nøglen</summary>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5">
          <li>
            Gå til{" "}
            <a className={link} href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener noreferrer">
              console.anthropic.com → API Keys
            </a>
            , klik <b>Create Key</b>, og kopiér nøglen med det samme. Den vises kun én gang og starter med{" "}
            <code className={code}>sk-ant-</code>.
          </li>
          <li>
            Gå til{" "}
            <a className={link} href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer">
              vercel.com
            </a>
            , vælg Budget projektet → <b>Settings → Environment Variables</b>. Find{" "}
            <code className={code}>ANTHROPIC_API_KEY</code>, vælg <b>Edit</b>, indsæt nøglen uden anførselstegn og
            mellemrum, sørg for at <b>Production</b> er valgt, og gem.
          </li>
          <li>
            Gå til <b>Deployments</b>, klik på de tre prikker ud for den nyeste, og vælg <b>Redeploy</b>. Uden et nyt
            deploy bruges den gamle nøgle stadig.
          </li>
          <li>
            Genindlæs denne side, når deployet er færdigt. Advarslen forsvinder, når nøglen virker.
          </li>
        </ol>
        <p className="mt-2 text-xs text-red-700">
          Kører appen på jeres egen pc, så ret i stedet linjen <code className={code}>ANTHROPIC_API_KEY=</code> i filen{" "}
          <code className={code}>.env.local</code>, og genstart appen.
        </p>
      </details>
    </div>
  );
}
