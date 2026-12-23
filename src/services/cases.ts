import "server-only";
import { z } from "zod";
import type { Db } from "@/db/client";
import { PROJECT_TYPES, type ProjectType } from "@/domain/labels";
import { AppError, conflict, forbidden } from "@/lib/errors";
import { assertCanEdit, assertInternal, type User } from "@/lib/session";
import { canEditDocuments, isWithMunicipality } from "@/domain/state-machine";
import { invalidateAuthorization } from "./authorizations";
import { getCaseFor, syncCase, transitionCase, type CaseRow } from "./case-state";
import { recordOutbound } from "./emails";
import { actorOf, addEvent, audit, notifyCustomerTeam, notifyInternal } from "./log";

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).transform((v) => v || null);

export const newCaseSchema = z.object({
  propertyDesignation: text(120).regex(/^\p{L}.*\s(?:\S*\d+|S|GA):\d+$/u, "Skriv beteckningen som Hovås 12:34."),
  propertyAddress: optional(200),
  postalCode: text(6).regex(/^(\d{3} ?\d{2})?$/, "Skriv postnumret med fem siffror.").transform((v) => v || null),
  city: optional(100),
  municipalityId: z.uuid("Välj kommun."),
  title: text(120).min(2, "Ange ett projektnamn."),
  projectType: z.enum(Object.keys(PROJECT_TYPES) as [ProjectType, ...ProjectType[]], "Välj typ av åtgärd."),
  houseModel: optional(120),
  description: optional(2000),
  externalReference: optional(60),
  assignedTo: z.uuid("Välj ansvarig."),
  firstName: text(80).min(1, "Ange förnamn."),
  lastName: text(80).min(1, "Ange efternamn."),
  email: z.email("Skriv en giltig e-postadress."),
  phone: optional(30),
});
export type NewCaseInput = z.input<typeof newCaseSchema>;

export async function createCase(db: Db, user: User, input: NewCaseInput): Promise<{ id: string; caseNumber: string }> {
  assertCanEdit(user);
  const organizationId = user.organizationId;
  if (!organizationId) throw forbidden();
  const parsed = newCaseSchema.safeParse(input);
  if (!parsed.success) throw new AppError("INVALID", parsed.error.issues[0]?.message ?? "Kontrollera uppgifterna.", 422);
  const v = parsed.data;
  return db.tx(async (q) => {
    if (!await q.one("select 1 from municipalities where id = $1", [v.municipalityId])) throw new AppError("INVALID", "Välj kommun.", 422);
    if (!await q.one("select 1 from organization_members where user_id = $1 and organization_id = $2", [v.assignedTo, organizationId])) throw new AppError("INVALID", "Ansvarig måste tillhöra företaget.", 422);
    const customer = (await q.one<{ id: string }>("insert into customers (organization_id, first_name, last_name, email, phone) values ($1,$2,$3,$4,$5) returning id",
      [organizationId, v.firstName, v.lastName, v.email, v.phone]))!;
    const c = (await q.one<{ id: string; case_number: string; organization_id: string }>(
      `insert into cases (organization_id, case_number, external_reference, title, property_designation, property_address, postal_code, city, municipality_id, customer_id, assigned_to, created_by, project_type, house_model, description)
       values ($1, next_case_number(), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id, case_number, organization_id`,
      [organizationId, v.externalReference, v.title, v.propertyDesignation, v.propertyAddress, v.postalCode, v.city, v.municipalityId, customer.id, v.assignedTo, user.id, v.projectType, v.houseModel, v.description]))!;
    await addEvent(q, c, actorOf(user), { type: "created", title: "Ärendet skapades" });
    await audit(q, actorOf(user), "case.create", { type: "case", id: c.id, organizationId });
    return { id: c.id, caseNumber: c.case_number };
  });
}

/** Uppgifter som ansökan och fullmakten bygger på låses när ansökan är inskickad. Resten går alltid att rätta. */
export const isApplicationLocked = (c: Pick<CaseRow, "status" | "submitted_at">) => c.submitted_at !== null || !canEditDocuments(c.status);

export async function updateCase(db: Db, user: User, caseId: string, input: NewCaseInput): Promise<{ authorizationRevoked: boolean }> {
  assertCanEdit(user);
  return db.tx(async (q) => {
    const c = await getCaseFor(q, user, caseId);
    if (c.status === "submitting" || c.status === "archived") throw conflict("Ärendet kan inte ändras just nu.");
    const customer = (await q.one<{ first_name: string; last_name: string; email: string }>("select * from customers where id = $1", [c.customer_id]))!;
    const locked = isApplicationLocked(c);
    const parsed = newCaseSchema.safeParse(locked ? {
      ...input, propertyDesignation: c.property_designation, propertyAddress: c.property_address ?? "", postalCode: c.postal_code ?? "", city: c.city ?? "",
      municipalityId: c.municipality_id, projectType: c.project_type as ProjectType, firstName: customer.first_name, lastName: customer.last_name,
    } : input);
    if (!parsed.success) throw new AppError("INVALID", parsed.error.issues[0]?.message ?? "Kontrollera uppgifterna.", 422);
    const v = parsed.data;
    if (!await q.one("select 1 from municipalities where id = $1", [v.municipalityId])) throw new AppError("INVALID", "Välj kommun.", 422);
    if (!await q.one("select 1 from organization_members where user_id = $1 and organization_id = $2", [v.assignedTo, c.organization_id])) throw new AppError("INVALID", "Ansvarig måste tillhöra företaget.", 422);

    const signedFacts = v.propertyDesignation !== c.property_designation || v.projectType !== c.project_type || v.firstName !== customer.first_name || v.lastName !== customer.last_name;
    const reviewedFacts = v.propertyDesignation !== c.property_designation || v.projectType !== c.project_type || v.municipalityId !== c.municipality_id;
    if (reviewedFacts && await q.one("select 1 from preflight_runs where case_id = $1 and status in ('queued','processing') and created_at > now() - interval '2 minutes'", [c.id])) {
      throw conflict("Granskning pågår. Vänta tills den är klar och försök igen.");
    }
    await q.rows(
      `update cases set property_designation = $2, property_address = $3, postal_code = $4, city = $5, municipality_id = $6, title = $7, project_type = $8, house_model = $9,
         description = $10, external_reference = $11, assigned_to = $12, revision = revision + 1 where id = $1`,
      [c.id, v.propertyDesignation, v.propertyAddress, v.postalCode, v.city, v.municipalityId, v.title, v.projectType, v.houseModel, v.description, v.externalReference, v.assignedTo]);
    await q.rows("update customers set first_name = $2, last_name = $3, email = $4, phone = $5 where id = $1", [c.customer_id, v.firstName, v.lastName, v.email, v.phone]);

    // Fullmakten gäller uppgifterna som slutkunden såg. Ändras de behövs en ny. En ny e-postadress gör bara den utskickade länken ogiltig.
    const authorizationRevoked = signedFacts ? await invalidateAuthorization(q, c.id, ["pending", "signed"]) : v.email !== customer.email ? await invalidateAuthorization(q, c.id, ["pending"]) : false;
    if (reviewedFacts) await q.rows("update preflight_runs set status = 'stale' where case_id = $1 and status = 'completed'", [c.id]);
    // Brevet och mottagaren i utkastet bygger på de gamla uppgifterna.
    if (signedFacts || reviewedFacts) await q.rows("update submission_drafts set status = 'invalidated' where case_id = $1 and status = 'draft'", [c.id]);
    await addEvent(q, c, actorOf(user), { type: "case", title: "Ärendets uppgifter ändrades", description: authorizationRevoked ? "Fullmakten behöver skickas på nytt." : null });
    await audit(q, actorOf(user), "case.update", { type: "case", id: c.id, organizationId: c.organization_id }, { authorizationRevoked, reviewedFacts });
    await syncCase(q, c.id);
    return { authorizationRevoked };
  });
}

export async function withdrawCase(db: Db, user: User, caseId: string, reason: string): Promise<void> {
  assertCanEdit(user);
  await db.tx(async (q) => {
    const c = await getCaseFor(q, user, caseId);
    const submitted = isWithMunicipality(c);
    await transitionCase(q, c, "withdrawn", actorOf(user), { title: submitted ? "Ansökan återkallades" : "Ärendet avslutades", description: reason.trim() || undefined });
    await q.rows("update cases set decision_type = 'withdrawn', municipal_deadline = null where id = $1", [c.id]);
    await q.rows("update tasks set status = 'cancelled' where case_id = $1 and status in ('open','in_progress')", [c.id]);
    await q.rows("update supplementation_requests set status = 'resolved', resolved_at = now() where case_id = $1 and status <> 'resolved'", [c.id]);
    await q.rows("update submission_drafts set status = 'invalidated' where case_id = $1 and status = 'draft'", [c.id]);
    await invalidateAuthorization(q, c.id, ["pending"]);
    await audit(q, actorOf(user), "case.withdraw", { type: "case", id: c.id, organizationId: c.organization_id }, { submitted });
    if (!submitted) return;
    const m = (await q.one<{ name: string; submission_method: string; building_permit_email: string | null }>("select * from municipalities where id = $1", [c.municipality_id]))!;
    const byEmail = m.submission_method === "email" && m.building_permit_email;
    if (byEmail) {
      const organization = (await q.one<{ name: string }>("select name from organizations where id = $1", [c.organization_id]))!;
      const reference = c.municipal_case_number ? `, ert diarienummer ${c.municipal_case_number}` : "";
      await recordOutbound(q, {
        caseId: c.id, organizationId: c.organization_id, audience: "municipality", to: m.building_permit_email!, subject: `Återkallelse av ansökan – ${c.municipal_case_number ?? c.case_number} – ${c.property_designation}`,
        body: `Hej,\n\nVi återkallar härmed ansökan om bygglov på fastigheten ${c.property_designation}${reference}.\n\nVi tar gärna emot en bekräftelse på att ärendet är avslutat.\n\nVår referens är ${c.case_number}.\n\nMed vänliga hälsningar\n${organization.name}`,
      });
    }
    await notifyInternal(q, c.id, { title: "Ansökan återkallad", message: byEmail ? `${c.property_designation}: kommunen har fått ett mejl.` : `${c.property_designation}: återkalla ansökan i kommunens e-tjänst.`, url: `/admin/reviews/${c.id}?flik=historik` });
    await notifyCustomerTeam(q, c, { title: "Ansökan är återkallad", message: c.property_designation, url: `/cases/${c.id}` }, user.id);
  });
}

export async function archiveCase(db: Db, user: User, caseId: string): Promise<void> {
  assertCanEdit(user);
  await db.tx(async (q) => {
    await transitionCase(q, await getCaseFor(q, user, caseId), "archived", actorOf(user), { title: "Ärendet arkiverades" });
  });
}

export async function assignReviewer(db: Db, user: User, caseId: string): Promise<void> {
  assertInternal(user);
  await db.tx(async (q) => {
    const c = await getCaseFor(q, user, caseId);
    await q.rows("update cases set reviewer_id = $2 where id = $1", [caseId, user.id]);
    await addEvent(q, c, actorOf(user), { type: "review", title: `${user.name} tog granskningen`, visibility: "internal" });
  });
}

export async function addInternalNote(db: Db, user: User, caseId: string, note: string): Promise<void> {
  assertInternal(user);
  if (!note.trim()) throw new AppError("EMPTY", "Skriv en anteckning.", 422);
  const c = await getCaseFor(db, user, caseId);
  await addEvent(db, c, actorOf(user), { type: "note", title: "Intern anteckning", description: note.trim().slice(0, 2000), visibility: "internal" });
}
