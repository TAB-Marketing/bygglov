import "server-only";
import type { Q } from "@/db/client";
import { getCaseReadiness, isBlocking, type NextAction, getNextRecommendedAction, type Readiness } from "@/domain/readiness";
import type { AuthorizationStatus, CaseStatus, CheckResult, CheckSeverity, DocumentType, Priority } from "@/domain/types";
import { AUTHORIZATION_STATUS, fingerprintOf, type DocumentRow } from "./case-state";

export type CaseListItem = {
  id: string; case_number: string; title: string; property_designation: string; municipality: string; customer: string; organization: string; house_model: string | null;
  status: CaseStatus; decision_type: string | null; project_type: string; assigned_to: string | null; assignee: string | null; reviewer_id: string | null; reviewer: string | null; municipal_case_number: string | null;
  municipal_deadline: string | null; task_deadline: string | null; submitted_at: Date | null; decision_date: string | null; last_activity_at: Date; created_at: Date;
  authorization: AuthorizationStatus | null; readiness: Readiness; next: NextAction; blocking: number; documentCount: number; preflightResult: string | null; submission_failed: boolean;
};

/**
 * Hela ärendelistan med beräknad beredskap. En fråga per tabell, inte per ärende.
 * Filtrering sker i minnet, vilket räcker för hundratals ärenden. Vid tusentals behöver beredskapen lagras.
 */
export async function listCases(q: Q, organizationId: string | null): Promise<CaseListItem[]> {
  const scope = "($1::uuid is null or organization_id = $1::uuid)";
  const p = [organizationId];
  const [cases, documents, authorizations, runs, results, tasks, rules] = await Promise.all([
    q.rows<Omit<CaseListItem, "readiness" | "next" | "blocking" | "authorization" | "documentCount" | "preflightResult"> & { municipality_id: string }>(
    `select c.*, m.name as municipality, cu.first_name || ' ' || cu.last_name as customer, o.name as organization,
            a.first_name || ' ' || a.last_name as assignee, r.first_name || ' ' || r.last_name as reviewer,
            (select min(due_date) from tasks t where t.case_id = c.id and t.audience = 'customer' and t.status in ('open','in_progress')) as task_deadline,
            c.status = 'ready_for_submission' and coalesce((select e.new_status = 'ready_for_submission' and e.old_status = 'submitting' from case_events e where e.case_id = c.id and e.new_status is not null order by e.created_at desc limit 1), false) as submission_failed
       from cases c join municipalities m on m.id = c.municipality_id join customers cu on cu.id = c.customer_id join organizations o on o.id = c.organization_id
       left join profiles a on a.id = c.assigned_to left join profiles r on r.id = c.reviewer_id
      where ($1::uuid is null or c.organization_id = $1::uuid) order by c.last_activity_at desc`, p),
    q.rows<Pick<DocumentRow, "id" | "case_id" | "document_type" | "checksum_sha256" | "source">>(`select id, case_id, document_type, checksum_sha256, source from documents where ${scope} and is_current and deleted_at is null`, p),
    q.rows<{ case_id: string; status: AuthorizationStatus }>(
    `select distinct on (case_id) case_id, ${AUTHORIZATION_STATUS} as status from authorizations where ${scope} order by case_id, requested_at desc`, p),
    q.rows<{ id: string; case_id: string; status: string; input_fingerprint: string; overall_result: string | null }>(`select distinct on (case_id) id, case_id, status, input_fingerprint, overall_result from preflight_runs where ${scope} order by case_id, created_at desc`, p),
    q.rows<{ preflight_run_id: string; result: CheckResult; severity: CheckSeverity; override_result: string | null }>("select preflight_run_id, result, severity, override_result from preflight_results where (severity = 'blocking' or override_result is not null) and preflight_run_id in (select distinct on (case_id) id from preflight_runs where ($1::uuid is null or organization_id = $1) order by case_id, created_at desc)", p),
    q.rows<{ case_id: string; n: number }>(`select case_id, count(*)::int as n from tasks where ${scope} and audience = 'customer' and status in ('open','in_progress') group by case_id`, p),
    q.rows<{ municipality_id: string; project_type: string; rule_set_id: string; document_type: DocumentType | null; is_required: boolean }>(
    "select s.municipality_id, s.project_type, s.id as rule_set_id, r.document_type, r.is_required from municipal_rule_sets s join municipal_requirements r on r.rule_set_id = s.id where s.is_active order by r.sort_order"),
  ]);

  const group = <T,>(rows: T[], key: (row: T) => string) => Map.groupBy(rows, key);
  const docsBy = group(documents, (d) => d.case_id), rulesBy = group(rules, (r) => `${r.municipality_id}:${r.project_type}`), resultsBy = group(results, (r) => r.preflight_run_id);
  const authBy = new Map(authorizations.map((a) => [a.case_id, a.status])), runBy = new Map(runs.map((r) => [r.case_id, r])), tasksBy = new Map(tasks.map((t) => [t.case_id, t.n]));

  return cases.map((c) => {
    const docs = docsBy.get(c.id) ?? [];
    const requirements = rulesBy.get(`${c.municipality_id}:${c.project_type}`) ?? [];
    const run = runBy.get(c.id);
    const blocking = run ? (resultsBy.get(run.id) ?? []).filter(isBlocking).length : 0;
    const isCurrent = run?.status !== "stale" && run?.input_fingerprint === fingerprintOf(requirements[0]?.rule_set_id ?? null, docs);
    const authorization = authBy.get(c.id) ?? null;
    const readiness = getCaseReadiness({
      status: c.status, requirements, hasRuleSet: requirements.length > 0, currentDocumentTypes: docs.map((d) => d.document_type), authorization,
      preflight: run ? { status: run.status, isCurrent, blockingIssues: blocking } : null, openCustomerTasks: tasksBy.get(c.id) ?? 0,
    });
    return { ...c, authorization, readiness, next: getNextRecommendedAction(c.status, readiness), blocking: isCurrent ? blocking : 0, documentCount: docs.length, preflightResult: run?.status === "completed" && isCurrent ? run.overall_result : null };
  });
}

export const deadlineOf = (c: CaseListItem) => c.municipal_deadline ?? c.task_deadline;
export const needsCustomer = (c: CaseListItem) => c.next.waitingOn === "customer" && c.status !== "rejected";

export type TaskItem = {
  id: string; case_id: string; title: string; description: string | null; document_type: DocumentType | null; status: "open" | "in_progress" | "completed" | "cancelled"; priority: Priority;
  assigned_to: string | null; assignee: string | null; due_date: string | null; completed_at: Date | null; source: "internal" | "municipality" | null; property_designation: string; case_number: string; municipality: string;
};
export const listTasks = (q: Q, where: { organizationId?: string; caseId?: string }) => q.rows<TaskItem>(
  `select t.*, r.source, c.property_designation, c.case_number, m.name as municipality, p.first_name || ' ' || p.last_name as assignee
     from tasks t join cases c on c.id = t.case_id join municipalities m on m.id = c.municipality_id
     left join supplementation_requests r on r.id = t.supplementation_request_id left join profiles p on p.id = t.assigned_to
    where t.audience = 'customer' and t.status <> 'cancelled' and ($1::uuid is null or t.organization_id = $1::uuid) and ($2::uuid is null or t.case_id = $2::uuid)
    order by t.due_date nulls last, t.created_at`, [where.organizationId ?? null, where.caseId ?? null]);

export type EventItem = { id: string; case_id: string; event_type: string; title: string; description: string | null; actor_type: string; actor: string | null; visibility: string; created_at: Date; property_designation: string };
export const listEvents = (q: Q, where: { caseId?: string; organizationId?: string; internal: boolean; limit?: number }) => q.rows<EventItem>(
  `select e.*, p.first_name || ' ' || p.last_name as actor, c.property_designation from case_events e join cases c on c.id = e.case_id left join profiles p on p.id = e.actor_id
    where ($1::uuid is null or e.case_id = $1::uuid) and ($2::uuid is null or e.organization_id = $2::uuid) and ($3 or e.visibility = 'customer')
    order by e.created_at desc limit $4`, [where.caseId ?? null, where.organizationId ?? null, where.internal, where.limit ?? 200]);

export type EmailItem = {
  id: string; case_id: string | null; direction: "inbound" | "outbound"; audience: string; sender_email: string; recipient_email: string; subject: string; body_text: string; status: string;
  matching_method: string | null; sender_trusted: boolean | null; created_at: Date; property_designation: string | null; case_number: string | null; case_status: CaseStatus | null; case_submitted_at: Date | null; municipal_case_number: string | null;
  result: import("@/domain/email-parser").ParsedEmail | null; review_reasons: string[] | null; files: string[] | null;
};
/** Kunden ser bara mejl som är färdigbehandlade. Obekräftade beslut stannar internt. */
export const listEmails = (q: Q, where: { caseId?: string; organizationId?: string; internal: boolean; limit?: number }) => q.rows<EmailItem>(
  `select e.*, c.property_designation, c.case_number, c.status as case_status, c.submitted_at as case_submitted_at, c.municipal_case_number, r.result, r.review_reasons,
          (select array_agg(filename_snapshot order by sort_order) from submission_documents s where s.submission_id = e.submission_id) as files
     from email_messages e left join cases c on c.id = e.case_id left join email_parse_results r on r.email_message_id = e.id
    where ($1::uuid is null or e.case_id = $1::uuid) and ($2::uuid is null or e.organization_id = $2::uuid) and ($3 or e.status in ('processed','sent','failed'))
    order by e.created_at desc limit $4`, [where.caseId ?? null, where.organizationId ?? null, where.internal, where.limit ?? 300]);

export const listMembers = (q: Q, organizationId: string) => q.rows<{ id: string; name: string }>(
  "select p.id, p.first_name || ' ' || p.last_name as name from organization_members m join profiles p on p.id = m.user_id where m.organization_id = $1 and m.role <> 'viewer' order by 2", [organizationId]);
