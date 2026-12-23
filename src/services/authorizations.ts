import "server-only";
import type { Db, Q } from "@/db/client";
import { PROJECT_TYPES, type ProjectType } from "@/domain/labels";
import { CLOSED } from "@/domain/state-machine";
import { config } from "@/lib/config";
import { randomToken, sha256 } from "@/lib/crypto";
import { formatDate } from "@/lib/dates";
import { AppError, conflict } from "@/lib/errors";
import { assertCanEdit, type User } from "@/lib/session";
import { authorizationPdf } from "@/demo/drawings";
import { AUTHORIZATION_STATUS, getCaseFor, syncCase, type AuthorizationRow, type CaseRow } from "./case-state";
import { storeDocument } from "./documents";
import { recordOutbound } from "./emails";
import { actorOf, addEvent, audit, notifyCustomerTeam } from "./log";

export const AUTHORIZATION_SCOPE = "Lämna in bygglovsansökan, komplettera handlingar och ta emot kommunens skrivelser och beslut i ärendet.";

export const authorizationText = (input: { customer: string; organization: string; property: string; projectType: string }) =>
  `Jag, ${input.customer}, ger ${input.organization} fullmakt att företräda mig gentemot kommunens byggnadsnämnd i ärendet om ${PROJECT_TYPES[input.projectType as ProjectType]?.phrase ?? "bygglov"} på fastigheten ${input.property}.

Fullmakten omfattar att lämna in ansökan, komplettera handlingar samt ta emot skrivelser och beslut. Den omfattar inte rätt att överklaga beslut eller att ingå avtal om betalning i mitt namn.

Fullmakten gäller i tolv månader från undertecknandet och kan återkallas när som helst.`;

async function details(q: Q, c: CaseRow) {
  const customer = await q.one<{ first_name: string; last_name: string; email: string }>("select * from customers where id = $1", [c.customer_id]);
  const organization = await q.one<{ name: string }>("select name from organizations where id = $1", [c.organization_id]);
  return { customer: customer!, name: `${customer!.first_name} ${customer!.last_name}`, organization: organization!.name };
}

export async function requestAuthorization(db: Db, user: User, caseId: string): Promise<void> {
  assertCanEdit(user);
  await db.tx(async (q) => {
    const c = await getCaseFor(q, user, caseId);
    if (CLOSED.includes(c.status)) throw conflict("Ärendet är avslutat.");
    const expired = await q.rows<{ signed_document_id: string | null }>("update authorizations set status = 'expired' where case_id = $1 and status = 'signed' and expires_at < now() returning signed_document_id", [caseId]);
    for (const e of expired) if (e.signed_document_id) await q.rows("update documents set is_current = false where id = $1", [e.signed_document_id]);
    const live = await q.one<{ status: string }>("select status from authorizations where case_id = $1 and status = 'signed'", [caseId]);
    if (live) throw conflict("Det finns redan en signerad fullmakt.");
    // Ett omskick gör den tidigare länken obrukbar.
    await q.rows("update authorizations set status = case when signing_token_expires_at < now() then 'expired' else 'revoked' end, signing_token_hash = null where case_id = $1 and status = 'pending'", [caseId]);
    const { customer, name, organization } = await details(q, c);
    await q.rows(
      `insert into authorizations (organization_id, case_id, customer_id, status, scope, authorization_text, signing_token_hash, signing_token_expires_at)
       values ($1,$2,$3,'pending',$4,$5,$6, now() + interval '14 days')`,
      [c.organization_id, c.id, c.customer_id, AUTHORIZATION_SCOPE, authorizationText({ customer: name, organization, property: c.property_designation, projectType: c.project_type }), sha256(randomToken())],
    );
    await recordOutbound(q, {
      caseId: c.id, organizationId: c.organization_id, audience: "customer", to: customer.email, subject: `Fullmakt för ${c.property_designation}`,
      body: `Hej ${customer.first_name},\n\n${organization} behöver din fullmakt för att kunna sköta bygglovsansökan för ${c.property_designation}.\n\nLäs igenom och signera via din personliga länk. Den gäller i 14 dagar.\n\n[Signeringslänken visas inte här eftersom den är personlig]\n\nMed vänliga hälsningar\n${config.appName} för ${organization}`,
    });
    await addEvent(q, c, actorOf(user), { type: "authorization", title: "Fullmakt skickades för signering", description: `Till ${name}` });
    await audit(q, actorOf(user), "authorization.request", { type: "case", id: c.id, organizationId: c.organization_id });
    await syncCase(q, caseId);
  });
}

/** Demo: skapar en ny länk i stället för att visa den gamla, eftersom bara hashen är sparad. */
export async function createDemoSigningLink(db: Db, user: User, caseId: string): Promise<string> {
  assertCanEdit(user);
  if (!config.demoMode) throw conflict("Finns bara i demoläge.");
  const c = await getCaseFor(db, user, caseId);
  const token = randomToken();
  const row = await db.one("update authorizations set signing_token_hash = $2, signing_token_expires_at = now() + interval '14 days' where case_id = $1 and status = 'pending' returning id", [c.id, sha256(token)]);
  if (!row) throw conflict("Det finns ingen fullmakt som väntar på signering.");
  return `/sign/${token}`;
}

/** Drar tillbaka fullmakten när uppgifterna i den inte längre stämmer. Returnerar om det fanns någon. */
export async function invalidateAuthorization(q: Q, caseId: string, statuses: ("pending" | "signed")[]): Promise<boolean> {
  const rows = await q.rows<{ signed_document_id: string | null }>("update authorizations set status = 'revoked', signing_token_hash = null where case_id = $1 and status = any($2::text[]) returning signed_document_id", [caseId, statuses]);
  for (const r of rows) if (r.signed_document_id) await q.rows("update documents set is_current = false where id = $1", [r.signed_document_id]);
  return rows.length > 0;
}

export async function revokeAuthorization(db: Db, user: User, caseId: string): Promise<void> {
  assertCanEdit(user);
  await db.tx(async (q) => {
    const c = await getCaseFor(q, user, caseId);
    if (c.status === "submitting") throw conflict("Ansökan skickas just nu.");
    if (!await invalidateAuthorization(q, caseId, ["pending", "signed"])) throw conflict("Det finns ingen aktiv fullmakt.");
    await addEvent(q, c, actorOf(user), { type: "authorization", title: "Fullmakten återkallades" });
    await audit(q, actorOf(user), "authorization.revoke", { type: "case", id: c.id, organizationId: c.organization_id });
    await syncCase(q, caseId);
  });
}

type SigningView = { authorization: AuthorizationRow; case: CaseRow; customerName: string; organizationName: string };

export async function getSigningRequest(q: Q, token: string): Promise<SigningView | null> {
  const authorization = await q.one<AuthorizationRow>(
    `select *, ${AUTHORIZATION_STATUS} as status from authorizations where signing_token_hash = $1`, [sha256(token)]);
  if (!authorization) return null;
  const c = (await q.one<CaseRow>("select * from cases where id = $1", [authorization.case_id]))!;
  const { name, organization } = await details(q, c);
  return { authorization, case: c, customerName: name, organizationName: organization };
}

export async function answerSigningRequest(db: Db, token: string, answer: "sign" | "decline"): Promise<void> {
  await db.tx(async (q) => {
    const view = await getSigningRequest(q, token);
    if (!view) throw new AppError("INVALID_LINK", "Länken är ogiltig. Be byggföretaget skicka en ny.", 404);
    const { authorization, case: c, customerName, organizationName } = view;
    if (authorization.status === "expired") throw new AppError("LINK_EXPIRED", "Länken har gått ut. Be byggföretaget skicka en ny.", 410);
    if (authorization.status !== "pending") throw new AppError("LINK_USED", "Länken är redan använd.", 409);
    if (CLOSED.includes(c.status)) throw new AppError("CASE_CLOSED", "Ärendet är avslutat och fullmakten behövs inte längre.", 409);
    const actor = { type: "customer" as const, id: null };
    if (answer === "decline") {
      await q.rows("update authorizations set status = 'declined' where id = $1", [authorization.id]);
      await addEvent(q, c, actor, { type: "authorization", title: "Slutkunden avböjde fullmakten", description: customerName });
      await notifyCustomerTeam(q, c, { title: "Fullmakten avböjdes", message: `${customerName} avböjde fullmakten för ${c.property_designation}.`, url: `/cases/${c.id}?flik=fullmakt` });
    } else {
      const signedAt = new Date();
      const pdf = await authorizationPdf({ text: authorization.authorization_text, customerName, organizationName, property: c.property_designation, signedAt: formatDate(signedAt) });
      const documentId = await storeDocument(q, {
        organizationId: c.organization_id, caseId: c.id, type: "power_of_attorney", filename: `fullmakt_${c.case_number}.pdf`, bytes: pdf.bytes, text: pdf.text,
        mimeType: "application/pdf", source: "signature", uploadedBy: null, reviewStatus: "passed",
      });
      // Token-hashen sparas så att samma länk ger "redan använd" i stället för "ogiltig".
      await q.rows("update authorizations set status = 'signed', signed_at = $2, expires_at = $2::timestamptz + interval '12 months', signed_document_id = $3 where id = $1", [authorization.id, signedAt, documentId]);
      await addEvent(q, c, actor, { type: "authorization", title: "Fullmakten signerades", description: `${customerName}, simulerad BankID-signering` });
      await notifyCustomerTeam(q, c, { title: "Fullmakten är signerad", message: `${customerName} har signerat fullmakten för ${c.property_designation}.`, url: `/cases/${c.id}?flik=fullmakt` });
    }
    await audit(q, actor, `authorization.${answer}`, { type: "authorization", id: authorization.id, organizationId: c.organization_id });
    await syncCase(q, c.id);
  });
}
