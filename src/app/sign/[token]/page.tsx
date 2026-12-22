import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { Logo } from "@/components/layout/logo";
import { SignForm } from "@/components/sign-form";
import { Facts } from "@/components/ui/primitives";
import { config } from "@/lib/config";
import { formatDateTime } from "@/lib/dates";
import { getUser } from "@/lib/session";
import { getSigningRequest } from "@/services/authorizations";

export const metadata: Metadata = { title: "Signera fullmakt" };

export default async function SignPage({ params }: PageProps<"/sign/[token]">) {
  const { token } = await params;
  const view = await getSigningRequest(await getDb(), token);
  const user = await getUser();
  const status = view?.authorization.status;
  // Tillbakalänken är till för den som kör demon och har rätt till ärendet. Slutkunden ser den aldrig.
  const back = view && user && (user.isInternal || user.organizationId === view.case.organization_id) ? `/cases/${view.case.id}?flik=fullmakt` : null;
  const message = !view || status === "revoked" ? ["Länken är inte giltig", "Den kan ha ersatts av en nyare. Be byggföretaget skicka en ny."]
    : status === "expired" ? ["Länken har gått ut", `Be ${view.organizationName} skicka en ny.`]
    : status === "declined" ? ["Du har avböjt fullmakten", `${view.organizationName} har fått besked.`]
    : status === "signed" ? ["Tack, fullmakten är signerad", `Signerad ${formatDateTime(view.authorization.signed_at!)} i en simulering. Länken kan inte användas igen.`] : null;
  return (
    <main className="mx-auto min-h-dvh max-w-2xl px-4 py-8 sm:py-14">
      <div className="mb-8"><Logo name={config.appName} dark /></div>
      <div className="card p-6 sm:p-9">
        {message || !view ? <div><h1 className="text-2xl font-semibold">{message?.[0]}</h1><p className="mt-2">{message?.[1]}</p></div> : (
          <>
            <h1 className="text-2xl font-semibold">Fullmakt för {view.case.property_designation}</h1>
            <p className="mt-2 mb-6">Hej {view.customerName}. {view.organizationName} behöver din fullmakt för att sköta din bygglovsansökan.</p>
            <Facts items={[["Fastighet", view.case.property_designation], ["Får företräda dig", view.organizationName], ["Fullmakten omfattar", view.authorization.scope]]} />
            <div className="my-6 rounded-xl bg-canvas p-5 whitespace-pre-line">{view.authorization.authorization_text}</div>
            <p className="mb-5 rounded-xl bg-warning-soft px-4 py-3 text-warning"><strong className="font-semibold">Detta är en simulering.</strong> Ingen riktig BankID-signering görs och fullmakten är inte juridiskt giltig.</p>
            <SignForm token={token} />
          </>
        )}
        {back && <p className="mt-6 border-t border-line pt-4"><a href={back} className="font-medium underline underline-offset-4">Tillbaka till ärendet (visas bara i demon)</a></p>}
      </div>
    </main>
  );
}
