import "server-only";
import { z } from "zod";
import type { Db } from "@/db/client";
import { PROJECT_TYPES, type ProjectType } from "@/domain/labels";
import { AppError, forbidden } from "@/lib/errors";
import { assertCanEdit, assertInternal, type User } from "@/lib/session";
import { getCaseFor } from "./case-state";
import { actorOf, addEvent, audit } from "./log";

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).transform((v) => v || null);

export const newCaseSchema = z.object({
  propertyDesignation: text(120).regex(/^\p{L}.*\s\S*\d+:\d+$/u, "Skriv beteckningen som Hovås 12:34."),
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
