import "server-only";
import type { Db, Q } from "@/db/client";
import { ANSWER_PLACEHOLDER, buildCoverLetter, replaceAttachmentList } from "@/domain/cover-letter";
import { ATTACHMENT_ORDER, attachmentFilename } from "@/domain/documents";
import type { DocumentType, SubmissionMethod } from "@/domain/types";
import { config } from "@/lib/config";
import { sha256 } from "@/lib/crypto";
import { AppError, conflict } from "@/lib/errors";
import { assertInternal, type User } from "@/lib/session";
import { mockEmailProvider } from "@/providers/email";
import { getCaseFor, getCaseRow, loadCaseState, syncCase, transitionCase, type CaseRow, type CaseState } from "./case-state";
import { recordOutbound, replyAddress } from "./emails";
import { actorOf, addEvent, audit, notifyCustomerTeam, SYSTEM } from "./log";

export type DraftRow = {
  id: string; case_id: string; submission_type: "initial" | "supplementation"; version: number; channel: "email" | "e_service" | "manual";
  recipient_email: string | null; subject: string; body_text: string; status: string; input_fingerprint: string; updated_at: Date;
};
export type Attachment = {
  document_id: string; included: boolean; document_type: DocumentType; original_filename: string; mime_type: string; file_size_bytes: number;
  version: number; checksum_sha256: string; storage_path: string; filename: string;
};
type Municipality = { id: string; name: string; building_permit_email: string | null; submission_method: SubmissionMethod; max_attachment_size_mb: number | null; submission_instructions: string | null };

const draftFingerprint = (state: CaseState) => sha256(JSON.stringify(state.documents.filter((d) => d.source !== "municipality").map((d) => d.id).sort()));

export async function getAttachments(q: Q, caseNumber: string, draftId: string): Promise<Attachment[]> {
  const rows = await q.rows<Omit<Attachment, "filename">>(
    `select dd.document_id, dd.included, d.document_type, d.original_filename, d.mime_type, d.file_size_bytes, d.version, d.checksum_sha256, d.storage_path
       from submission_draft_documents dd join documents d on d.id = dd.document_id where dd.draft_id = $1 order by dd.sort_order`, [draftId]);
  let n = 0;
  return rows.map((r) => ({ ...r, filename: r.included ? attachmentFilename(caseNumber, ++n, r.document_type, r.mime_type) : "" }));
}

/** Hämtar det aktuella utkastet. Har handlingarna ändrats sedan det skapades görs ett nytt. */
export async function currentDraft(q: Q, state: CaseState): Promise<DraftRow | null> {
  const draft = await q.one<DraftRow>("select * from submission_drafts where case_id = $1 and status = 'draft'", [state.case.id]);
  return draft?.input_fingerprint === draftFingerprint(state) ? draft : null;
}

export async function ensureDraft(q: Q, caseId: string): Promise<DraftRow | null> {
  const state = await loadCaseState(q, caseId);
  if (state.case.status !== "ready_for_submission") return null;
  const fingerprint = draftFingerprint(state);
  const open = await q.one<DraftRow>("select * from submission_drafts where case_id = $1 and status = 'draft'", [caseId]);
  if (open?.input_fingerprint === fingerprint) return open;
  if (open) await q.rows("update submission_drafts set status = 'invalidated' where id = $1", [open.id]);

  const c = state.case;
  const m = await municipalityOf(q, c);
  const organization = (await q.one<{ name: string }>("select name from organizations where id = $1", [c.organization_id]))!;
  const type = c.submitted_at ? "supplementation" : "initial";
  const alreadySent = new Set((await q.rows<{ document_id: string }>(
    "select sd.document_id from submission_documents sd join submissions s on s.id = sd.submission_id where s.case_id = $1 and s.status in ('sent','manually_confirmed')", [caseId])).map((r) => r.document_id));
  const documents = state.documents
    .filter((d) => ATTACHMENT_ORDER.includes(d.document_type) && d.source !== "municipality")
    .sort((a, b) => ATTACHMENT_ORDER.indexOf(a.document_type) - ATTACHMENT_ORDER.indexOf(b.document_type));
  const included = documents.filter((d) => !alreadySent.has(d.id));
  const letter = buildCoverLetter({
    caseNumber: c.case_number, municipalCaseNumber: c.municipal_case_number, propertyDesignation: c.property_designation, projectType: c.project_type,
    organizationName: organization.name, submissionType: type, attachments: included.map((d) => d.document_type),
  });
  const draft = (await q.one<DraftRow>(
    `insert into submission_drafts (organization_id, case_id, submission_type, version, channel, recipient_email, subject, body_text, status, input_fingerprint)
     values ($1,$2,$3,(select coalesce(max(version),0)+1 from submission_drafts where case_id = $2),$4,$5,$6,$7,'draft',$8) returning *`,
    [c.organization_id, c.id, type, m.submission_method === "email" ? "email" : m.submission_method === "e_service" ? "e_service" : "manual",
      m.submission_method === "email" ? m.building_permit_email : null, letter.subject, letter.body, fingerprint],
  ))!;
  for (const [i, d] of documents.entries()) {
    await q.rows("insert into submission_draft_documents (draft_id, document_id, included, sort_order) values ($1,$2,$3,$4)", [draft.id, d.id, !alreadySent.has(d.id), i]);
  }
  return draft;
}

const municipalityOf = async (q: Q, c: CaseRow) => (await q.one<Municipality>("select * from municipalities where id = $1", [c.municipality_id]))!;

async function openDraft(q: Q, user: User, draftId: string) {
  assertInternal(user);
  const draft = await q.one<DraftRow>("select * from submission_drafts where id = $1", [draftId]);
  if (!draft) throw new AppError("NOT_FOUND", "Utkastet finns inte.", 404);
  return { draft, c: await getCaseFor(q, user, draft.case_id) };
}

export async function saveDraft(db: Db, user: User, draftId: string, input: { subject: string; body: string }): Promise<string> {
  const subject = input.subject.replace(/[\r\n]+/g, " ").trim();
  if (!subject || !input.body.trim()) throw new AppError("EMPTY_DRAFT", "Ämne och meddelande behöver fyllas i.", 422);
  return db.tx(async (q) => {
    const { draft, c } = await openDraft(q, user, draftId);
    if (draft.status !== "draft") throw conflict("Utkastet är inte längre aktuellt. Ladda om sidan.");
    await q.rows("update submission_drafts set subject = $2, body_text = $3, updated_at = now() where id = $1", [draftId, subject, input.body.trim()]);
    await audit(q, actorOf(user), "draft.save", { type: "submission_draft", id: draftId, organizationId: c.organization_id });
    return c.id;
  });
}

/** Ändrar vilka bilagor som följer med. Listan i brevet uppdateras samtidigt, så att brevet inte räknar upp fel handlingar. */
export async function setAttachmentIncluded(db: Db, user: User, draftId: string, documentId: string, included: boolean): Promise<{ caseId: string; letterUpdated: boolean }> {
  return db.tx(async (q) => {
    const { draft, c } = await openDraft(q, user, draftId);
    if (draft.status !== "draft") throw conflict("Utkastet är inte längre aktuellt. Ladda om sidan.");
    await q.rows("update submission_draft_documents set included = $3 where draft_id = $1 and document_id = $2", [draftId, documentId, included]);
    const types = (await getAttachments(q, c.case_number, draftId)).filter((a) => a.included).map((a) => a.document_type);
    const body = replaceAttachmentList(draft.body_text, types);
    if (body) await q.rows("update submission_drafts set body_text = $2, updated_at = now() where id = $1", [draftId, body]);
    return { caseId: c.id, letterUpdated: body !== null };
  });
}

/** Skäl till att utkastet inte får skickas. Kontrolleras både i gränssnittet och igen vid själva utskicket. */
export async function getSubmissionBlockers(q: Q, state: CaseState, draft: DraftRow | null): Promise<string[]> {
  const blockers = state.readiness.issues.map((i) => i.title);
  if (blockers.length > 0) return blockers;
  if (state.case.status !== "ready_for_submission") return ["Ärendets status tillåter inte inskick"];
  if (!draft || draft.status !== "draft") return ["Inget aktuellt utkast"];
  if (draft.input_fingerprint !== draftFingerprint(state)) return ["Handlingarna har ändrats sedan utkastet skapades"];
  const m = await municipalityOf(q, state.case);
  const attachments = (await getAttachments(q, state.case.case_number, draft.id)).filter((a) => a.included);
  if (attachments.length === 0 && draft.submission_type === "initial") blockers.push("Minst en bilaga måste vara med");
  if (draft.body_text.includes(ANSWER_PLACEHOLDER)) blockers.push("Skriv svaret till kommunen i meddelandet");
  if (draft.submission_type === "initial") {
    const types = attachments.map((a) => a.document_type);
    if (state.readiness.requiredDocuments.some((d) => !types.includes(d.type)) || !types.includes("power_of_attorney")) {
      blockers.push("Alla obligatoriska handlingar och fullmakten måste vara med");
    }
  }
  const size = attachments.reduce((sum, a) => sum + a.file_size_bytes, 0);
  if (m.max_attachment_size_mb && size > m.max_attachment_size_mb * 1_000_000) blockers.push(`Bilagorna är större än kommunens gräns på ${m.max_attachment_size_mb} MB`);
  if (draft.channel === "email" && !draft.recipient_email) blockers.push("Kommunens e-postadress saknas");
  return blockers;
}

async function begin(db: Db, user: User, draftId: string, channel: "email" | "manual") {
  assertInternal(user);
  return db.tx(async (q) => {
    const { draft, c } = await openDraft(q, user, draftId);
    // Dubbelklick eller omladdning: samma utkast har redan ett inskick.
    const existing = await q.one<{ id: string }>("select id from submissions where draft_id = $1 and status <> 'failed'", [draftId]);
    if (existing) return { duplicate: true as const, caseId: c.id };
    if (c.reviewer_id && c.reviewer_id !== user.id) throw conflict("Ta granskningen innan du skickar ansökan.");
    if ((draft.channel === "email") !== (channel === "email")) throw conflict("Kommunen tar inte emot ansökan på det här sättet.");
    const state = await loadCaseState(q, c.id);
    const blockers = await getSubmissionBlockers(q, state, draft);
    if (blockers.length > 0) throw new AppError("CASE_NOT_READY", blockers.join(". ") + ".", 422);

    const attempt = (await q.one<{ n: number }>("select count(*)::int + 1 as n from submissions where draft_id = $1", [draftId]))!.n;
    const submission = (await q.one<{ id: string }>(
      `insert into submissions (organization_id, case_id, draft_id, submission_type, channel, status, recipient_email, subject_snapshot, body_snapshot, approved_by, provider, idempotency_key)
       values ($1,$2,$3,$4,$5,'sending',$6,$7,$8,$9,$10,$11) returning id`,
      [c.organization_id, c.id, draft.id, draft.submission_type, draft.channel, draft.recipient_email, draft.subject, draft.body_text, user.id, channel === "email" ? "mock" : "manual", `${draft.id}:${attempt}`],
    ))!;
    const attachments = (await getAttachments(q, c.case_number, draft.id)).filter((a) => a.included);
    for (const [i, a] of attachments.entries()) {
      await q.rows("insert into submission_documents (submission_id, document_id, filename_snapshot, checksum_snapshot, version_snapshot, sort_order) values ($1,$2,$3,$4,$5,$6)",
        [submission.id, a.document_id, a.filename, a.checksum_sha256, a.version, i]);
    }
    await transitionCase(q, c, "submitting", actorOf(user), { title: "Ansökan godkändes för inskick" });
    await audit(q, actorOf(user), "submission.approve", { type: "submission", id: submission.id, organizationId: c.organization_id }, { attempt, channel: draft.channel });
    return { duplicate: false as const, caseId: c.id, submissionId: submission.id, draft, attachments, idempotencyKey: `${draft.id}:${attempt}` };
  });
}

/** Markerar inskicket som genomfört. Den enda vägen till status "Inskickat". */
async function complete(q: Q, submissionId: string, outcome: { status: "sent" | "manually_confirmed"; messageId?: string; receipt?: string }): Promise<void> {
  const s = (await q.one<{ case_id: string; organization_id: string; draft_id: string; submission_type: string; recipient_email: string | null; subject_snapshot: string; body_snapshot: string }>(
    "update submissions set status = $2, sent_at = now(), provider_message_id = $3, receipt_reference = $4, error_message = null where id = $1 and status in ('sending','uncertain') returning *",
    [submissionId, outcome.status, outcome.messageId ?? null, outcome.receipt ?? null]))!;
  const c = await getCaseRow(q, s.case_id);
  await q.rows("update submission_drafts set status = 'sent' where id = $1", [s.draft_id]);
  if (s.recipient_email) {
    await recordOutbound(q, { caseId: c.id, organizationId: c.organization_id, submissionId, audience: "municipality", to: s.recipient_email, subject: s.subject_snapshot, body: s.body_snapshot, messageId: outcome.messageId });
  }
  const supplement = s.submission_type === "supplementation";
  // Läses innan den nya övergången skrivs, så att ärendet kan gå tillbaka till det skede kommunen redan var i.
  const handled = await q.one("select 1 from case_events where case_id = $1 and new_status = 'under_municipal_review' limit 1", [c.id]);
  await transitionCase(q, c, "submitted", SYSTEM, {
    title: supplement ? "Kompletteringen skickades till kommunen" : "Ansökan skickades till kommunen",
    description: outcome.status === "sent" ? `Simulerat utskick till ${s.recipient_email}` : `Inskickat manuellt${outcome.receipt ? `, kvittens ${outcome.receipt}` : ""}`,
  });
  await q.rows("update cases set submitted_at = coalesce(submitted_at, now()), municipal_deadline = null where id = $1", [c.id]);
  await q.rows("update supplementation_requests set status = 'resolved', resolved_at = now() where case_id = $1 and status <> 'resolved'", [c.id]);
  await notifyCustomerTeam(q, c, { title: supplement ? "Kompletteringen är skickad" : "Ansökan är skickad", message: `${c.property_designation} är skickad till kommunen.`, url: `/cases/${c.id}` });
  if (supplement && handled) {
    await transitionCase(q, { ...c, status: "submitted" }, "under_municipal_review", SYSTEM, { title: "Kommunen fortsätter handläggningen" });
  } else if (c.municipal_case_number) {
    await transitionCase(q, { ...c, status: "submitted" }, "registered", SYSTEM, { title: "Kompletteringen hör till ett registrerat ärende", description: `Diarienummer ${c.municipal_case_number}` });
  }
}

async function fail(q: Q, submissionId: string, status: "failed" | "uncertain", error: string): Promise<void> {
  const s = (await q.one<{ case_id: string }>("update submissions set status = $2, error_message = $3 where id = $1 returning case_id", [submissionId, status, error]))!;
  const c = await getCaseRow(q, s.case_id);
  if (status === "failed") {
    await transitionCase(q, c, "ready_for_submission", SYSTEM, { title: "Utskicket misslyckades", description: `${error} Ansökan är inte skickad.` });
  } else {
    await addEvent(q, c, SYSTEM, { type: "submission", title: "Oklart om utskicket gick fram", description: error, visibility: "internal" });
  }
}

export async function approveAndSend(db: Db, user: User, draftId: string, options: { simulateFailure?: boolean } = {}): Promise<{ caseId: string; outcome: "sent" | "failed" | "uncertain" | "duplicate"; error?: string }> {
  const started = await begin(db, user, draftId, "email");
  if (started.duplicate) return { caseId: started.caseId, outcome: "duplicate" };
  const { draft, attachments, submissionId, caseId } = started;
  const c = await getCaseRow(db, caseId);
  const result = await mockEmailProvider({ fail: options.simulateFailure }).send({
    from: config.senderAddress, replyTo: replyAddress(c.case_number), to: draft.recipient_email!, subject: draft.subject, text: draft.body_text,
    attachments: attachments.map((a) => ({ filename: a.filename, size: a.file_size_bytes })), idempotencyKey: started.idempotencyKey,
  }).catch((error: unknown) => ({ status: "uncertain" as const, error: String(error) }));
  await db.tx((q) => result.status === "accepted" ? complete(q, submissionId, { status: "sent", messageId: result.messageId }) : fail(q, submissionId, result.status, result.error));
  return result.status === "accepted" ? { caseId, outcome: "sent" } : { caseId, outcome: result.status, error: result.error };
}

/** E-tjänst: granskaren har själv lämnat in paketet och registrerar kvittensen. */
export async function registerManualSubmission(db: Db, user: User, draftId: string, receipt: string): Promise<string> {
  if (receipt.trim().length < 3) throw new AppError("RECEIPT_REQUIRED", "Ange kvittensnumret från kommunens e-tjänst.", 422);
  const started = await begin(db, user, draftId, "manual");
  if (!started.duplicate) await db.tx((q) => complete(q, started.submissionId, { status: "manually_confirmed", receipt: receipt.trim() }));
  return started.caseId;
}

/** Avstämning när ett utskick avbröts eller saknar svar. En människa avgör om det gick fram. */
export async function reconcileSubmission(db: Db, user: User, caseId: string, wasSent: boolean): Promise<void> {
  assertInternal(user);
  await db.tx(async (q) => {
    const c = await getCaseFor(q, user, caseId);
    const s = await q.one<{ id: string }>("select id from submissions where case_id = $1 and status in ('sending','uncertain')", [caseId]);
    if (c.status !== "submitting" || !s) throw conflict("Det finns inget utskick att stämma av.");
    if (wasSent) await complete(q, s.id, { status: "sent" });
    else await fail(q, s.id, "failed", "Avstämt manuellt.");
    await audit(q, actorOf(user), "submission.reconcile", { type: "submission", id: s.id, organizationId: c.organization_id }, { wasSent });
    await syncCase(q, caseId);
  });
}
