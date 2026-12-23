"use client";

import { button } from "@/components/ui/primitives";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div><h1 className="text-2xl font-semibold">Sidan kunde inte visas</h1><p className="mt-2 mb-6 text-muted">Försök igen. Hjälper det inte, kontakta oss{error.digest ? ` och ange ${error.digest}` : ""}.</p><button type="button" onClick={retry} className={button("primary")}>Försök igen</button></div>
    </main>
  );
}
