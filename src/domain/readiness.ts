import { DOCUMENT_LABEL } from "./labels";
import type { AuthorizationStatus, CaseStatus, CheckResult, CheckSeverity, DocumentType } from "./types";

export type Requirement = { document_type: DocumentType | null; is_required: boolean };

export type ReadinessInput = {
  status: CaseStatus;
  requirements: Requirement[];
  hasRuleSet: boolean;
  currentDocumentTypes: DocumentType[];
  authorization: AuthorizationStatus | null;
  /** Senaste granskningen, null om ingen finns. */
  preflight: { status: string; isCurrent: boolean; blockingIssues: number } | null;
  openCustomerTasks: number;
};

export type IssueCode = "no_rule_set" | "missing_document" | "authorization" | "preflight" | "deviation" | "open_task";
export type Issue = { code: IssueCode; title: string; waiting?: "internal" | "signer"; documentType?: DocumentType };

export type Readiness = {
  issues: Issue[];
  isReady: boolean;
  requiredDocuments: { type: DocumentType; present: boolean }[];
};

/** Ett kontrollresultat är blockerande tills det är åtgärdat eller en människa har ändrat bedömningen. */
export function isBlocking(check: { result: CheckResult; severity: CheckSeverity; override_result: string | null }): boolean {
  if (check.override_result) return check.override_result === "failed";
  return check.severity === "blocking" && (check.result === "failed" || check.result === "unable_to_verify");
}

export function getCaseReadiness(input: ReadinessInput): Readiness {
  const requiredDocuments = input.requirements
    .filter((r): r is { document_type: DocumentType; is_required: boolean } => r.is_required && r.document_type !== null)
    .map((r) => ({ type: r.document_type, present: input.currentDocumentTypes.includes(r.document_type) }));

  const issues: Issue[] = [];
  if (!input.hasRuleSet) {
    issues.push({ code: "no_rule_set", waiting: "internal", title: "Kravlista saknas för kommunen och åtgärden" });
  }
  for (const doc of requiredDocuments) {
    if (!doc.present) issues.push({ code: "missing_document", title: `Ladda upp ${DOCUMENT_LABEL[doc.type].toLowerCase()}`, documentType: doc.type });
  }
  if (input.authorization !== "signed") {
    issues.push({
      code: "authorization", waiting: input.authorization === "pending" ? "signer" : undefined,
      title: input.authorization === "pending" ? "Invänta signerad fullmakt" : "Skicka fullmakt för signering",
    });
  }
  if (!input.preflight || ["failed", "cancelled"].includes(input.preflight.status)) {
    issues.push({ code: "preflight", title: "Starta granskning av handlingarna" });
  } else if (input.preflight.status !== "completed") {
    issues.push({ code: "preflight", waiting: input.preflight.status === "stale" ? undefined : "internal", title: input.preflight.status === "stale" ? "Granska de ändrade handlingarna på nytt" : "Granskning pågår" });
  } else if (!input.preflight.isCurrent) {
    issues.push({ code: "preflight", title: "Granska de ändrade handlingarna på nytt" });
  } else if (input.preflight.blockingIssues > 0) {
    const n = input.preflight.blockingIssues;
    issues.push({ code: "deviation", title: n === 1 ? "Åtgärda en avvikelse från granskningen" : `Åtgärda ${n} avvikelser från granskningen` });
  }
  if (input.openCustomerTasks > 0) {
    const n = input.openCustomerTasks;
    issues.unshift({ code: "open_task", title: n === 1 ? "Slutför en öppen kompletteringsuppgift" : `Slutför ${n} öppna kompletteringsuppgifter` });
  }
  // Visa det som går att göra före väntelägen. Kommunens begäran har förtur.
  issues.sort((a, b) => Number(Boolean(a.waiting)) - Number(Boolean(b.waiting)));
  return { issues, isReady: issues.length === 0, requiredDocuments };
}

export type NextAction = { title: string; description: string; tab: string | null; waitingOn: "customer" | "internal" | "signer" | "municipality" | "none" };

export function getNextRecommendedAction(status: CaseStatus, readiness: Readiness): NextAction {
  const waiting = (title: string, description: string, waitingOn: NextAction["waitingOn"]): NextAction => ({ title, description, waitingOn, tab: null });
  switch (status) {
    case "ready_for_submission":
      return waiting("Byggflöde slutgranskar ansökan", "Underlaget är komplett. Vi går igenom ansökan och skickar den till kommunen.", "internal");
    case "submitting":
      return waiting("Ansökan skickas", "Utskicket bekräftas inom kort.", "internal");
    case "submitted":
      return waiting("Inväntar kommunens bekräftelse", "Ansökan är skickad. Nästa steg är att kommunen registrerar ärendet och anger ett diarienummer.", "municipality");
    case "registered":
      return waiting("Kommunen har registrerat ärendet", "Vi bevakar svar och hör av oss om något behöver kompletteras.", "municipality");
    case "under_municipal_review":
      return waiting("Kommunen handlägger ansökan", "Inget behöver göras just nu. Vi bevakar kommunens besked.", "municipality");
    case "approved":
      return waiting("Bygglovet är beviljat", "Bygget får inte påbörjas förrän kommunen har gett startbesked.", "none");
    case "rejected":
      return waiting("Kommunen har avslagit ansökan", "Läs beslutet under Handlingar. Där framgår hur och när det kan överklagas.", "customer");
    case "withdrawn":
    case "archived":
      return waiting("Ärendet är avslutat", "Inga fler åtgärder krävs.", "none");
  }
  const [first] = readiness.issues;
  if (!first) return waiting("Underlaget är komplett", "Byggflöde går igenom ärendet.", "internal");
  if (first.waiting === "signer") return { ...waiting("Väntar på underskrift", "Slutkunden har fått fullmakten. Du kan följa signeringen här.", "signer"), tab: "fullmakt" };
  if (first.waiting) return waiting(first.title, first.code === "no_rule_set" ? "Byggflöde behöver kontrollera kommunens krav." : "Resultatet visas här när granskningen är klar.", "internal");
  const n = readiness.issues.filter((i) => !i.waiting).length;
  const what = status.startsWith("supplementation") ? "kompletteringen" : "ansökan";
  const tab = first.code === "missing_document" || first.code === "open_task" ? "handlingar"
    : first.code === "authorization" ? "fullmakt"
    : first.code === "no_rule_set" ? null : "granskning";
  return {
    title: `${n === 1 ? "En sak återstår" : `${n} saker återstår`} innan ${what} kan skickas`,
    description: first.title,
    tab,
    waitingOn: "customer",
  };
}

export type ProcessStep = { label: string; state: "done" | "active" | "blocked" | "upcoming" };

export function getProcessSteps(status: CaseStatus, readiness: Readiness, authorization: AuthorizationStatus | null, submittedBefore = false): ProcessStep[] {
  const has = (code: IssueCode) => readiness.issues.some((i) => i.code === code);
  const sent = ["submitted", "registered", "under_municipal_review", "approved", "rejected"].includes(status);
  const supplementing = status === "supplementation_required" || status === "supplementation_review";
  if (supplementing) return [
    { label: "Ansökan inskickad", state: "done" },
    { label: "Kommunens krav", state: "done" },
    { label: "Komplettering", state: has("open_task") || has("missing_document") ? "blocked" : "done" },
    { label: "Granskning", state: has("deviation") ? "blocked" : has("open_task") ? "upcoming" : readiness.isReady ? "done" : "active" },
    { label: "Nytt inskick", state: readiness.isReady ? "active" : "upcoming" },
    { label: "Beslut", state: "upcoming" },
  ];
  const decided = status === "approved" || status === "rejected";
  const docsDone = !has("missing_document");

  const step = (label: string, done: boolean, active: boolean, blocked = false): ProcessStep => ({
    label, state: done ? "done" : blocked ? "blocked" : active ? "active" : "upcoming",
  });
  return [
    step(submittedBefore && !sent ? "Komplettering" : "Underlag", sent || docsDone, true),
    step("Fullmakt", sent || authorization === "signed", docsDone || authorization === "pending", authorization === "declined" || authorization === "expired"),
    step("Granskning", sent || (!has("preflight") && !has("deviation")), docsDone && authorization === "signed", has("deviation")),
    step(submittedBefore && !sent ? "Nytt inskick" : "Inskick", sent, readiness.isReady),
    step("Handläggning", decided, sent && !decided),
    { label: status === "rejected" ? "Avslag" : "Beslut", state: status === "approved" ? "done" : status === "rejected" ? "blocked" : "upcoming" },
  ];
}
