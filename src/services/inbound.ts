import "server-only";
import type { Db, Q } from "@/db/client";
import type { DocumentType } from "@/domain/types";
import { domainOf, matchCase, type MatchCandidate, type MatchMethod } from "@/domain/email-matching";
import { type ManualKind, type MunicipalEvent, PARSER_VERSION, parseMunicipalEmail, type ParsedEmail } from "@/domain/email-parser";
import { canTransition, isWithMunicipality } from "@/domain/state-machine";
import { toDay, today } from "@/lib/dates";
import { AppError, conflict } from "@/lib/errors";
import { assertInternal, type User } from "@/lib/session";
import { decisionPdf } from "@/demo/drawings";
import { getCaseFor, getCaseRow, transitionCase, type CaseRow } from "./case-state";
import { storeDocument } from "./documents";
import { actorOf, addEvent, audit, notifyCustomerTeam, notifyInternal, type Actor } from "./log";
import { createSupplementation } from "./supplementations";

const MUNICIPALITY: Actor = { type: "municipality", id: null };
export const isDecision = (p: ParsedEmail) => p.events.includes("decision_approved") || p.events.includes("decision_rejected");

export type InboundResult = {
  emailId: string; duplicate: boolean; status: string; caseId: string | null; method: MatchMethod | null; parsed: ParsedEmail; reviewReasons: string[];
};

/**
 * Tar emot ett mejl från en kommun. Simulatorn och en framtida webhook använder samma funktion.
 * Allt som är osäkert stannar hos en intern granskare. Beslut stannar där alltid.
 */
export async function processInbound(db: Db, mail: { messageId: string; inReplyTo?: string | null; from: string; to: string; subject: string; body: string }): Promise<InboundResult> {
  const parsed = parseMunicipalEmail(mail);
  return db.tx(async (q) => {
    const seen = await q.one<{ id: string; status: string; case_id: string | null; matching_method: MatchMethod | null }>("select * from email_messages where provider_message_id = $1", [mail.messageId]);
    if (seen) return { emailId: seen.id, duplicate: true, status: seen.status, caseId: seen.case_id, method: seen.matching_method, parsed, reviewReasons: [] };

    const candidates = await q.rows<MatchCandidate>(
      "select c.id, c.case_number, c.municipal_case_number, c.property_designation, m.building_permit_email as municipality_email from cases c join municipalities m on m.id = c.municipality_id");
    const parent = mail.inReplyTo ? await q.one<{ case_id: string | null }>("select case_id from email_messages where provider_message_id = $1 and direction = 'outbound'", [mail.inReplyTo]) : undefined;
    const match = matchCase({ sender: mail.from, recipient: mail.to, inReplyToCaseId: parent?.case_id ?? null }, parsed, candidates);
    const c = match.caseId ? await getCaseRow(q, match.caseId) : null;
    const municipalityEmail = c && candidates.find((x) => x.id === c.id)!.municipality_email;
    const trusted = Boolean(c && domainOf(mail.from) && domainOf(mail.from) === domainOf(municipalityEmail));

    const reasons = c ? reviewReasons(c, parsed, trusted) : [match.conflict ? "Uppgifterna i mejlet pekar på olika ärenden." : "Mejlet kunde inte kopplas till ett ärende."];
    const status = !c ? "unmatched" : reasons.length > 0 ? "pending_review" : "processed";
    const email = (await q.one<{ id: string }>(
      `insert into email_messages (organization_id, case_id, direction, audience, provider, provider_message_id, in_reply_to, sender_email, recipient_email, subject, body_text, status, matching_method, sender_trusted)
       values ($1,$2,'inbound','municipality','mock',$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
      [c?.organization_id ?? null, c?.id ?? null, mail.messageId, mail.inReplyTo ?? null, mail.from, mail.to, mail.subject, mail.body, status, match.method, c ? trusted : null],
    ))!;
    await q.rows("insert into email_parse_results (email_message_id, parser_version, classification, result, review_reasons, processing_status) values ($1,$2,$3,$4,$5,$6)",
      [email.id, PARSER_VERSION, parsed.classification, JSON.stringify(parsed), JSON.stringify(reasons), status === "processed" ? "applied" : "pending"]);

    if (c && status === "processed") await apply(q, c, parsed, email.id, MUNICIPALITY);
    else {
      const decision = isDecision(parsed);
      if (c) await addEvent(q, c, MUNICIPALITY, { type: "email", title: decision ? "Beslut från kommunen väntar på verifiering" : "Kommunmejl väntar på manuell kontroll", description: parsed.summary, visibility: "internal" });
      await notifyInternal(q, c?.id ?? null, {
        title: decision ? "Beslut att verifiera" : "Mejl kräver manuell kontroll", message: c ? `${c.property_designation}: ${reasons[0]}` : reasons[0]!, url: `/admin/inbox?mejl=${email.id}`,
      });
    }
    return { emailId: email.id, duplicate: false, status, caseId: c?.id ?? null, method: match.method, parsed, reviewReasons: reasons };
  });
}

function reviewReasons(c: CaseRow, p: ParsedEmail, trusted: boolean): string[] {
  const reasons: string[] = [];
  if (!trusted) reasons.push("Avsändarens domän är inte kommunens registrerade adress.");
  if (isDecision(p)) reasons.push("Beslut ska alltid verifieras av en människa.");
  if (p.events.length === 0) reasons.push("Innehållet kunde inte tolkas säkert.");
  if (p.municipalCaseNumber && c.municipal_case_number && p.municipalCaseNumber !== c.municipal_case_number.toUpperCase()) {
    reasons.push(`Diarienumret ${p.municipalCaseNumber} skiljer sig från det registrerade ${c.municipal_case_number}.`);
  }
  if (p.events.includes("supplementation_request")) {
    if (p.requiredActions.length === 0) reasons.push("Det framgår inte vilka handlingar kommunen vill ha.");
    if (p.deadlineAmbiguous) reasons.push("Tidsfristen är otydlig.");
  }
  if (!isWithMunicipality(c)) reasons.push("Ärendet är inte hos kommunen just nu.");
  return reasons;
}

const NOTIFIED: MunicipalEvent[] = ["supplementation_request", "registration", "processing_started", "decision_approved", "decision_rejected"];

/** Genomför det mejlet innebär. Diarienumret sparas alltid först, även när mejlet också kräver komplettering. */
async function apply(q: Q, start: CaseRow, p: ParsedEmail, emailId: string, actor: Actor): Promise<void> {
  let c = start;
  const move = async (to: CaseRow["status"], by: Actor, event: { title: string; description?: string }) => {
    await transitionCase(q, c, to, by, event);
    // Ett utkast till komplettering gäller inte längre när kommunen har begärt mer eller beslutat.
    await q.rows("update submission_drafts set status = 'invalidated' where case_id = $1 and status = 'draft'", [c.id]);
    c = { ...c, status: to };
  };
  if (p.municipalCaseNumber && p.municipalCaseNumber !== c.municipal_case_number) {
    await q.rows("update cases set municipal_case_number = $2, registered_at = coalesce(registered_at, now()) where id = $1", [c.id, p.municipalCaseNumber]);
    c = { ...c, municipal_case_number: p.municipalCaseNumber };
    const title = `Diarienummer ${p.municipalCaseNumber} registrerades`;
    if (canTransition(c.status, "registered", "system")) await move("registered", MUNICIPALITY, { title });
    else await addEvent(q, c, MUNICIPALITY, { type: "email", title });
  }
  if (p.events.includes("acknowledgment")) await addEvent(q, c, MUNICIPALITY, { type: "email", title: "Kommunen bekräftade att ansökan är mottagen" });
  if (p.events.includes("fee_notice")) await addEvent(q, c, MUNICIPALITY, { type: "email", title: "Kommunen informerade om en avgift" });
  if (p.events.includes("fee_notice") && !p.events.some((e) => NOTIFIED.includes(e))) {
    await notifyCustomerTeam(q, c, { title: "Avgift från kommunen", message: `${c.property_designation}: läs kommunens mejl om avgiften.`, url: `/cases/${c.id}?flik=kommunikation&mejl=${emailId}` });
  }
  if (p.events.includes("processing_started") && canTransition(c.status, "under_municipal_review", "system")) {
    await move("under_municipal_review", MUNICIPALITY, { title: "Kommunen har börjat handlägga ansökan" });
  }
  if (p.events.includes("supplementation_request")) {
    const items = p.requiredActions.length > 0 ? p.requiredActions : [{ title: "Komplettera enligt kommunens meddelande", description: p.summary, documentType: null }];
    const title = items.length === 1 ? "Kommunen begär en komplettering" : `Kommunen begär ${items.length} kompletteringar`;
    const description = p.deadline ? `Senast ${p.deadline}` : "Ingen tidsfrist angavs";
    if (c.status === "supplementation_required") await addEvent(q, c, MUNICIPALITY, { type: "email", title, description });
    else await move("supplementation_required", MUNICIPALITY, { title, description });
    // Vid flera rundor gäller den tidigaste fristen för ärendet. Varje uppgift behåller sin egen.
    await q.rows("update cases set municipal_deadline = least(municipal_deadline, $2::date) where id = $1", [c.id, p.deadline]);
    await createSupplementation(q, c, { source: "municipality", description: p.summary, deadline: p.deadline, items, priority: "high", emailId });
    await notifyCustomerTeam(q, c, { title: "Kommunen begär komplettering", message: `${c.property_designation}: ${items.map((i) => i.title).join(", ")}`, url: `/cases/${c.id}?flik=handlingar` });
  } else if (p.events.includes("registration") || p.events.includes("processing_started")) {
    await notifyCustomerTeam(q, c, { title: "Nytt från kommunen", message: `${c.property_designation}: ${p.summary}`, url: `/cases/${c.id}` });
  }
  if (isDecision(p)) {
    const approved = p.events.includes("decision_approved");
    const label = approved ? "Bygglovet är beviljat" : "Ansökan fick avslag";
    const decided = p.decisionDate ?? today();
    await move(approved ? "approved" : "rejected", actor, { title: label, description: `Beslutsdatum ${decided}. Beslutet är verifierat av Byggflöde.` });
    await q.rows("update cases set decision_type = $2, decision_date = $3, municipal_deadline = null where id = $1", [c.id, approved ? "approved" : "rejected", decided]);
    await q.rows("update supplementation_requests set status = 'resolved', resolved_at = now() where case_id = $1 and status <> 'resolved'", [c.id]);
    await q.rows("update tasks set status = 'cancelled' where case_id = $1 and status in ('open','in_progress')", [c.id]);
    const pdf = await decisionPdf({ approved, property: c.property_designation, municipalNumber: c.municipal_case_number ?? "–", caseNumber: c.case_number, date: decided });
    await storeDocument(q, { organizationId: c.organization_id, caseId: c.id, type: "municipal_decision", filename: `beslut_${c.case_number}.pdf`, bytes: pdf.bytes, text: pdf.text, mimeType: "application/pdf", source: "municipality", uploadedBy: null, reviewStatus: "passed" });
    if (approved) await addEvent(q, c, MUNICIPALITY, { type: "email", title: "Startbesked krävs innan bygget får börja", description: "Ett beviljat bygglov är inte ett startbesked." });
    await notifyCustomerTeam(q, c, { title: label, message: c.property_designation, url: `/cases/${c.id}` });
  }
}

const MANUAL_SUMMARY: Record<ManualKind, string> = {
  supplementation_request: "Kommunen begär komplettering.", deadline_extension: "Kommunen har gett en ny tidsfrist.", registration: "Kommunen har registrerat ansökan.",
  processing_started: "Kommunen har börjat handlägga ansökan.", acknowledgment: "Kommunen bekräftar att ansökan är mottagen.", decision_approved: "Kommunen har beviljat bygglov.",
  decision_rejected: "Kommunen har avslagit eller avvisat ansökan.", fee_notice: "Kommunen informerar om en avgift.", information: "Meddelande från kommunen.",
};

type PendingEmail = { id: string; created_at: Date; case_id: string | null; status: string; organization_id: string | null; result: ParsedEmail };
async function pendingEmail(q: Q, user: User, emailId: string): Promise<PendingEmail> {
  assertInternal(user);
  const email = await q.one<PendingEmail>("select e.*, r.result from email_messages e join email_parse_results r on r.email_message_id = e.id where e.id = $1", [emailId]);
  if (!email) throw new AppError("NOT_FOUND", "Mejlet finns inte.", 404);
  if (email.status !== "pending_review" && email.status !== "unmatched") throw conflict("Mejlet är redan hanterat.");
  return email;
}

export type InterpretationEdits = {
  municipalCaseNumber: string | null; deadline: string | null;
  /** Utelämnas när tolkningen redan stämmer. */
  kind?: ManualKind; decisionDate?: string | null; items?: { title: string; documentType: DocumentType | null }[];
};

/** Kommunens fråga om tidsfrist gäller alla öppna uppgifter som kommunen har begärt. */
async function extendDeadline(q: Q, c: CaseRow, deadline: string): Promise<void> {
  await q.rows("update cases set municipal_deadline = $2 where id = $1", [c.id, deadline]);
  await q.rows("update supplementation_requests set deadline = $2 where case_id = $1 and source = 'municipality' and status <> 'resolved'", [c.id, deadline]);
  await q.rows("update tasks set due_date = $2 where case_id = $1 and status in ('open','in_progress') and supplementation_request_id in (select id from supplementation_requests where case_id = $1 and source = 'municipality')", [c.id, deadline]);
  await addEvent(q, c, MUNICIPALITY, { type: "email", title: `Ny tidsfrist från kommunen: ${deadline}` });
  await notifyCustomerTeam(q, c, { title: "Ny tidsfrist från kommunen", message: `${c.property_designation}: senast ${deadline}`, url: `/cases/${c.id}?flik=handlingar` });
}

/** En granskare godkänner tolkningen eller anger själv vad mejlet innebär. */
export async function approveInterpretation(db: Db, user: User, emailId: string, edits: InterpretationEdits): Promise<string> {
  return db.tx(async (q) => {
    const email = await pendingEmail(q, user, emailId);
    if (!email.case_id) throw conflict("Koppla mejlet till ett ärende först.");
    const c = await getCaseFor(q, user, email.case_id);
    const { kind } = edits;
    const parsed: ParsedEmail = { ...email.result, municipalCaseNumber: edits.municipalCaseNumber?.trim().toUpperCase() || null, deadline: edits.deadline || null };
    if (kind) {
      // Granskarens val ersätter tolkningen, men sidouppgifter som en avgift i samma mejl får följa med.
      const side = email.result.events.filter((e) => e === "registration" || e === "fee_notice" || e === "acknowledgment");
      const manual = kind === "information" || kind === "deadline_extension";
      parsed.events = manual ? [] : [...new Set([kind, ...side])];
      parsed.classification = kind;
      parsed.requiredActions = kind === "supplementation_request" ? (edits.items ?? []).map((i) => ({ ...i, description: `Kommunen efterfrågar: ${i.title}.` })) : [];
      if (kind !== email.result.classification) parsed.summary = MANUAL_SUMMARY[kind];
      if (kind === "supplementation_request" && parsed.requiredActions.length === 0) throw new AppError("NO_ITEMS", "Ange minst en sak som kommunen vill ha.", 422);
      if (kind === "registration" && !parsed.municipalCaseNumber) throw new AppError("NUMBER_REQUIRED", "Ange diarienumret.", 422);
      if (kind === "deadline_extension" && !parsed.deadline) throw new AppError("DEADLINE_REQUIRED", "Ange den nya tidsfristen.", 422);
    }
    if (parsed.events.length === 0 && !kind) throw new AppError("KIND_REQUIRED", "Välj vad mejlet innebär.", 422);
    // En faktura eller ett svar kan komma efter beslutet. Sådant ändrar inte ärendets status.
    const passive = parsed.classification === "information" || (parsed.events.length > 0 && parsed.events.every((e) => e === "fee_notice" || e === "acknowledgment"));
    if (!passive && !isWithMunicipality(c)) throw conflict("Ärendet är inte hos kommunen just nu, så bara information och avgifter kan registreras.");
    if (isDecision(parsed)) {
      parsed.decisionDate = edits.decisionDate || email.result.decisionDate || toDay(email.created_at);
      if (parsed.decisionDate > today()) throw new AppError("INVALID_DATE", "Beslutsdatumet kan inte ligga i framtiden.", 422);
    }
    if (parsed.classification === "information") {
      await addEvent(q, c, MUNICIPALITY, { type: "email", title: "Meddelande från kommunen" });
      await notifyCustomerTeam(q, c, { title: "Meddelande från kommunen", message: c.property_designation, url: `/cases/${c.id}?flik=kommunikation&mejl=${emailId}` });
    } else {
      await apply(q, c, parsed, emailId, actorOf(user));
      if (parsed.classification === "deadline_extension") await extendDeadline(q, c, parsed.deadline!);
    }
    await q.rows("update email_messages set status = 'processed' where id = $1", [emailId]);
    await q.rows("update email_parse_results set processing_status = 'applied', classification = $4, result = $2, reviewed_by = $3, reviewed_at = now() where email_message_id = $1", [emailId, JSON.stringify(parsed), user.id, parsed.classification]);
    await audit(q, actorOf(user), "email.approve", { type: "email", id: emailId, organizationId: c.organization_id }, { classification: parsed.classification });
    return c.id;
  });
}

export async function linkEmail(db: Db, user: User, emailId: string, caseId: string): Promise<void> {
  await db.tx(async (q) => {
    await pendingEmail(q, user, emailId);
    const c = await getCaseFor(q, user, caseId);
    await q.rows("update email_messages set case_id = $2, organization_id = $3, matching_method = 'manual', status = 'pending_review' where id = $1", [emailId, c.id, c.organization_id]);
    await q.rows("update email_parse_results set review_reasons = $2 where email_message_id = $1", [emailId, JSON.stringify(["Mejlet är kopplat för hand. Kontrollera tolkningen."])]);
    await addEvent(q, c, actorOf(user), { type: "email", title: "Kommunmejl kopplades till ärendet", visibility: "internal" });
    await audit(q, actorOf(user), "email.link", { type: "email", id: emailId, organizationId: c.organization_id }, { caseId });
  });
}

export async function dismissEmail(db: Db, user: User, emailId: string): Promise<void> {
  await db.tx(async (q) => {
    const email = await pendingEmail(q, user, emailId);
    await q.rows("update email_messages set status = 'dismissed' where id = $1", [emailId]);
    await q.rows("update email_parse_results set processing_status = 'rejected', reviewed_by = $2, reviewed_at = now() where email_message_id = $1", [emailId, user.id]);
    await audit(q, actorOf(user), "email.dismiss", { type: "email", id: emailId, organizationId: email.organization_id });
  });
}
