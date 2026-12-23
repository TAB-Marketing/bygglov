import type { CaseStatus } from "./types";

type Actor = "customer" | "internal" | "system";

/**
 * Kommunen kan begära mer eller besluta även medan en komplettering förbereds, till exempel när en frist har gått ut.
 * Statusarna används också före första inskicket. Då stoppas mejlet av isWithMunicipality.
 */
const DURING_SUPPLEMENTATION: Partial<Record<CaseStatus, Actor[]>> = { supplementation_required: ["system"], approved: ["internal"], rejected: ["internal"] };

/**
 * Enda stället där statusövergångar definieras.
 * system = följd av en händelse (granskning klar, fullmakt signerad), inte ett eget beslut.
 */
const TRANSITIONS: Partial<Record<CaseStatus, Partial<Record<CaseStatus, Actor[]>>>> = {
  draft: { documents_received: ["system"], reviewing: ["system"], withdrawn: ["customer", "internal"] },
  documents_received: { reviewing: ["system"], customer_action_required: ["internal"], withdrawn: ["customer", "internal"] },
  reviewing: { ready_for_submission: ["system"], customer_action_required: ["internal"], withdrawn: ["customer", "internal"] },
  customer_action_required: { reviewing: ["system"], supplementation_review: ["system"], withdrawn: ["customer", "internal"], ...DURING_SUPPLEMENTATION },
  ready_for_submission: {
    submitting: ["internal"], reviewing: ["system"], supplementation_review: ["system"],
    customer_action_required: ["internal"], withdrawn: ["customer", "internal"], ...DURING_SUPPLEMENTATION,
  },
  // Ett misslyckat utskick går tillbaka till redo, aldrig vidare till inskickat.
  submitting: { submitted: ["system"], ready_for_submission: ["system"] },
  submitted: municipalTransitions(["registered", "under_municipal_review"]),
  registered: municipalTransitions(["under_municipal_review"]),
  under_municipal_review: municipalTransitions([]),
  supplementation_required: {
    supplementation_review: ["system"], withdrawn: ["customer", "internal"], ...DURING_SUPPLEMENTATION,
  },
  supplementation_review: {
    ready_for_submission: ["system"], customer_action_required: ["internal"],
    withdrawn: ["customer", "internal"], ...DURING_SUPPLEMENTATION,
  },
  approved: { archived: ["customer", "internal"] },
  rejected: { archived: ["customer", "internal"] },
  withdrawn: { archived: ["customer", "internal"] },
};

function municipalTransitions(next: CaseStatus[]): Partial<Record<CaseStatus, Actor[]>> {
  return {
    ...Object.fromEntries(next.map((status) => [status, ["system"] as Actor[]])),
    supplementation_required: ["system"],
    // Slutliga besked kräver alltid att en intern person har verifierat beslutet.
    approved: ["internal"],
    rejected: ["internal"],
    withdrawn: ["customer", "internal"],
  };
}

export function canTransition(from: CaseStatus, to: CaseStatus, actor: Actor): boolean {
  return TRANSITIONS[from]?.[to]?.includes(actor) ?? false;
}

export function getAvailableTransitions(from: CaseStatus, actor: Actor): CaseStatus[] {
  return (Object.keys(TRANSITIONS[from] ?? {}) as CaseStatus[]).filter((to) => canTransition(from, to, actor));
}

/** Statusar där byggföretaget och Byggflöde fortfarande arbetar med underlaget. */
export const PREPARATION: CaseStatus[] = [
  "draft", "documents_received", "reviewing", "customer_action_required", "ready_for_submission",
  "supplementation_required", "supplementation_review",
];
export const AT_MUNICIPALITY: CaseStatus[] = ["submitted", "registered", "under_municipal_review", "supplementation_required"];
export const CLOSED: CaseStatus[] = ["approved", "rejected", "withdrawn", "archived"];

/** Ansökan är inlämnad och inte avgjord. Gäller också medan en komplettering förbereds. */
export const isWithMunicipality = (c: { status: CaseStatus; submitted_at: Date | null }) =>
  c.submitted_at !== null && c.status !== "submitting" && !CLOSED.includes(c.status);

export const canEditDocuments = (status: CaseStatus) => PREPARATION.includes(status);
