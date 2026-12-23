import "server-only";
import { z } from "zod";
import type { Db, Q } from "@/db/client";
import { documentReviewStatus, runRuleChecks, summarize, type CheckOutcome, type EngineInput } from "@/domain/review-engine";
import { canEditDocuments } from "@/domain/state-machine";
import { AppError, conflict } from "@/lib/errors";
import { assertCanEdit, assertInternal, type User } from "@/lib/session";
import { drawingCheckSchema, mockReviewProvider, type ReviewProvider } from "@/providers/review";
import { getCaseFor, isReviewable, loadCaseState, syncCase, type CaseState } from "./case-state";
import { actorOf, addEvent, audit, notifyCustomerTeam } from "./log";

const provider: ReviewProvider = mockReviewProvider;
const STEPS = ["Läser handlingar", "Kontrollerar dokumentkrav", "Analyserar ritningar", "Sammanställer resultat"];

export async function engineInput(q: Q, state: CaseState): Promise<EngineInput> {
  const m = await q.one<{ max_attachment_size_mb: number | null }>("select max_attachment_size_mb from municipalities where id = $1", [state.case.municipality_id]);
  return {
    propertyDesignation: state.case.property_designation,
    requirements: state.requirements,
    hasRuleSet: Boolean(state.ruleSetId),
    maxTotalMb: m?.max_attachment_size_mb ?? null,
    documents: state.documents.filter(isReviewable).map((d) => ({
      id: d.id, type: d.document_type, filename: d.original_filename, text: d.text_content ?? "", mimeType: d.mime_type,
      size: d.file_size_bytes, checksum: d.checksum_sha256,
    })),
  };
}

/** Kör alla kontroller. AI-svar som pekar på okända dokument eller bryter mot schemat stoppar hela granskningen. */
export async function evaluate(input: EngineInput, projectType: string): Promise<CheckOutcome[]> {
  const answer = z.array(drawingCheckSchema).parse(await provider.reviewDrawings({ documents: input.documents, projectType }));
  const byId = new Map(input.documents.map((d) => [d.id, d]));
  const ai = answer.map((check): CheckOutcome => {
    const doc = byId.get(check.documentId);
    if (!doc) throw new Error("AI provider referenced an unknown document");
    return {
      documentId: doc.id, documentType: doc.type, key: check.checkKey, title: check.title, method: "ai", result: check.result, severity: check.severity,
      confidence: check.confidence, explanation: check.explanation, recommendation: check.recommendation, page: check.page, source: null,
    };
  });
  return [...runRuleChecks(input), ...ai];
}

export async function saveResults(q: Q, runId: string, results: CheckOutcome[]): Promise<void> {
  // En sats för alla resultat, eftersom varje anrop till databasen är en resa över nätet.
  await q.rows(
    `insert into preflight_results (preflight_run_id, document_id, document_type, check_key, title, method, result, severity, confidence, explanation, recommendation, page, source_reference, sort_order)
     select $1, r."documentId", r."documentType", r.key, r.title, r.method, r.result, r.severity, r.confidence, r.explanation, r.recommendation, r.page, r.source, r.position - 1
       from rows from (jsonb_to_recordset($2::jsonb) as ("documentId" uuid, "documentType" document_type, key text, title text, method text, result text, severity text, confidence numeric, explanation text, recommendation text, page int, source text))
            with ordinality r("documentId", "documentType", key, title, method, result, severity, confidence, explanation, recommendation, page, source, position)`,
    [runId, JSON.stringify(results)]);
  // Handlingar utan egen kontroll, som ansökningsblanketten, är inte granskade till innehållet. En människa behöver läsa dem.
  await q.rows("update documents set review_status = 'manual_review' where is_current and deleted_at is null and review_status = 'pending' and source in ('customer_upload','internal_upload') and case_id = (select case_id from preflight_runs where id = $1)", [runId]);
  for (const id of new Set(results.map((r) => r.documentId).filter((x) => x !== null))) {
    await q.rows("update documents set review_status = $1 where id = $2", [documentReviewStatus(results.filter((r) => r.documentId === id)), id]);
  }
}

export async function startPreflight(db: Db, user: User, caseId: string): Promise<string> {
  assertCanEdit(user);
  return db.tx(async (q) => {
    const c = await getCaseFor(q, user, caseId);
    if (!canEditDocuments(c.status)) throw conflict("Ansökan är redan skickad och kan inte granskas på nytt.");
    // En granskning som avbröts av en omstart får inte blockera ärendet för alltid.
    await q.rows("update preflight_runs set status = 'failed', error_message = 'Granskningen avbröts.' where case_id = $1 and status in ('queued','processing') and created_at < now() - interval '2 minutes'", [caseId]);
    const state = await loadCaseState(q, caseId);
    if (state.documents.filter(isReviewable).length === 0) throw new AppError("NO_DOCUMENTS", "Ladda upp minst en handling innan du startar granskningen.", 422);
    const run = await q.one<{ id: string }>(
      `insert into preflight_runs (organization_id, case_id, rule_set_id, status, step, provider, prompt_version, input_fingerprint, triggered_by)
       values ($1,$2,$3,'queued',$4,$5,$6,$7,$8) on conflict do nothing returning id`,
      [c.organization_id, c.id, state.ruleSetId, STEPS[0], provider.name, provider.promptVersion, state.fingerprint, user.id],
    );
    if (!run) throw conflict("En granskning pågår redan.");
    await addEvent(q, c, actorOf(user), { type: "review", title: "Granskning startades" });
    await syncCase(q, caseId);
    return run.id;
  });
}

/**
 * När kunden har gjort klart sina kompletteringar granskas de nya handlingarna direkt.
 * Annars blir ärendet stående som "granskas" utan att någon har startat granskningen.
 */
export async function reviewAfterTasks(db: Db, user: User, caseId: string): Promise<string | null> {
  const { case: c, readiness, preflight } = await loadCaseState(db, caseId);
  if (c.status !== "supplementation_review" && c.status !== "reviewing") return null;
  const others = readiness.issues.filter((i) => i.code !== "preflight" && i.code !== "authorization");
  if (others.length > 0 || !readiness.issues.some((i) => i.code === "preflight") || !preflight || preflight.status === "queued" || preflight.status === "processing") return null;
  try {
    return await startPreflight(db, user, caseId);
  } catch (error) {
    // Uppgiften är redan sparad. Granskningen går att starta för hand.
    if (error instanceof AppError) return null;
    throw error;
  }
}

export async function processPreflight(db: Db, runId: string, stepDelayMs = 200): Promise<void> {
  const claimed = await db.one<{ case_id: string }>("update preflight_runs set status = 'processing', started_at = now() where id = $1 and status = 'queued' returning case_id", [runId]);
  if (!claimed) return;
  const caseId = claimed.case_id;
  const step = async (n: number) => {
    await db.rows("update preflight_runs set step = $2 where id = $1", [runId, STEPS[n]]);
    if (stepDelayMs) await new Promise((r) => setTimeout(r, stepDelayMs));
  };
  try {
    await step(0);
    const state = await loadCaseState(db, caseId);
    const input = await engineInput(db, state);
    await step(1);
    await step(2);
    const results = await evaluate(input, state.case.project_type);
    await step(3);
    await db.tx(async (q) => {
      const now = await loadCaseState(q, caseId);
      const changed = now.fingerprint !== state.fingerprint || now.preflight?.input_fingerprint !== state.fingerprint;
      const { overall, summary } = summarize(results);
      await saveResults(q, runId, results);
      await q.rows("update preflight_runs set status = $2, step = null, overall_result = $3, summary = $4, completed_at = now() where id = $1", [runId, changed ? "stale" : "completed", overall, summary]);
      await addEvent(q, now.case, { type: "ai", id: null }, {
        type: "review", title: changed ? "Granskningen blev inaktuell" : "Granskningen är klar", description: changed ? "Handlingarna ändrades medan granskningen pågick." : summary,
      });
      if (!changed) await notifyCustomerTeam(q, now.case, { title: "Granskningen är klar", message: `${now.case.property_designation}: ${summary}`, url: `/cases/${caseId}?flik=granskning` });
      await syncCase(q, caseId);
    });
  } catch (error) {
    console.error(JSON.stringify({ level: "error", job: "preflight", runId, error: String(error) }));
    await db.rows("update preflight_runs set status = 'failed', step = null, error_message = 'Granskningen kunde inte slutföras.', completed_at = now() where id = $1", [runId]);
  }
}

export type ResultRow = {
  id: string; preflight_run_id: string; document_id: string | null; document_type: string | null; title: string; method: "rule" | "text" | "ai"; result: import("@/domain/types").CheckResult;
  severity: import("@/domain/types").CheckSeverity; confidence: number | null; explanation: string; recommendation: string | null; page: number | null; source_reference: string | null;
  override_result: "passed" | "failed" | "not_applicable" | null; override_reason: string | null; reviewer_name: string | null; reviewed_at: Date | null;
};

export const listResults = (q: Q, runId: string) => q.rows<ResultRow>(
  `select r.*, p.first_name || ' ' || p.last_name as reviewer_name from preflight_results r
     left join profiles p on p.id = r.reviewed_by where preflight_run_id = $1 order by sort_order`, [runId]);

/** Människans bedömning sparas bredvid det ursprungliga resultatet, som aldrig skrivs över. */
export async function overrideResult(db: Db, user: User, resultId: string, override: "passed" | "failed" | "not_applicable" | null, reason: string): Promise<string> {
  assertInternal(user);
  if (override && reason.trim().length < 5) throw new AppError("REASON_REQUIRED", "Skriv en kort motivering till ändringen.", 422);
  return db.tx(async (q) => {
    const row = await q.one<{ case_id: string; title: string }>(
      "select run.case_id, r.title from preflight_results r join preflight_runs run on run.id = r.preflight_run_id where r.id = $1", [resultId]);
    if (!row) throw new AppError("NOT_FOUND", "Kontrollen finns inte.", 404);
    const c = await getCaseFor(q, user, row.case_id);
    if (!canEditDocuments(c.status)) throw conflict("Ansökan är redan skickad.");
    await q.rows("update preflight_results set override_result = $2, override_reason = $3, reviewed_by = $4, reviewed_at = now() where id = $1", [resultId, override, override ? reason.trim() : null, user.id]);
    await addEvent(q, c, actorOf(user), { type: "review", title: `Bedömning ändrad: ${row.title}`, description: reason.trim() || null, visibility: "internal" });
    await audit(q, actorOf(user), "preflight.override", { type: "preflight_result", id: resultId, organizationId: c.organization_id }, { override });
    await syncCase(q, c.id);
    return c.id;
  });
}
