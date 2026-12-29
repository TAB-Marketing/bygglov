import type { Metadata } from "next";
import { ArrowRight, ClipboardCheck, HardHat } from "lucide-react";
import { signIn } from "@/app/actions";
import { DEMO_ROLES } from "@/components/layout/shell";
import { LoginStatus } from "@/components/layout/login-status";
import { Logo } from "@/components/layout/logo";
import { config } from "@/lib/config";

export const metadata: Metadata = { title: "Logga in" };
export const dynamic = "force-dynamic";

export default function LoginPage() {
  const choices = [
    { email: "anna@exempelhus.example", title: "Starta som byggföretag", text: "Skapa ärenden och lägg till ritningar som Anna Lindberg", icon: HardHat },
    { email: "lina@byggflode.example", title: "Öppna granskningskön", text: "Kontrollera underlag och simulera inskick som Lina Berg", icon: ClipboardCheck },
  ];
  return (
    <main className="grid min-h-dvh p-3 lg:grid-cols-2">
      <div className="flex flex-col justify-between gap-12 rounded-2xl bg-pine-950 p-7 text-white sm:p-12">
        <Logo name={config.appName} />
        <div className="max-w-xl">
          <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight sm:text-5xl">Full kontroll över varje bygglovsärende.</h1>
          <p className="mt-5 max-w-md text-lg text-white/85">Mindre administration och färre kompletteringar, från första ritningen till kommunens beslut.</p>
        </div>
        <p className="text-sm text-white/75">Företag, personer, handlingar och kommunala krav i demon är påhittade.</p>
      </div>
      <div className="grid place-items-center px-4 py-12">
        <div className="w-full max-w-md">
          {config.demoMode ? (
            <>
              <h2 className="text-2xl font-semibold">Prova ett bygglovsärende</h2>
              <p className="mt-1 mb-6 text-muted">Börja som byggföretag. Du kan sedan följa samma ärende som granskare.</p>
              {config.isTemporary && <p className="mb-6 rounded-xl bg-warning-soft px-4 py-3 text-sm text-warning"><strong className="font-semibold">Tillfällig demo.</strong> Ändringar kan försvinna när du byter sida. Använd bara påhittade uppgifter.</p>}
              <form action={signIn} className="space-y-3">
                {choices.map(({ email, title, text, icon: Icon }) => (
                  <button key={email} name="email" value={email} className="card group flex w-full items-center gap-4 border border-line p-5 text-left transition-colors hover:border-pine-700">
                    <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-lime text-pine-950"><Icon size={24} strokeWidth={1.8} aria-hidden /></span>
                    <span className="flex-1"><span className="block text-lg font-semibold">{title}</span><span className="block text-sm text-muted">{text}</span></span>
                    <ArrowRight size={20} className="transition-transform group-hover:translate-x-1" aria-hidden />
                  </button>
                ))}
                <LoginStatus />
              </form>
              <details className="mt-6">
                <summary className="font-medium">Fler demokonton</summary>
                <form action={signIn} className="mt-2">
                  {DEMO_ROLES.filter(([e]) => !choices.some((c) => c.email === e)).map(([email, label]) => <button key={email} name="email" value={email} className="block min-h-11 w-full rounded-lg px-3 text-left hover:bg-white">{label}</button>)}
                  <LoginStatus />
                </form>
              </details>
            </>
          ) : (
            <><h2 className="text-2xl font-semibold">Inloggning är inte konfigurerad</h2><p className="mt-2 text-muted">Skarpt läge är inte byggt ännu. Sätt DEMO_MODE=true för att köra demon.</p></>
          )}
        </div>
      </div>
    </main>
  );
}
