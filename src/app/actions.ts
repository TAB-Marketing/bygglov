"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { getDb, resetDemo } from "@/db/client";
import { drawing } from "@/demo/drawings";
import { exampleDetails, exampleFilename } from "@/demo/examples";
import { MANUAL_KINDS } from "@/domain/email-parser";
import { DOCUMENT_TYPES, type DocumentType } from "@/domain/types";
import { assertDemoMode } from "@/lib/config";
import { sha256 } from "@/lib/crypto";
import { AppError, toPublicError } from "@/lib/errors";
import { assertInternal, requireUser, signInAs, signOut, type User } from "@/lib/session";
import type { Db } from "@/db/client";
import * as authorizations from "@/services/authorizations";
import * as cases from "@/services/cases";
import { getCaseFor, loadCaseState } from "@/services/case-state";
import * as documents from "@/services/documents";
import * as inbound from "@/services/inbound";
import * as preflight from "@/services/preflight";
import * as submissions from "@/services/submissions";
import * as supplementations from "@/services/supplementations";

export type ActionResult<T = null> = { ok: true; data: T } | { ok: false; error: string; code: string };

async function attempt<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    const { message, code } = toPublicError(error);
    return { ok: false, error: message, code };
  }
}
const withUser = <T>(fn: (db: Db, user: User) => Promise<T>) => attempt(async () => fn(await getDb(), await requireUser()));

const uuid = z.uuid();
const documentType = z.enum(DOCUMENT_TYPES);
const day = z.iso.date().nullable();

// Inloggning och demo

export async function signIn(form: FormData): Promise<void> {
  const internal = await signInAs(z.string().parse(form.get("email")));
  redirect(internal ? "/admin" : "/dashboard");
}
export async function logOut(): Promise<void> {
  await signOut();
  redirect("/login");
}
export async function resetDemoData() {
  return attempt(async () => { assertDemoMode(); await requireUser(); await resetDemo(); return null; });
}

/** Skapar en exempelritning med ärendets uppgifter, så att demon går att köra utan egna filer. */
export async function uploadMissingExamples(caseId: string) {
  return withUser(async (db, user) => {
    assertDemoMode();
    const c = await getCaseFor(db, user, uuid.parse(caseId));
    const { readiness } = await loadCaseState(db, c);
    const details = await exampleDetails(db, c);
    const missing = new Set(readiness.requiredDocuments.filter((r) => !r.present).map((r) => r.type));
    for (const type of missing) {
      const pdf = await drawing({ ...details, type, variant: "ok", version: 1 });
      const filename = exampleFilename(type, c.property_designation, "ok");
      await documents.uploadDocument(db, user, { caseId: c.id, type, filename, bytes: pdf.bytes });
    }
    return null;
  });
}

export async function uploadExample(input: { caseId: string; type: DocumentType; flawed?: boolean; replaces?: string; taskId?: string }) {
  return withUser(async (db, user) => {
    assertDemoMode();
    const c = await getCaseFor(db, user, uuid.parse(input.caseId));
    const type = documentType.parse(input.type);
    const variant = input.flawed && type === "site_plan" ? "no_north_arrow" as const : "ok" as const;
    const previous = input.replaces ? await documents.getDocumentFor(db, user, uuid.parse(input.replaces)) : null;
    const pdf = await drawing({ ...await exampleDetails(db, c), type, variant, version: (previous?.version ?? 0) + 1 });
    const filename = exampleFilename(type, c.property_designation, variant);
    await documents.uploadDocument(db, user, { caseId: c.id, type, filename, bytes: pdf.bytes, replaces: input.replaces, taskId: input.taskId });
    if (input.taskId) await reviewIfDone(db, user, c.id);
    return null;
  });
}

// Ärenden och handlingar

async function reviewIfDone(db: Db, user: User, caseId: string) {
  const runId = await preflight.reviewAfterTasks(db, user, caseId);
  if (runId) after(() => preflight.processPreflight(db, runId));
}

export const createCase = async (input: cases.NewCaseInput) => withUser((db, user) => cases.createCase(db, user, input));
export const updateCase = async (caseId: string, input: cases.NewCaseInput) => withUser((db, user) => cases.updateCase(db, user, uuid.parse(caseId), input));
export const withdrawCase = async (caseId: string, reason: string) => withUser(async (db, user) => { await cases.withdrawCase(db, user, uuid.parse(caseId), z.string().max(500).parse(reason)); return null; });
export const archiveCase = async (caseId: string) => withUser(async (db, user) => { await cases.archiveCase(db, user, uuid.parse(caseId)); return null; });
export const changeDocumentType = async (id: string, type: DocumentType) => withUser((db, user) => documents.changeDocumentType(db, user, uuid.parse(id), documentType.parse(type)));
export const deleteDocument = async (id: string) => withUser((db, user) => documents.deleteDocument(db, user, uuid.parse(id)));

export async function startPreflight(caseId: string) {
  return withUser(async (db, user) => {
    const runId = await preflight.startPreflight(db, user, uuid.parse(caseId));
    after(() => preflight.processPreflight(db, runId));
    return null;
  });
}

// Fullmakt

export const requestAuthorization = async (caseId: string) => withUser(async (db, user) => { await authorizations.requestAuthorization(db, user, uuid.parse(caseId)); return null; });
export const revokeAuthorization = async (caseId: string) => withUser(async (db, user) => { await authorizations.revokeAuthorization(db, user, uuid.parse(caseId)); return null; });
export const openSigningAsCustomer = async (caseId: string) => withUser((db, user) => authorizations.createDemoSigningLink(db, user, uuid.parse(caseId)));
export const answerSigning = async (token: string, answer: "sign" | "decline") =>
  attempt(async () => { await authorizations.answerSigningRequest(await getDb(), z.string().max(100).parse(token), z.enum(["sign", "decline"]).parse(answer)); return null; });

// Uppgifter och notiser

const taskChange = z.object({ status: z.enum(["open", "in_progress", "completed"]).optional(), assignedTo: uuid.nullable().optional(), comment: z.string().max(1000).optional() });
export const updateTask = async (taskId: string, change: z.input<typeof taskChange>) =>
  withUser(async (db, user) => {
    const caseId = await supplementations.updateTask(db, user, uuid.parse(taskId), taskChange.parse(change));
    if (change.status === "completed") await reviewIfDone(db, user, caseId);
    return null;
  });
export const markNotificationsRead = async (id?: string) => withUser(async (db, user) => {
  await db.rows("update notifications set read_at = now() where user_id = $1 and read_at is null and ($2::uuid is null or id = $2::uuid)", [user.id, id ? uuid.parse(id) : null]);
  return null;
});

// Intern granskning

export const assignReviewer = async (caseId: string) => withUser(async (db, user) => { await cases.assignReviewer(db, user, uuid.parse(caseId)); return null; });
export const addInternalNote = async (caseId: string, note: string) => withUser(async (db, user) => { await cases.addInternalNote(db, user, uuid.parse(caseId), z.string().parse(note)); return null; });
export const overrideResult = async (resultId: string, value: "passed" | "failed" | "not_applicable" | null, reason: string) =>
  withUser((db, user) => preflight.overrideResult(db, user, uuid.parse(resultId), z.enum(["passed", "failed", "not_applicable"]).nullable().parse(value), z.string().max(1000).parse(reason)));

const request = z.object({
  items: z.array(z.object({ title: z.string().trim().min(1).max(200), documentType: documentType.nullable() })).max(20),
  message: z.string().trim().max(4000), dueDate: day, priority: z.enum(["low", "normal", "high", "urgent"]),
});
export const requestFromCustomer = async (caseId: string, input: z.input<typeof request>) =>
  withUser(async (db, user) => { await supplementations.requestFromCustomer(db, user, uuid.parse(caseId), request.parse(input)); return null; });

export const saveDraft = async (draftId: string, input: { subject: string; body: string }) =>
  withUser((db, user) => submissions.saveDraft(db, user, uuid.parse(draftId), z.object({ subject: z.string().max(300), body: z.string().max(20_000) }).parse(input)));
export const setAttachmentIncluded = async (draftId: string, documentId: string, included: boolean) =>
  withUser((db, user) => submissions.setAttachmentIncluded(db, user, uuid.parse(draftId), uuid.parse(documentId), z.boolean().parse(included)));
export const approveAndSend = async (draftId: string, simulateFailure: boolean) =>
  withUser((db, user) => submissions.approveAndSend(db, user, uuid.parse(draftId), { simulateFailure: z.boolean().parse(simulateFailure) }));
export const registerManualSubmission = async (draftId: string, receipt: string) =>
  withUser((db, user) => submissions.registerManualSubmission(db, user, uuid.parse(draftId), z.string().max(100).parse(receipt)));
export const reconcileSubmission = async (caseId: string, wasSent: boolean) =>
  withUser(async (db, user) => { await submissions.reconcileSubmission(db, user, uuid.parse(caseId), z.boolean().parse(wasSent)); return null; });

// Kommunens mejl

const mail = z.object({ from: z.email("Ange en giltig avsändare."), to: z.email("Ange en giltig mottagare."), subject: z.string().max(300), body: z.string().trim().min(1, "Skriv ett meddelande.").max(20_000) });
export type SimulationResult = inbound.InboundResult & { caseLabel: string | null; statusAfter: string | null; tasks: string[] };
export async function simulateInbound(input: z.input<typeof mail>): Promise<ActionResult<SimulationResult>> {
  return withUser(async (db, user) => {
    assertInternal(user);
    assertDemoMode();
    const parsed = mail.safeParse(input);
    if (!parsed.success) throw new AppError("INVALID", parsed.error.issues[0]!.message, 422);
    const v = parsed.data;
    // Samma innehåll ger samma meddelande-id, så att ett omskick beter sig som en dubblett från leverantören.
    const messageId = `<sim-${sha256(JSON.stringify([v.from, v.to, v.subject, v.body])).slice(0, 32)}@simulator.example>`;
    const result = await inbound.processInbound(db, { messageId, ...v });
    const c = result.caseId ? await db.one<{ label: string; status: string }>("select property_designation || ' · ' || case_number as label, status from cases where id = $1", [result.caseId]) : undefined;
    const tasks = await db.rows<{ title: string }>("select t.title from tasks t join supplementation_requests r on r.id = t.supplementation_request_id where r.source_email_id = $1 order by t.deduplication_key", [result.emailId]);
    return { ...result, caseLabel: c?.label ?? null, statusAfter: c?.status ?? null, tasks: tasks.map((t) => t.title) };
  });
}
const interpretation = z.object({
  municipalCaseNumber: z.string().max(40).nullable(), deadline: day, kind: z.enum(MANUAL_KINDS).optional(), decisionDate: day.optional(),
  items: z.array(z.object({ title: z.string().trim().min(1).max(200), documentType: documentType.nullable() })).max(20).optional(),
});
export const approveInterpretation = async (emailId: string, edits: z.input<typeof interpretation>) =>
  withUser((db, user) => inbound.approveInterpretation(db, user, uuid.parse(emailId), interpretation.parse(edits)));
export const linkEmail = async (emailId: string, caseId: string) => withUser(async (db, user) => { await inbound.linkEmail(db, user, uuid.parse(emailId), uuid.parse(caseId)); return null; });
export const dismissEmail = async (emailId: string) => withUser(async (db, user) => { await inbound.dismissEmail(db, user, uuid.parse(emailId)); return null; });

/** Byt perspektiv i demon utan att tappa bort ärendet. Ingen fri returadress eller kontoadress från klienten. */
export async function switchDemoCase(caseId: string) {
  assertDemoMode();
  const user = await requireUser();
  const db = await getDb();
  const c = await getCaseFor(db, user, uuid.parse(caseId));
  if (user.isInternal) {
    const owner = await db.one<{ email: string }>(
      "select p.email from organization_members m join profiles p on p.id=m.user_id where m.organization_id=$1 and m.role='owner' order by m.created_at limit 1", [c.organization_id]);
    if (!owner) redirect("/login");
    await signInAs(owner.email);
    redirect(`/cases/${c.id}${["supplementation_required", "customer_action_required"].includes(c.status) ? "?flik=handlingar" : ""}`);
  }
  if (user.role === "viewer") redirect(`/cases/${c.id}`);
  await signInAs("lina@byggflode.example");
  redirect(`/admin/reviews/${c.id}`);
}
