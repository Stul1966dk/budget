import { Suspense } from "react";
import { ApiKeyWarning } from "./ApiKeyWarning";
import { NavBar } from "./NavBar";

export default function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <NavBar />
      <main className="flex-1 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-8">
        {/* Tjekket må ikke forsinke siden - advarslen dukker op, når svaret er der. */}
        <Suspense fallback={null}>
          <ApiKeyWarning />
        </Suspense>
        {children}
      </main>
    </div>
  );
}
