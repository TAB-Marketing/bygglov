import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/db/client";
import type { DocumentType } from "@/domain/types";
import type { User } from "@/lib/session";

process.env.DEMO_MODE = "true";
process.env.DATA_DIR = path.relative(process.cwd(), mkdtempSync(path.join(tmpdir(), "bf-")));

const { openDatabase, openPostgres, migrate } = await import("@/db/client");
const { seed } = await import("@/demo/seed");
const { drawing } = await import("@/demo/drawings");
const { scenarioById } = await import("@/demo/scenarios");
const { createCase } = await import("@/services/cases");
const { loadCaseState, syncCase } = await import("@/services/case-state");
const { uploadDocument, getDocumentFor, deleteDocument } = await import("@/services/documents");
const auth = await import("@/services/authorizations");
const { startPreflight, processPreflight, listResults, overrideResult } = await import("@/services/preflight");
const sub = await import("@/services/submissions");
const inbound = await import("@/services/inbound");
const { requestFromCustomer, updateTask } = await import("@/services/supplementations");

let db: Db;
const people: Record<string, User> = {};
beforeAll(async () => {
  // Med TEST_DATABASE_URL körs samma flöden mot en vanlig Postgres. Schemat byggflode där töms.
  const url = process.env.TEST_DATABASE_URL;
  db = url ? openPostgres(url) : await openDatabase();
  if (url) await db.exec("drop schema if exists byggflode cascade; drop schema if exists byggflode_meta cascade");
  await migrate(db, db);
  await seed(db);
  const rows = await db.rows<User & { first_name: string }>(
    `select p.id, p.first_name, p.first_name || ' ' || p.last_name as name, p.email, coalesce(i.role, m.role::text) as role, i.user_id is not null as "isInternal", m.organization_id as "organizationId", '' as "organizationName"
       from profiles p left join internal_users i on i.user_id = p.id left join organization_members m on m.user_id = p.id`);
  for (const r of rows) people[r.first_name] = r;
});
const who = (name: string) => people[name]!;
const status = async (id: string) => (await loadCaseState(db, id)).case.status;
const count = async (sql: string, params: unknown[] = []) => (await db.one<{ n: number }>(`select count(*)::int as n from ${sql}`, params))!.n;

async function newCase(property = "Testby 1:23", municipality = "Göteborg") {
  const m = (await db.one<{ id: string }>("select id from municipalities where name = $1", [municipality]))!;
  return (await createCase(db, who("Anna"), {
    propertyDesignation: property, propertyAddress: "", postalCode: "", city: "", municipalityId: m.id, title: "Villa Test", projectType: "new_single_family_house",
    houseModel: "", description: "", externalReference: "", assignedTo: who("Erik").id, firstName: "Kim", lastName: "Testsson", email: "kim@slutkund.example", phone: "",
  })).id;
}
const file = async (type: DocumentType, property = "Testby 1:23") => (await drawing({ type, property, project: "Villa Test" })).bytes;
async function review(caseId: string) { await processPreflight(db, await startPreflight(db, who("Anna"), caseId), 0); }
async function sign(caseId: string) {
  await auth.requestAuthorization(db, who("Anna"), caseId);
  const link = await auth.createDemoSigningLink(db, who("Anna"), caseId);
  const token = link.split("/").pop()!;
  await auth.answerSigningRequest(db, token, "sign");
  return token;
}
const REQUIRED: DocumentType[] = ["application_form", "site_plan", "floor_plan", "facade_drawing", "section_drawing"];
async function readyCase(property?: string, municipality?: string) {
  const id = await newCase(property, municipality);
  for (const type of REQUIRED) await uploadDocument(db, who("Anna"), { caseId: id, filename: `${type}.pdf`, type, bytes: await file(type, property) });
  await sign(id);
  await review(id);
  return id;
}
const draftOf = async (caseId: string) => (await sub.ensureDraft(db, caseId))!;

describe("demodata", () => {
  it("är omfattande och har stabila statusar", async () => {
    expect(await count("cases")).toBe(30);
    expect(await count("documents")).toBeGreaterThanOrEqual(80);
    expect(await count("case_events")).toBeGreaterThanOrEqual(150);
    // Affärslogiken ska hålla med om varje status som demodatan påstår.
    for (const { id, title, status: before } of await db.rows<{ id: string; title: string; status: string }>("select id, title, status from cases")) {
      expect((await syncCase(db, id)).case.status, title).toBe(before);
    }
  });
  it("har tidslinjer i ordning och aldrig i framtiden", async () => {
    expect(await count("case_events where created_at > now()")).toBe(0);
    expect(await count("case_events e join cases c on c.id = e.case_id where e.created_at < c.created_at")).toBe(0);
  });
});

describe("hela kundresan", () => {
  it("går från nytt ärende till beviljat bygglov med komplettering på vägen", async () => {
    const anna = who("Anna"), lina = who("Lina");
    const id = await newCase();
    expect(await status(id)).toBe("draft");
    for (const type of REQUIRED.filter((t) => t !== "site_plan")) await uploadDocument(db, anna, { caseId: id, filename: `${type}.pdf`, type, bytes: await file(type) });
    expect(await status(id)).toBe("documents_received");
    const bad = await uploadDocument(db, anna, { caseId: id, filename: "situationsplan_utan_norrpil.pdf", bytes: await file("site_plan") });
    expect(bad.type).toBe("site_plan");

    const token = await sign(id);
    await expect(auth.answerSigningRequest(db, token, "sign")).rejects.toMatchObject({ code: "LINK_USED" });
    await expect(auth.answerSigningRequest(db, "fel", "sign")).rejects.toMatchObject({ code: "INVALID_LINK" });

    await review(id);
    expect(await status(id)).toBe("reviewing");
    expect((await loadCaseState(db, id)).readiness.issues.map((i) => i.code)).toEqual(["deviation"]);

    await uploadDocument(db, anna, { caseId: id, filename: "situationsplan_v2.pdf", bytes: await file("site_plan"), replaces: bad.id });
    expect((await loadCaseState(db, id)).readiness.issues.map((i) => i.code)).toEqual(["preflight"]);
    expect((await getDocumentFor(db, anna, bad.id)).is_current).toBe(false);
    await review(id);
    expect(await status(id)).toBe("ready_for_submission");

    const draft = await draftOf(id);
    expect(draft.body_text).toContain("6. Fullmakt");
    await expect(sub.approveAndSend(db, anna, draft.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const results = await Promise.all([sub.approveAndSend(db, lina, draft.id), sub.approveAndSend(db, lina, draft.id)]);
    expect(results.map((r) => r.outcome).sort()).toEqual(["duplicate", "sent"]);
    expect(await status(id)).toBe("submitted");
    expect(await count("submissions where case_id = $1", [id])).toBe(1);
    expect(await count("email_messages where case_id = $1 and audience = 'municipality'", [id])).toBe(1);
    await expect(uploadDocument(db, anna, { caseId: id, filename: "x.pdf", bytes: await file("site_plan") })).rejects.toMatchObject({ code: "CONFLICT" });

    const c = (await loadCaseState(db, id)).case;
    const context = { caseNumber: c.case_number, municipalNumber: "BYGG 2026-9001", property: c.property_designation, deadline: "2027-01-15" };
    const mail = (scenario: string, messageId = scenario) => ({ messageId: `${id}-${messageId}`, from: "bygglov@goteborg.example", to: "bygglov@byggflode.example", subject: scenarioById(scenario).subject(context), body: scenarioById(scenario).body(context) });
    expect(await inbound.processInbound(db, mail("registration_supplement"))).toMatchObject({ status: "processed", duplicate: false });
    expect(await inbound.processInbound(db, mail("registration_supplement"))).toMatchObject({ duplicate: true });
    let state = await loadCaseState(db, id);
    expect(state.case).toMatchObject({ status: "supplementation_required", municipal_case_number: "BYGG 2026-9001", municipal_deadline: "2027-01-15" });
    expect(await count("tasks where case_id = $1", [id])).toBe(1);
    expect(await count("notifications where case_id = $1 and title = 'Kommunen begär komplettering'", [id])).toBe(2);

    const task = (await db.one<{ id: string }>("select id from tasks where case_id = $1", [id]))!;
    await uploadDocument(db, anna, { caseId: id, filename: "marksektion.pdf", bytes: await file("land_section"), taskId: task.id });
    expect(await status(id)).toBe("supplementation_review");
    await review(id);
    const second = await draftOf(id);
    expect(second).toMatchObject({ submission_type: "supplementation" });
    expect(second.subject).toContain("BYGG 2026-9001");
    expect((await sub.getAttachments(db, c.case_number, second.id)).filter((a) => a.included).map((a) => a.document_type)).toEqual(["land_section"]);
    await sub.approveAndSend(db, lina, second.id);
    expect(await status(id)).toBe("registered");

    const decision = await inbound.processInbound(db, mail("approved"));
    expect(decision.status).toBe("pending_review");
    expect(await status(id)).toBe("registered");
    await expect(inbound.approveInterpretation(db, anna, decision.emailId, { municipalCaseNumber: null, deadline: null })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await inbound.approveInterpretation(db, lina, decision.emailId, { municipalCaseNumber: "BYGG 2026-9001", deadline: null });
    state = await loadCaseState(db, id);
    expect(state.case.status).toBe("approved");
    expect(state.documents.some((d) => d.document_type === "municipal_decision")).toBe(true);
    await expect(inbound.approveInterpretation(db, lina, decision.emailId, { municipalCaseNumber: null, deadline: null })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("skydd", () => {
  it("isolerar organisationer", async () => {
    const other = (await db.one<{ id: string; doc: string }>("select c.id, d.id as doc from cases c join documents d on d.case_id = c.id where c.organization_id = $1 limit 1", [who("Johan").organizationId]))!;
    await expect(getDocumentFor(db, who("Anna"), other.doc)).rejects.toMatchObject({ status: 404 });
    await expect(startPreflight(db, who("Anna"), other.id)).rejects.toMatchObject({ status: 404 });
    await expect(uploadDocument(db, who("Anna"), { caseId: other.id, filename: "a.pdf", bytes: await file("site_plan") })).rejects.toMatchObject({ status: 404 });
    // Databasen stoppar också en rad som blandar två organisationer.
    await expect(db.rows("insert into tasks (organization_id, case_id, title) values ($1, $2, 'x')", [who("Anna").organizationId, other.id])).rejects.toThrow(/foreign key/);
  });
  it("låter inte läsbehörighet ändra något", async () => {
    const id = await newCase();
    await expect(uploadDocument(db, who("Maja"), { caseId: id, filename: "a.pdf", bytes: await file("site_plan") })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(auth.requestAuthorization(db, who("Maja"), id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(startPreflight(db, who("Maja"), id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("avvisar fel filtyp, tomma och trasiga filer", async () => {
    const id = await newCase();
    const up = (bytes: Uint8Array) => uploadDocument(db, who("Anna"), { caseId: id, filename: "ritning.pdf", bytes });
    await expect(up(new TextEncoder().encode("<script>"))).rejects.toMatchObject({ code: "UNSUPPORTED_FILE" });
    await expect(up(new Uint8Array())).rejects.toMatchObject({ code: "EMPTY_FILE" });
    await expect(up(new TextEncoder().encode("%PDF-1.7 trasig"))).rejects.toMatchObject({ code: "UNREADABLE_PDF" });
    await expect(up(new Uint8Array(25_000_001))).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });
  it("stoppar en utgången signeringslänk", async () => {
    const id = await newCase();
    await auth.requestAuthorization(db, who("Anna"), id);
    const token = (await auth.createDemoSigningLink(db, who("Anna"), id)).split("/").pop()!;
    await db.rows("update authorizations set signing_token_expires_at = now() - interval '1 day' where case_id = $1", [id]);
    await expect(auth.answerSigningRequest(db, token, "sign")).rejects.toMatchObject({ code: "LINK_EXPIRED" });
    await auth.requestAuthorization(db, who("Anna"), id);
    expect((await loadCaseState(db, id)).authorization?.status).toBe("pending");
  });
  it("tidslinjen går inte att skriva om", async () => {
    await expect(db.rows("update case_events set title = 'x'")).rejects.toThrow(/append-only/);
  });
});

describe("inskick", () => {
  it("markerar aldrig ett misslyckat utskick som inskickat och tillåter nytt försök", async () => {
    const id = await readyCase();
    const draft = await draftOf(id);
    expect(await sub.approveAndSend(db, who("Lina"), draft.id, { simulateFailure: true })).toMatchObject({ outcome: "failed" });
    expect(await status(id)).toBe("ready_for_submission");
    expect((await loadCaseState(db, id)).case.submitted_at).toBeNull();
    expect(await sub.approveAndSend(db, who("Lina"), draft.id)).toMatchObject({ outcome: "sent" });
  });
  it("gör om utkastet när en handling ändras och släpper inte igenom återkallad fullmakt", async () => {
    const id = await readyCase();
    const draft = await draftOf(id);
    const doc = (await loadCaseState(db, id)).documents.find((d) => d.document_type === "site_plan")!;
    await uploadDocument(db, who("Anna"), { caseId: id, filename: "ny.pdf", bytes: await file("site_plan", "Testby 1:23"), replaces: doc.id });
    expect(await status(id)).toBe("reviewing");
    await expect(sub.approveAndSend(db, who("Lina"), draft.id)).rejects.toMatchObject({ code: "CASE_NOT_READY" });
    await review(id);
    expect((await draftOf(id)).id).not.toBe(draft.id);
    await auth.revokeAuthorization(db, who("Anna"), id);
    expect(await status(id)).toBe("reviewing");
  });
  it("kräver kvittens vid e-tjänst", async () => {
    const id = await readyCase("Testby 1:23", "Stockholm");
    const draft = await draftOf(id);
    expect(draft.channel).toBe("e_service");
    await expect(sub.approveAndSend(db, who("Lina"), draft.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(sub.registerManualSubmission(db, who("Lina"), draft.id, "")).rejects.toMatchObject({ code: "RECEIPT_REQUIRED" });
    await sub.registerManualSubmission(db, who("Lina"), draft.id, "ET-123");
    expect(await status(id)).toBe("submitted");
  });
  it("uppdaterar brevet när en bilaga tas bort, och stoppar om den är obligatorisk", async () => {
    const id = await readyCase();
    const draft = await draftOf(id);
    const site = (await sub.getAttachments(db, "X", draft.id)).find((a) => a.document_type === "site_plan")!;
    expect(await sub.setAttachmentIncluded(db, who("Lina"), draft.id, site.document_id, false)).toMatchObject({ letterUpdated: true });
    const now = await draftOf(id);
    expect(now.body_text).not.toContain("Situationsplan");
    await expect(sub.approveAndSend(db, who("Lina"), now.id)).rejects.toMatchObject({ code: "CASE_NOT_READY" });
  });
});

describe("intern granskning", () => {
  it("begär komplettering och går tillbaka till granskning när kunden är klar", async () => {
    const id = await readyCase();
    await requestFromCustomer(db, who("Lina"), id, { items: [{ title: "Tydligare mått", documentType: "floor_plan" }], message: "Hej", dueDate: null, priority: "high" });
    expect(await status(id)).toBe("customer_action_required");
    const task = (await db.one<{ id: string }>("select id from tasks where case_id = $1", [id]))!;
    await updateTask(db, who("Erik"), task.id, { status: "completed" });
    expect(await status(id)).toBe("ready_for_submission");
  });
  it("kräver motivering och sparar ursprungligt resultat", async () => {
    const id = await newCase();
    for (const type of REQUIRED) await uploadDocument(db, who("Anna"), { caseId: id, filename: type === "section_drawing" ? "sektion_otydlig.pdf" : `${type}.pdf`, type, bytes: await file(type) });
    await sign(id);
    await review(id);
    const run = (await loadCaseState(db, id)).preflight!;
    const flagged = (await listResults(db, run.id)).find((r) => r.severity === "blocking")!;
    expect(flagged.result).toBe("unable_to_verify");
    await expect(overrideResult(db, who("Lina"), flagged.id, "passed", "")).rejects.toMatchObject({ code: "REASON_REQUIRED" });
    await overrideResult(db, who("Lina"), flagged.id, "passed", "Kontrollerad mot originalritningen");
    expect((await listResults(db, run.id)).find((r) => r.id === flagged.id)).toMatchObject({ result: "unable_to_verify", override_result: "passed" });
    expect(await status(id)).toBe("ready_for_submission");
  });
  it("tar inte bort en handling som har skickats", async () => {
    const row = (await db.one<{ id: string }>("select d.id from documents d join submission_documents s on s.document_id = d.id join cases c on c.id = d.case_id where c.status = 'supplementation_required' and d.is_current and d.source = 'customer_upload' and c.organization_id = $1 limit 1", [who("Anna").organizationId]))!;
    await expect(deleteDocument(db, who("Anna"), row.id)).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("inkommande mejl som ska stanna hos en människa", () => {
  const send = (over: Partial<Parameters<typeof inbound.processInbound>[1]>) => inbound.processInbound(db, { messageId: crypto.randomUUID(), from: "bygglov@goteborg.example", to: "x@byggflode.example", subject: "", body: "", ...over });
  const sent = async () => (await db.one<{ id: string; case_number: string; municipal_case_number: string | null }>("select c.* from cases c join municipalities m on m.id = c.municipality_id where status = 'submitted' and title = 'Villa Hovås'"))!;
  it("okänd avsändare", async () => {
    const c = await sent();
    const r = await send({ from: "bygglov@falsk.example", body: `Er ansökan ${c.case_number} har registrerats med diarienummer BYGG 2026-5.` });
    expect(r).toMatchObject({ status: "pending_review", caseId: c.id });
    expect((await sent()).municipal_case_number).toBeNull();
  });
  it("utan referens skapas inga uppgifter", async () => {
    const before = await count("tasks");
    const r = await send({ body: scenarioById("unidentified").body({ caseNumber: "", municipalNumber: "", property: "", deadline: "" }) });
    expect(r).toMatchObject({ status: "unmatched", caseId: null });
    expect(await count("tasks")).toBe(before);
    const c = await sent();
    await inbound.linkEmail(db, who("Lina"), r.emailId, c.id);
    await inbound.dismissEmail(db, who("Lina"), r.emailId);
    expect(await status(c.id)).toBe("submitted");
  });
  it("motstridigt diarienummer", async () => {
    const c = (await db.one<{ case_number: string; municipal_case_number: string; id: string }>("select * from cases where status = 'registered' and title = 'Villa Huskvarna'"))!;
    const r = await send({ from: "bygglov@jonkoping.example", body: `Er ansökan ${c.case_number} har registrerats med diarienummer BYGG 2020-1.` });
    expect(r.status).toBe("pending_review");
    expect(r.reviewReasons.join()).toContain("skiljer sig");
    expect((await loadCaseState(db, c.id)).case.municipal_case_number).toBe(c.municipal_case_number);
  });
});
