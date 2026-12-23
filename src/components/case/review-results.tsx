import { Check, CircleHelp, Minus, TriangleAlert, X } from "lucide-react";
import Link from "@/components/ui/link";
import clsx from "clsx";
import type { ReactNode } from "react";
import { CHECK, DOCUMENT_LABEL } from "@/domain/labels";
import { isBlocking } from "@/domain/readiness";
import type { CheckResult, DocumentType } from "@/domain/types";
import { formatDateTime } from "@/lib/dates";
import type { PreflightRow } from "@/services/case-state";
import type { ResultRow } from "@/services/preflight";
import { Badge } from "../ui/primitives";

const ICON = { passed: Check, warning: TriangleAlert, failed: X, not_applicable: Minus, unable_to_verify: CircleHelp };
const METHOD = { rule: "Regelkontroll av ärendets uppgifter", text: "Avläst ur filens text", ai: "Simulerat AI-resultat, styrt av filnamnet" };
const STEPS = ["Läser handlingar", "Kontrollerar dokumentkrav", "Analyserar ritningar", "Sammanställer resultat"];
const effective = (r: ResultRow): CheckResult => r.override_result ?? r.result;

export function RunProgress({ step }: { step: string | null }) {
  const at = Math.max(0, STEPS.indexOf(step ?? ""));
  return (
    <div role="status" className="rounded-2xl bg-pine-100 p-5">
      <p className="font-semibold">Granskning pågår</p>
      <ol className="mt-3 space-y-2">{STEPS.map((s, i) => <li key={s} className={clsx("flex items-center gap-2.5", i > at && "text-muted")}><span className={clsx("grid size-5 place-items-center rounded-full", i < at ? "bg-pine-900 text-white" : i === at ? "animate-pulse bg-lime-deep" : "bg-white")} aria-hidden>{i < at && <Check size={12} />}</span>{s}</li>)}</ol>
    </div>
  );
}

export function ReviewResults({ run, results, viewHref, renderActions }: {
  run: PreflightRow & { isCurrent: boolean }; results: ResultRow[]; viewHref: (documentId: string, page: number) => string; renderActions?: (r: ResultRow) => ReactNode;
}) {
  const priority = (r: ResultRow) => isBlocking(r) ? 2 : ["warning", "failed", "unable_to_verify"].includes(effective(r)) ? 1 : 0;
  const blocking = results.filter(isBlocking).length;
  const passed = results.filter((r) => effective(r) === "passed").length;
  const review = results.length - blocking - passed - results.filter((r) => effective(r) === "not_applicable").length;
  const groups = [...Map.groupBy(results, (r) => (r.document_type ? DOCUMENT_LABEL[r.document_type as DocumentType] : "Ärendet"))];
  // Det som behöver göras kommer först.
  groups.sort((a, b) => Math.max(...b[1].map(priority)) - Math.max(...a[1].map(priority)));
  return (
    <div className="space-y-5">
      {!run.isCurrent && <p className="rounded-xl bg-warning-soft px-4 py-3 font-medium text-warning">Underlaget har ändrats sedan granskningen. Resultatet nedan gäller det tidigare underlaget.</p>}
      <div className={clsx("rounded-2xl p-5", !run.isCurrent ? "bg-canvas" : blocking ? "bg-danger-soft" : review ? "bg-warning-soft" : "bg-success-soft")}>
        <p className="text-lg font-semibold">{!run.isCurrent ? "Tidigare granskningsresultat" : blocking ? (blocking === 1 ? "En sak måste åtgärdas" : `${blocking} saker måste åtgärdas`) : review ? "Kontroller att se över" : "Inga avvikelser i ritningskontrollen"}</p>
        <p className="mt-1">{results.length} kontroller: {passed} godkända, {review} att se över, {blocking} blockerande.</p>
        <p className="mt-2 text-sm">{run.completed_at && formatDateTime(run.completed_at)}. Ritningsanalysen är simulerad i demon. Granskningen är ett beslutsstöd och säger inget om hur kommunen kommer att besluta.</p>
      </div>
      {groups.map(([name, rows]) => (
        <section key={name}>
          <h3 className="mb-1.5 font-semibold">{name}</h3>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {[...rows].sort((a, b) => priority(b) - priority(a)).map((r) => {
              const result = effective(r);
              const Icon = ICON[result];
              const tone = isBlocking(r) ? "danger" : CHECK[result].tone;
              return (
                <li key={r.id}>
                  <details open={priority(r) > 0} className="group">
                    <summary className="flex min-h-11 list-none items-center gap-3 px-3.5 py-2 hover:bg-canvas [&::-webkit-details-marker]:hidden">
                      <span className={clsx("grid size-6 shrink-0 place-items-center rounded-full", { success: "bg-success-soft text-success", danger: "bg-danger text-white", warning: "bg-warning-soft text-warning", neutral: "bg-raised text-muted", info: "bg-info-soft text-info" }[tone])} aria-hidden><Icon size={14} /></span>
                      <span className="min-w-0 flex-1">{r.title}</span>
                      {result !== "passed" && <Badge tone={tone}>{isBlocking(r) ? "Måste åtgärdas" : CHECK[result].label}</Badge>}
                    </summary>
                    <div className="space-y-2 px-3.5 pb-4 pl-[3.1rem]">
                      <p>{r.explanation}</p>
                      {r.recommendation && result !== "passed" && <p><span className="font-medium">Gör så här: </span>{r.recommendation}</p>}
                      {r.override_result && <p className="rounded-lg bg-canvas px-3 py-2 text-sm"><span className="font-medium">Bedömningen är ändrad av {r.reviewer_name}.</span> {r.override_reason} Ursprungligt resultat: {CHECK[r.result].label.toLowerCase()}.</p>}
                      <p className="text-sm text-muted">{METHOD[r.method]}{r.source_reference && `. Källa: ${r.source_reference}`}</p>
                      {r.document_id && <Link href={viewHref(r.document_id, r.page ?? 1)} scroll={false} className="inline-block text-sm font-medium underline underline-offset-4">Visa i ritningen</Link>}
                      {renderActions?.(r)}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
