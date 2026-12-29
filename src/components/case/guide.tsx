import { ArrowRight } from "lucide-react";
import Link from "@/components/ui/link";
import { button } from "@/components/ui/primitives";
import { getNextRecommendedAction } from "@/domain/readiness";
import type { CaseState } from "@/services/case-state";
import type { TaskItem } from "@/services/queries";
import { DemoSwitch } from "./demo-switch";
import { PreflightButton } from "./actions";

export function Guide({ state, tasks, tab, editable, demo, customer }: {
  state: CaseState; tasks: TaskItem[]; tab: string; editable: boolean; demo: boolean; customer: string;
}) {
  const { case: c, readiness, authorization, preflight } = state;
  const next = getNextRecommendedAction(c.status, readiness);
  const issue = readiness.issues[0]?.code;
  const missing = readiness.requiredDocuments.filter((item) => !item.present).length;
  const canTrySigning = demo && editable;
  const href = (dest: string, doc?: string) => `/cases/${c.id}?flik=${dest}${doc ? `&dok=${doc}` : ""}`;
  const link = (dest: string, label: string, doc?: string) => (dest !== tab || !!doc) &&
    <Link href={href(dest, doc)} className={button("dark")}>{label}<ArrowRight size={16} aria-hidden /></Link>;
  let owner = { customer: "Byggföretaget", internal: "Byggflöde", municipality: "Kommunen", signer: "Slutkunden", none: "Avslutat" }[next.waitingOn];
  let title = next.title;
  let detail = next.description;
  let action: React.ReactNode = null;
  if (tab === "fullmakt" && authorization?.status === "pending" && !tasks.length && !c.submitted_at) {
    owner = "Slutkunden";
    title = "Fullmakten är skickad";
    detail = canTrySigning
      ? "Öppna signeringen nedan för att prova som slutkund. Gå sedan tillbaka till ärendet."
      : `Väntar på att ${customer} ska skriva under fullmakten.`;
  } else if (c.status === "approved" || c.status === "rejected") {
    owner = "Beslut";
    const decision = state.documents.filter((d) => d.document_type === "municipal_decision" && d.source === "municipality").at(-1);
    if (c.status === "rejected" && decision) {
      action = link("handlingar", "Läs beslutet", decision.id);
    } else {
      if (c.status === "rejected") detail = "Beslutshandlingen saknas. Läs kommunens svar under Kommunikation.";
      action = link("kommunikation", "Läs kommunens svar");
    }
  } else if (c.status === "ready_for_submission") {
    title = c.submitted_at ? "Kompletteringen är klar för slutkontroll" : "Underlaget är klart för slutkontroll";
    detail = "Granskaren kontrollerar bilagorna och godkänner inskicket. Du kan följa ärendet här.";
    if (demo && editable) action = <DemoSwitch caseId={c.id} label="Demo · Fortsätt som granskare" />;
  } else if (next.waitingOn === "municipality") {
    action = link("kommunikation", "Visa korrespondens");
  } else if (next.waitingOn === "customer" || next.waitingOn === "signer") {
    if (issue === "open_task") {
      title = tasks.length > 1 ? `Komplettera ${tasks.length} punkter` : "Komplettera underlaget";
      detail = tab === "handlingar" ? "Använd knappen vid varje begäran så kopplas filen till rätt uppgift." : tasks[0]?.title ?? next.description;
      action = link("handlingar", "Visa kompletteringar");
    } else if (issue === "missing_document") {
      title = missing === 1 ? "En handling saknas" : `${missing} handlingar saknas`;
      detail = tab === "handlingar" ? "Välj flera filer på en gång eller lägg till exempelhandlingar för att prova flödet." : next.description;
      action = link("handlingar", "Lägg till handlingar");
    } else if (issue === "authorization") {
      const sent = authorization?.status === "pending";
      title = sent ? `Väntar på ${customer}` : "Be om fullmakt";
      if (sent) {
        detail = canTrySigning ? "Slutkunden behöver skriva under. I demon kan du prova signeringen själv." : next.description;
        action = link("fullmakt", canTrySigning ? "Visa signering" : "Visa fullmakt");
      } else {
        detail = `${customer} behöver ge företaget rätt att sköta ärendet. Kontrollera mottagaren innan du skickar.`;
        action = link("fullmakt", "Gå till fullmakten");
      }
    } else if (issue === "preflight") {
      title = preflight ? "Kontrollera handlingarna igen" : "Kontrollera ritningarna";
      detail = "Granskningen letar efter fel och saknade uppgifter. Du får se resultatet innan ärendet går vidare.";
      action = tab === "granskning" ? null : editable ? <PreflightButton caseId={c.id} again={Boolean(preflight)} /> : link("granskning", "Visa granskning");
    } else if (issue === "deviation") {
      title = "Granskningen hittade fel";
      detail = "Läs vad som behöver ändras. Ersätt sedan ritningen under Handlingar och granska igen.";
      action = tab === "granskning" ? link("handlingar", "Rätta handlingar") : link("granskning", "Visa avvikelser");
    }
  }
  return <section aria-label="Nästa steg" className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-pine-100 p-4 sm:px-6 sm:py-5">
    <div className="min-w-0 flex-1 basis-64">
      <p className="text-sm font-semibold text-pine-700">{owner === "Avslutat" || owner === "Beslut" ? owner : `Nästa steg · ${owner}`}</p>
      <h2 className="mt-1 text-xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 max-w-prose text-sm">{detail}</p>
    </div>
    {action}
  </section>;
}
