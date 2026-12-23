import "server-only";
import type { Q } from "@/db/client";
import { STATUS } from "@/domain/labels";
import { getCaseReadiness, isBlocking, type Readiness, type Requirement } from "@/domain/readiness";
import { canTransition } from "@/domain/state-machine";
import type { AuthorizationStatus, CaseStatus, CheckResult, CheckSeverity, DocumentType } from "@/domain/types";
import { sha256 } from "@/lib/crypto";
import { conflict, notFound } from "@/lib/errors";
import { assertSameOrganization, type User } from "@/lib/session";
import { addEvent, audit, notifyInternal, SYSTEM, type Actor } from "./log";

export type CaseRow = {
  id: string; organization_id: string; case_number: string; external_reference: string | null; title: string;
  property_designation: string; property_address: string | null; postal_code: string | null; city: string | null;
  municipality_id: string; customer_id: string; assigned_to: string | null; reviewer_id: string | null; created_by: string | null;
  project_type: string; house_model: string | null; description: string | null; status: CaseStatus;
  municipal_case_number: string | null; submitted_at: Date | null; registered_at: Date | null;
  decision_date: string | null; municipal_deadline: string | null; review_requested_at: Date | null;
  last_activity_at: Date; revision: number; created_at: Date;
};

export type DocumentRow = {
  id: string; organization_id: string; case_id: string; document_group_id: string; document_type: DocumentType;
  original_filename: string; storage_path: string; mime_type: string; file_size_bytes: number; checksum_sha256: string;
  version: number; is_current: boolean; source: string; review_status: string; uploaded_by: string | null;
  page_count: number | null; text_content: string | null; created_at: Date;
};

export type AuthorizationRow = {
  id: string; case_id: string; customer_id: string; status: AuthorizationStatus; scope: string; authorization_text: string;
  requested_at: Date; signed_at: Date | null; expires_at: Date | null; signing_token_expires_at: Date | null;
  signed_document_id: string | null; is_simulated: boolean;
};

export type PreflightRow = {
  id: string; status: string; step: string | null; provider: string; input_fingerprint: string;
  overall_result: string | null; summary: string | null; error_message: string | null; created_at: Date; completed_at: Date | null;
};

export type CaseState = {
  case: CaseRow;
  documents: DocumentRow[];
  ruleSetId: string | null;
  requirements: (Requirement & { title: string; description: string; source_reference: string | null })[];
  authorization: AuthorizationRow | null;
  preflight: (PreflightRow & { isCurrent: boolean }) | null;
  fingerprint: string;
  readiness: Readiness;
};

/** En länk som har gått ut och en fullmakt som är äldre än tolv månader räknas båda som utgångna. */
export const AUTHORIZATION_STATUS = "case when (status = 'pending' and signing_token_expires_at < now()) or (status = 'signed' and expires_at < now()) then 'expired' else status end";

export async function getCaseRow(q: Q, caseId: string): Promise<CaseRow> {
  const row = /^[0-9a-f-]{36}$/i.test(caseId) ? await q.one<CaseRow>("select * from cases where id = $1", [caseId]) : undefined;
  if (!row) throw notFound("Ärendet");
  return row;
}

export async function getCaseFor(q: Q, user: User, caseId: string): Promise<CaseRow> {
  const row = await getCaseRow(q, caseId);
  assertSameOrganization(user, row.organization_id);
  return row;
}

/** Handlingar som granskas. Fullmakt och kommunens egna dokument påverkar inte granskningen. */
export const isReviewable = (d: Pick<DocumentRow, "source" | "document_type">) =>
  d.source !== "municipality" && d.source !== "signature" && d.document_type !== "power_of_attorney";

export const fingerprintOf = (ruleSetId: string | null, documents: Pick<DocumentRow, "id" | "document_type" | "checksum_sha256" | "source">[]) =>
  sha256(JSON.stringify([ruleSetId, documents.filter(isReviewable).map((d) => [d.id, d.document_type, d.checksum_sha256]).sort()]));

export async function loadCaseState(q: Q, idOrRow: string | CaseRow): Promise<CaseState> {
  const c = typeof idOrRow === "string" ? await getCaseRow(q, idOrRow) : idOrRow;
  const caseId = c.id;
  const [documents, ruleSet, authRow, run, tasks] = await Promise.all([
    q.rows<DocumentRow>(
      "select * from documents where case_id = $1 and is_current and deleted_at is null order by created_at, original_filename", [caseId],
    ),
    q.one<{ id: string }>(
      "select id from municipal_rule_sets where municipality_id = $1 and project_type = $2 and is_active", [c.municipality_id, c.project_type],
    ),
    q.one<AuthorizationRow>(
      `select *, ${AUTHORIZATION_STATUS} as status
         from authorizations where case_id = $1 order by requested_at desc limit 1`, [caseId],
    ),
    q.one<PreflightRow>("select * from preflight_runs where case_id = $1 order by created_at desc limit 1", [caseId]),
    q.one<{ n: number }>(
      "select count(*)::int as n from tasks where case_id = $1 and audience = 'customer' and status in ('open','in_progress')", [caseId],
    ),
  ]);
  const authorization = authRow ?? null;
  const [requirements, results] = await Promise.all([
    ruleSet
      ? q.rows<CaseState["requirements"][number]>("select * from municipal_requirements where rule_set_id = $1 order by sort_order", [ruleSet.id])
      : [],
    run
      ? q.rows<{ result: CheckResult; severity: CheckSeverity; override_result: string | null }>("select result, severity, override_result from preflight_results where preflight_run_id = $1", [run.id])
      : [],
  ]);
  const fingerprint = fingerprintOf(ruleSet?.id ?? null, documents);
  const preflight = run ? { ...run, isCurrent: run.status !== "stale" && run.input_fingerprint === fingerprint } : null;

  return {
    case: c, documents, ruleSetId: ruleSet?.id ?? null, requirements, authorization, preflight, fingerprint,
    readiness: getCaseReadiness({
      status: c.status,
      requirements,
      hasRuleSet: Boolean(ruleSet),
      currentDocumentTypes: documents.map((d) => d.document_type),
      authorization: authorization?.status ?? null,
      preflight: preflight && { status: preflight.status, isCurrent: preflight.isCurrent, blockingIssues: results.filter(isBlocking).length },
      openCustomerTasks: tasks?.n ?? 0,
    }),
  };
}

export async function transitionCase(q: Q, c: Pick<CaseRow, "id" | "organization_id" | "status">, to: CaseStatus, actor: Actor, event?: { title: string; description?: string }): Promise<void> {
  const kind = actor.type === "internal" ? "internal" : actor.type === "user" ? "customer" : "system";
  if (!canTransition(c.status, to, kind)) {
    throw conflict(`Ärendet kan inte gå från "${STATUS[c.status].label}" till "${STATUS[to].label}".`);
  }
  // Villkoret på nuvarande status gör att bara en av två samtidiga ändringar går igenom.
  const updated = await q.one("update cases set status = $1, revision = revision + 1 where id = $2 and status = $3 returning id", [to, c.id, c.status]);
  if (!updated) throw conflict("Ärendet har ändrats av någon annan. Ladda om sidan och försök igen.");
  await addEvent(q, c, actor, { type: "status", title: event?.title ?? `Status: ${STATUS[to].label}`, description: event?.description, from: c.status, to });
  await audit(q, actor, "case.transition", { type: "case", id: c.id, organizationId: c.organization_id }, { from: c.status, to });
}

/** Flyttar ärendet till den status som underlaget motsvarar. Körs efter varje ändring, i samma transaktion. */
export async function syncCase(q: Q, caseId: string): Promise<CaseState> {
  for (let i = 0; i < 4; i++) {
    const state = await loadCaseState(q, caseId);
    const to = derivedStatus(state);
    if (!to) return state;
    await transitionCase(q, state.case, to, SYSTEM);
    if (to === "ready_for_submission") {
      await notifyInternal(q, caseId, {
        title: "Redo att skickas", message: `${state.case.property_designation} har ett komplett underlag.`, url: `/admin/reviews/${caseId}?flik=ansokan`,
      });
    }
  }
  return loadCaseState(q, caseId);
}

function derivedStatus({ case: c, documents, readiness, authorization, preflight }: CaseState): CaseStatus | null {
  const hasOpenTasks = readiness.issues.some((i) => i.code === "open_task");
  const started = Boolean(preflight || authorization);
  const reviewStatus: CaseStatus = c.submitted_at ? "supplementation_review" : "reviewing";
  switch (c.status) {
    case "draft": return started ? "reviewing" : documents.length > 0 ? "documents_received" : null;
    case "documents_received": return started ? "reviewing" : null;
    case "reviewing":
    case "supplementation_review": return readiness.isReady ? "ready_for_submission" : null;
    case "ready_for_submission": return readiness.isReady ? null : reviewStatus;
    case "customer_action_required": return hasOpenTasks ? null : reviewStatus;
    case "supplementation_required": return hasOpenTasks ? null : "supplementation_review";
    default: return null;
  }
}
