import "server-only";
import { sha256 } from "@/lib/crypto";
import type { Q } from "@/db/client";
import { buildCoverLetter } from "@/domain/cover-letter";
import { attachmentFilename } from "@/domain/documents";
import { PARSER_VERSION, parseMunicipalEmail } from "@/domain/email-parser";
import { DOCUMENT_LABEL, type ProjectType } from "@/domain/labels";
import { summarize } from "@/domain/review-engine";
import type { CaseStatus, DocumentType } from "@/domain/types";
import { addDays, formatDate, toDay, today } from "@/lib/dates";
import { AUTHORIZATION_SCOPE, authorizationText } from "@/services/authorizations";
import { fingerprintOf, loadCaseState } from "@/services/case-state";
import { storeDocument } from "@/services/documents";
import { recordOutbound } from "@/services/emails";
import { engineInput, evaluate, saveResults } from "@/services/preflight";
import { authorizationPdf, decisionPdf, drawing } from "./drawings";
import { exampleFilename } from "./examples";
import { DEMO_REQUIREMENTS } from "./requirements";
import { scenarioById, type ScenarioContext } from "./scenarios";

/** Fasta id:n gör att sessioner och lokala bokmärken överlever en återställning. */
const id = (prefix: string, n: number) => `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ORG = { A: id("a", 1), B: id("a", 2), C: id("a", 3) };
const USER = { anna: id("b", 1), erik: id("b", 2), maja: id("b", 3), johan: id("b", 4), sara: id("b", 5), petra: id("b", 6), lina: id("c", 1), oskar: id("c", 2), nora: id("c", 3) };

const MUNICIPALITIES: [name: string, code: string, county: string, slug: string, method: "email" | "e_service"][] = [
  ["Göteborg", "1480", "Västra Götalands län", "goteborg", "email"], ["Stockholm", "0180", "Stockholms län", "stockholm", "e_service"],
  ["Malmö", "1280", "Skåne län", "malmo", "e_service"], ["Kungsbacka", "1384", "Hallands län", "kungsbacka", "email"],
  ["Mölndal", "1481", "Västra Götalands län", "molndal", "email"], ["Kungälv", "1482", "Västra Götalands län", "kungalv", "email"],
  ["Partille", "1402", "Västra Götalands län", "partille", "email"], ["Härryda", "1401", "Västra Götalands län", "harryda", "email"],
  ["Lerum", "1441", "Västra Götalands län", "lerum", "email"], ["Borås", "1490", "Västra Götalands län", "boras", "email"],
  ["Varberg", "1383", "Hallands län", "varberg", "email"], ["Uppsala", "0380", "Uppsala län", "uppsala", "e_service"],
  ["Helsingborg", "1283", "Skåne län", "helsingborg", "email"], ["Jönköping", "0680", "Jönköpings län", "jonkoping", "email"], ["Örebro", "1880", "Örebro län", "orebro", "email"],
];

type Stage = "empty" | "missing" | "waiting_authorization" | "deviation" | "customer_action" | "reviewing" | "ready" | "send_failed" | "submitted"
  | "registered" | "processing" | "supplement" | "supplement_review" | "approved" | "rejected";
type Spec = {
  org: keyof typeof ORG; title: string; property: string; city: string; address: string; municipality: string; type: ProjectType; model?: string;
  customer: [string, string]; stage: Stage; age: number; owner?: string; deadline?: number; decided?: number;
};

const house = "new_single_family_house" as const;
const CASES: Spec[] = [
  { org: "A", title: "Villa Hovås", property: "Hovås 12:34", city: "Hovås", address: "Exempelvägen 12", municipality: "Göteborg", type: house, model: "Villa Björk", customer: ["Karin", "Exempelsson"], stage: "submitted", age: 13 },
  { org: "A", title: "Villa Onsala", property: "Onsala 8:112", city: "Onsala", address: "Provstigen 4", municipality: "Kungsbacka", type: house, model: "Villa Strand", customer: ["Mikael", "Testberg"], stage: "supplement", age: 41, deadline: 3 },
  { org: "A", title: "Villa Torslanda", property: "Torslanda 5:27", city: "Torslanda", address: "Demogatan 27", municipality: "Göteborg", type: house, model: "Villa Björk", customer: ["Fatima", "Provström"], stage: "ready", age: 9 },
  { org: "A", title: "Villa Särö", property: "Särö 1:456", city: "Särö", address: "Mallvägen 9", municipality: "Kungsbacka", type: house, model: "Villa Klippa", customer: ["Lars", "Fiktivsson"], stage: "deviation", age: 6 },
  { org: "A", title: "Villa Mölnlycke", property: "Hönekulla 1:83", city: "Mölnlycke", address: "Testbacken 3", municipality: "Härryda", type: house, model: "Villa Ek", customer: ["Sofia", "Demoqvist"], stage: "waiting_authorization", age: 5 },
  { org: "A", title: "Villa Kullavik", property: "Kullavik 3:71", city: "Kullavik", address: "Exempelstigen 7", municipality: "Kungsbacka", type: house, model: "Villa Strand", customer: ["Ahmed", "Testman"], stage: "processing", age: 52 },
  { org: "A", title: "Tillbyggnad Partille", property: "Ugglum 9:204", city: "Partille", address: "Provgatan 18", municipality: "Partille", type: "extension", customer: ["Eva", "Mallgren"], stage: "missing", age: 3 },
  { org: "A", title: "Garage Kungälv", property: "Ytterby 4:19", city: "Ytterby", address: "Demovägen 2", municipality: "Kungälv", type: "garage", customer: ["Peter", "Fiktiv"], stage: "registered", age: 24 },
  { org: "A", title: "Villa Billdal", property: "Billdal 2:88", city: "Billdal", address: "Mallgatan 14", municipality: "Göteborg", type: house, model: "Villa Ek", customer: ["Maria", "Exempel"], stage: "approved", age: 96, decided: 5 },
  { org: "A", title: "Villa Lerum", property: "Hulan 1:45", city: "Lerum", address: "Teststigen 21", municipality: "Lerum", type: house, model: "Villa Björk", customer: ["Johan", "Provsson"], stage: "customer_action", age: 11, deadline: 2 },
  { org: "A", title: "Villa Åby", property: "Åby 1:230", city: "Mölndal", address: "Exempelgatan 5", municipality: "Mölndal", type: house, model: "Villa Klippa", customer: ["Helena", "Testlund"], stage: "supplement_review", age: 47 },
  { org: "A", title: "Komplementbyggnad Askim", property: "Askim 30:61", city: "Askim", address: "Provvägen 33", municipality: "Göteborg", type: "accessory_building", customer: ["Nils", "Demolin"], stage: "approved", age: 71, decided: 12 },
  { org: "A", title: "Villa Träslövsläge", property: "Träslöv 6:9", city: "Varberg", address: "Mallstigen 1", municipality: "Varberg", type: house, model: "Villa Strand", customer: ["Linda", "Fiktivberg"], stage: "rejected", age: 88, decided: 9 },
  { org: "A", title: "Villa Sandared", property: "Sandared 1:77", city: "Borås", address: "Demobacken 8", municipality: "Borås", type: house, model: "Villa Ek", customer: ["Oskar", "Exempelström"], stage: "empty", age: 0 },
  { org: "A", title: "Fasadändring Linné", property: "Olivedal 12:4", city: "Göteborg", address: "Testgatan 40", municipality: "Göteborg", type: "facade_change", customer: ["Yasmin", "Provén"], stage: "reviewing", age: 4 },
  { org: "A", title: "Villa Nacka strand", property: "Sicklaön 40:12", city: "Stockholm", address: "Exempelkajen 6", municipality: "Stockholm", type: house, model: "Villa Klippa", customer: ["Gustav", "Testholm"], stage: "ready", age: 8 },
  { org: "A", title: "Villa Kärna", property: "Kärna 2:15", city: "Kärna", address: "Provbacken 11", municipality: "Kungälv", type: house, model: "Villa Björk", customer: ["Sara", "Mallsson"], stage: "approved", age: 120, decided: 38 },
  { org: "A", title: "Villa Fjärås", property: "Fjärås 14:3", city: "Fjärås", address: "Demostigen 19", municipality: "Kungsbacka", type: house, model: "Villa Strand", customer: ["Daniel", "Fiktivlund"], stage: "send_failed", age: 7 },
  { org: "B", title: "Villa Gråbo", property: "Gråbo 3:42", city: "Gråbo", address: "Testvägen 15", municipality: "Lerum", type: house, model: "Demohus 140", customer: ["Anders", "Exempelgren"], stage: "reviewing", age: 5 },
  { org: "B", title: "Villa Landvetter", property: "Landvetter 6:118", city: "Landvetter", address: "Provstigen 22", municipality: "Härryda", type: house, model: "Demohus 165", customer: ["Ida", "Testdal"], stage: "submitted", age: 10 },
  { org: "B", title: "Radhus Sävedalen", property: "Sävedalen 7:90", city: "Sävedalen", address: "Mallvägen 28", municipality: "Partille", type: "new_multi_family_house", customer: ["Robert", "Demo"], stage: "processing", age: 63 },
  { org: "B", title: "Villa Kållered", property: "Kållered 1:301", city: "Kållered", address: "Demogatan 3", municipality: "Mölndal", type: house, model: "Demohus 140", customer: ["Emma", "Fiktivsten"], stage: "supplement", age: 36, deadline: 9 },
  { org: "B", title: "Carport Marstrand", property: "Marstrand 5:8", city: "Marstrand", address: "Exempelbacken 2", municipality: "Kungälv", type: "garage", customer: ["Olle", "Provberg"], stage: "waiting_authorization", age: 4 },
  { org: "B", title: "Villa Veddige", property: "Veddige 9:31", city: "Veddige", address: "Teststigen 6", municipality: "Varberg", type: house, model: "Demohus 165", customer: ["Lena", "Exempelby"], stage: "approved", age: 101, decided: 20 },
  { org: "B", title: "Villa Viskafors", property: "Viskafors 2:64", city: "Viskafors", address: "Provvägen 10", municipality: "Borås", type: house, model: "Demohus 140", customer: ["Tomas", "Testfors"], stage: "missing", age: 2 },
  { org: "C", title: "Villa Rydebäck", property: "Rydebäck 1:52", city: "Helsingborg", address: "Mallgatan 7", municipality: "Helsingborg", type: house, model: "Nord 1", customer: ["Camilla", "Demodotter"], stage: "ready", age: 12 },
  { org: "C", title: "Villa Huskvarna", property: "Huskvarna 4:21", city: "Huskvarna", address: "Demovägen 31", municipality: "Jönköping", type: house, model: "Nord 2", customer: ["Viktor", "Fiktivius"], stage: "registered", age: 29 },
  { org: "C", title: "Villa Limhamn", property: "Limhamn 11:240", city: "Malmö", address: "Exempelvägen 44", municipality: "Malmö", type: house, model: "Nord 1", customer: ["Nora", "Provdal"], stage: "deviation", age: 6 },
  { org: "C", title: "Tillbyggnad Adolfsberg", property: "Adolfsberg 3:16", city: "Örebro", address: "Testbacken 12", municipality: "Örebro", type: "extension", customer: ["Hans", "Mallberg"], stage: "customer_action", age: 14, deadline: 6 },
  { org: "C", title: "Villa Storvreta", property: "Storvreta 47:9", city: "Uppsala", address: "Provgatan 1", municipality: "Uppsala", type: house, model: "Nord 2", customer: ["Elin", "Testvall"], stage: "processing", age: 58 },
];

/** Tabeller vars id:n syns i adresser. */
const LINKED = ["cases", "documents", "email_messages", "tasks"];

/** Löpande id:n under tiden exempeldatan skapas, så att en länk fungerar på varje serverinstans och efter en återställning. */
async function withFixedIds(q: Q, fill: () => Promise<void>): Promise<void> {
  await q.exec("create sequence demo_id");
  for (const t of LINKED) await q.exec(`alter table ${t} alter column id set default ('d0000000-0000-4000-8000-' || lpad(nextval('demo_id')::text, 12, '0'))::uuid`);
  await fill();
  for (const t of LINKED) await q.exec(`alter table ${t} alter column id set default gen_random_uuid()`);
  await q.exec("drop sequence demo_id");
}

export async function seed(q: Q): Promise<void> {
  await seedBase(q);
  await withFixedIds(q, () => seedCases(q));
}

async function seedCases(q: Q): Promise<void> {
  const ordered = [...CASES].sort((a, b) => b.age - a.age);
  const perYear = new Map<number, number>();
  for (const [i, spec] of ordered.entries()) {
    const year = Number(toDay(new Date(Date.now() - spec.age * 86_400_000)).slice(0, 4));
    const n = (perYear.get(year) ?? 12) + 1;
    perYear.set(year, n);
    await seedCase(q, spec, `BF-${year}-${String(n).padStart(4, "0")}`, i);
  }
  for (const [year, last] of perYear) await q.rows("insert into case_number_counters values ($1, $2)", [year, last]);
  await q.exec("update cases c set last_activity_at = (select max(e.created_at) from case_events e where e.case_id = c.id)");
  await seedUnmatched(q);
}

async function seedBase(q: Q) {
  for (const [key, name, number] of [["A", "Exempelhus Sverige AB", "559999-0001"], ["B", "Demohem Väst AB", "559999-0002"], ["C", "Nordisk Villademo AB", "559999-0003"]] as const) {
    await q.rows("insert into organizations (id, name, organization_number, slug, email) values ($1,$2,$3,$4,$5)", [ORG[key], name, number, name.toLowerCase().split(" ")[0], `info@${name.toLowerCase().split(" ")[0]}.example`]);
  }
  const people: [string, string, string, string, string | null, string][] = [
    [USER.anna, "Anna", "Lindberg", "anna@exempelhus.example", ORG.A, "owner"], [USER.erik, "Erik", "Sandström", "erik@exempelhus.example", ORG.A, "project_manager"],
    [USER.maja, "Maja", "Nyqvist", "maja@exempelhus.example", ORG.A, "viewer"], [USER.johan, "Johan", "Ekdahl", "johan@demohem.example", ORG.B, "owner"],
    [USER.sara, "Sara", "Blom", "sara@demohem.example", ORG.B, "project_manager"], [USER.petra, "Petra", "Holm", "petra@nordisk.example", ORG.C, "owner"],
    [USER.lina, "Lina", "Berg", "lina@byggflode.example", null, "reviewer"], [USER.oskar, "Oskar", "Falk", "oskar@byggflode.example", null, "reviewer"], [USER.nora, "Nora", "Wik", "nora@byggflode.example", null, "super_admin"],
  ];
  for (const [uid, first, last, email, org, role] of people) {
    await q.rows("insert into profiles (id, first_name, last_name, email) values ($1,$2,$3,$4)", [uid, first, last, email]);
    if (org) await q.rows("insert into organization_members values ($1,$2,$3)", [org, uid, role]);
    else await q.rows("insert into internal_users values ($1,$2)", [uid, role]);
  }
  // Kommuner och krav är över tusen rader. De skapas i tre satser i stället för ett anrop per rad.
  await q.rows(
    `insert into municipalities (name, municipality_code, county, building_permit_email, submission_method, max_attachment_size_mb, submission_instructions, verification_status)
     select m->>0, m->>1, m->>2, 'bygglov@' || (m->>3) || '.example', m->>4, case when m->>4 = 'email' then 20 else 50 end, case when m->>4 = 'e_service' then $2 end, 'demo'
       from jsonb_array_elements($1::jsonb) m`,
    [JSON.stringify(MUNICIPALITIES), "Exempelinstruktion: ladda ned dokumentpaketet, lämna in det i kommunens e-tjänst och registrera kvittensnumret."]);
  const requirements = Object.entries(DEMO_REQUIREMENTS).flatMap(([projectType, reqs]) =>
    reqs.map((r, i) => ({ projectType, type: r.type, title: DOCUMENT_LABEL[r.type], description: r.description, required: r.required, order: i })));
  await q.rows(
    `insert into municipal_rule_sets (municipality_id, project_type, title, verification_status, is_active)
     select m.id, t, 'Generell exempelmall', 'demo', true from municipalities m cross join jsonb_array_elements_text($1::jsonb) t`, [JSON.stringify(Object.keys(DEMO_REQUIREMENTS))]);
  await q.rows(
    `insert into municipal_requirements (rule_set_id, requirement_key, title, description, document_type, is_required, source_reference, sort_order)
     select s.id, r.type, r.title, r.description, r.type::document_type, r.required, $2, r."order"
       from municipal_rule_sets s join jsonb_to_recordset($1::jsonb) r("projectType" text, type text, title text, description text, required boolean, "order" int) on r."projectType" = s.project_type::text`,
    [JSON.stringify(requirements), "Demonstrationsdata, inte en verklig kommunal källa"]);
}

/** Flyttar tidigare dagars händelser till kontorstid, utan att ändra deras inbördes ordning. */
function officeHours(d: Date): Date {
  const midnight = Math.floor(d.getTime() / 86_400_000) * 86_400_000;
  if (midnight + 86_400_000 > Date.now()) return d;
  return new Date(midnight + 7 * 3_600_000 + (d.getTime() - midnight) / 3);
}
const AFTER: Record<Stage, number> = { empty: 0, missing: 1, waiting_authorization: 2, deviation: 2, customer_action: 2, reviewing: 2, ready: 3, send_failed: 3, submitted: 4, registered: 5, processing: 6, supplement: 6, supplement_review: 6, approved: 7, rejected: 7 };

/** Bygger ett ärende steg för steg, så att status, tidslinje, mejl och uppgifter alltid stämmer överens. */
async function seedCase(q: Q, s: Spec, number: string, index: number): Promise<void> {
  const level = AFTER[s.stage];
  const organizationId = ORG[s.org];
  const manager = s.org === "A" ? (index % 3 === 0 ? USER.anna : USER.erik) : s.org === "B" ? (index % 2 ? USER.sara : USER.johan) : USER.petra;
  const reviewer = index % 2 ? USER.lina : USER.oskar;
  const now = Date.now();
  const start = officeHours(new Date(now - s.age * 86_400_000 - 3 * 3_600_000 - (index % 7) * 1_700_000)).getTime();
  // Tidpunkter anges som andel av ärendets ålder, så att allt hamnar i ordning och aldrig i framtiden.
  const at = (share: number) => officeHours(new Date(start + (now - start - 600_000) * share));
  const prepared = s.age > 20 ? 0.12 : 0.6;
  const sentAt = at(prepared + 0.06);

  const municipality = (await q.one<{ id: string; building_permit_email: string; submission_method: string }>("select * from municipalities where name = $1", [s.municipality]))!;
  const organization = (await q.one<{ name: string }>("select name from organizations where id = $1", [organizationId]))!;
  const customerName = s.customer.join(" ");
  const customer = (await q.one<{ id: string }>("insert into customers (organization_id, first_name, last_name, email, phone) values ($1,$2,$3,$4,$5) returning id",
    [organizationId, ...s.customer, `${s.customer[0].toLowerCase()}@slutkund.example`, "070-000 00 00"]))!;
  const municipalNumber = `BYGG ${toDay(sentAt).slice(0, 4)}-${1180 + index * 7}`;

  const status: Record<Stage, CaseStatus> = {
    empty: "draft", missing: "documents_received", waiting_authorization: "reviewing", deviation: "reviewing", customer_action: "customer_action_required", reviewing: "reviewing",
    ready: "ready_for_submission", send_failed: "ready_for_submission", submitted: "submitted", registered: "registered", processing: "under_municipal_review",
    supplement: "supplementation_required", supplement_review: "supplementation_review", approved: "approved", rejected: "rejected",
  };
  const decidedDay = s.decided !== undefined ? addDays(today(), -s.decided) : null;
  const decidedAt = s.decided !== undefined ? officeHours(new Date(now - s.decided * 86_400_000 - 2 * 3_600_000)) : at(0.95);
  const c = (await q.one<{ id: string }>(
    `insert into cases (organization_id, case_number, external_reference, title, property_designation, property_address, postal_code, city, municipality_id, customer_id, assigned_to, reviewer_id, created_by,
       project_type, house_model, status, municipal_case_number, submitted_at, registered_at, decision_date, decision_type, municipal_deadline, created_at)
     values ($1,$2,$3,$4,$5,$6,'000 00',$7,$8,$9,$10,$11,$10,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) returning id`,
    [organizationId, number, `P-${2400 + index}`, s.title, s.property, s.address, s.city, municipality.id, customer.id, manager, level >= 3 ? reviewer : null,
      s.type, s.model ?? null, status[s.stage], level >= 5 ? municipalNumber : null, level >= 4 ? sentAt : null, level >= 5 ? at(prepared + 0.14) : null,
      decidedDay, s.stage === "approved" || s.stage === "rejected" ? s.stage : null, s.stage === "supplement" ? addDays(today(), s.deadline ?? 10) : null, new Date(start)]))!;

  let current: CaseStatus = "draft";
  const event = async (when: Date, type: string, title: string, actor: [string, string | null], o: { description?: string; to?: CaseStatus; internal?: boolean } = {}) => {
    await q.rows(
      `insert into case_events (organization_id, case_id, event_type, title, description, actor_type, actor_id, visibility, old_status, new_status, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [organizationId, c.id, type, title, o.description ?? null, actor[0], actor[1], o.internal ? "internal" : "customer", o.to ? current : null, o.to ?? null, when]);
    if (o.to) current = o.to;
  };
  const user: [string, string] = ["user", manager];
  const muni: [string, null] = ["municipality", null];
  const sys: [string, null] = ["system", null];
  await event(new Date(start), "created", "Ärendet skapades", user);
  if (level === 0) return;

  // 1. Handlingar
  const required = DEMO_REQUIREMENTS[s.type].filter((r) => r.required || level >= 3).map((r) => r.type);
  // Bara avgjorda ärenden får hela uppsättningen, eftersom varje fil gör den första starten långsammare.
  if (level === 7 && s.type !== "facade_change") required.push("land_section", "technical_description", "control_plan");
  const types = s.stage === "missing" ? required.slice(0, 2) : required;
  const addDoc = async (type: DocumentType, when: Date, o: { groupId?: string; version?: number } = {}) => {
    const flawed = type === "site_plan" && (s.stage === "deviation" || s.stage === "customer_action") && index % 2 === 0;
    const unclear = type === "section_drawing" && s.stage === "deviation" && index % 2 === 1 || (s.stage === "customer_action" && index % 2 === 1 && type === "facade_drawing");
    const variant = flawed ? "no_north_arrow" : unclear ? "unclear" : "ok";
    const pdf = await drawing({
      type, property: s.property, project: s.title, projectType: s.type, variant, version: o.version, date: toDay(when), address: `${s.address}, ${s.city}`,
      municipality: s.municipality, customer: customerName, organization: organization.name,
    });
    const filename = exampleFilename(type, s.property, variant);
    const documentId = await storeDocument(q, { organizationId, caseId: c.id, type, filename, bytes: pdf.bytes, text: pdf.text, mimeType: "application/pdf", source: "customer_upload", uploadedBy: manager, createdAt: when, ...o });
    return { id: documentId, type, filename, checksum: sha256(pdf.bytes) };
  };
  const docs: Awaited<ReturnType<typeof addDoc>>[] = [];
  for (const [i, type] of types.entries()) docs.push(await addDoc(type, new Date(at(prepared * 0.2).getTime() + i * 40_000)));
  await event(at(prepared * 0.25), "document", `${docs.length} handlingar laddades upp`, user, { to: "documents_received" });
  if (level === 1) return;

  // 2. Fullmakt och granskning
  const authAt = at(prepared * 0.35);
  const signedAt = at(prepared * 0.7);
  const waiting = s.stage === "waiting_authorization";
  const text = authorizationText({ customer: customerName, organization: organization.name, property: s.property, projectType: s.type });
  let poa: { id: string; type: DocumentType; filename: string; checksum: string } | null = null;
  if (!waiting && s.stage !== "reviewing") {
    const pdf = await authorizationPdf({ text, customerName, organizationName: organization.name, property: s.property, signedAt: formatDate(signedAt) });
    const filename = `fullmakt_${number}.pdf`;
    poa = { id: await storeDocument(q, { organizationId, caseId: c.id, type: "power_of_attorney", filename, bytes: pdf.bytes, text: pdf.text, mimeType: "application/pdf", source: "signature", uploadedBy: null, createdAt: signedAt, reviewStatus: "passed" }), type: "power_of_attorney", filename, checksum: sha256(pdf.bytes) };
  }
  if (s.stage !== "reviewing") {
    await q.rows(
      `insert into authorizations (organization_id, case_id, customer_id, status, scope, authorization_text, signing_token_hash, signing_token_expires_at, requested_at, signed_at, expires_at, signed_document_id)
       values ($1,$2,$3,$4,$5,$6,$7, now() + interval '9 days', $8,$9,$10,$11)`,
      [organizationId, c.id, customer.id, waiting ? "pending" : "signed", AUTHORIZATION_SCOPE, text, sha256(`seed-${number}-${Math.random()}`), authAt, waiting ? null : signedAt, waiting ? null : new Date(signedAt.getTime() + 365 * 86_400_000), poa?.id ?? null]);
    await event(authAt, "authorization", "Fullmakt skickades för signering", user, { description: `Till ${customerName}`, to: "reviewing" });
    await recordOutbound(q, { caseId: c.id, organizationId, audience: "customer", to: `${s.customer[0].toLowerCase()}@slutkund.example`, subject: `Fullmakt för ${s.property}`, body: `Hej ${s.customer[0]},\n\n${organization.name} behöver din fullmakt för att kunna sköta bygglovsansökan för ${s.property}.\n\n[Signeringslänken visas inte här eftersom den är personlig]`, createdAt: authAt });
  }

  const review = async (when: Date) => {
    const state = await loadCaseState(q, c.id);
    const results = await evaluate(await engineInput(q, state), s.type);
    const { overall, summary } = summarize(results);
    const run = (await q.one<{ id: string }>(
      `insert into preflight_runs (organization_id, case_id, rule_set_id, status, provider, prompt_version, input_fingerprint, overall_result, summary, triggered_by, started_at, completed_at, created_at)
       values ($1,$2,$3,'completed','mock','demo-1',$4,$5,$6,$7,$8,$8,$8) returning id`,
      [organizationId, c.id, state.ruleSetId, fingerprintOf(state.ruleSetId, state.documents), overall, summary, manager, when]))!;
    await saveResults(q, run.id, results);
    return summary;
  };
  if (s.stage !== "reviewing") await event(at(prepared * 0.5), "review", "Granskningen är klar", ["ai", null], { description: await review(at(prepared * 0.5)) });
  else {
    await event(at(prepared * 0.5), "review", "Granskningen är klar", ["ai", null], { description: await review(at(prepared * 0.5)), to: "reviewing" });
    return;
  }
  if (!waiting) await event(signedAt, "authorization", "Fullmakten signerades", ["customer", null], { description: `${customerName}, simulerad BankID-signering` });

  if (s.stage === "customer_action") {
    const deadline = addDays(today(), s.deadline ?? 5);
    const items: [string, DocumentType][] = index % 2 === 0 ? [["Situationsplan med tydlig norrpil", "site_plan"]] : [["Fasadritning i läsbar kvalitet", "facade_drawing"]];
    await event(at(0.8), "status", "Komplettering begärd av Byggflöde", ["internal", reviewer], { description: items.map((i) => i[0]).join(", "), to: "customer_action_required" });
    await supplement(q, { organizationId, caseId: c.id, source: "internal", deadline, items, assignedTo: manager, createdAt: at(0.8), status: "open", description: "Underlaget behöver kompletteras innan ansökan kan skickas." });
    await note(q, manager, c.id, "Komplettering behövs", `${s.property}: ${items[0]![0]}`, `/cases/${c.id}?flik=handlingar`, at(0.8));
    return;
  }
  if (level === 2) return;

  // 3. Redo och inskick
  await event(new Date(signedAt.getTime() + 1000), "status", "Status: Redo att skickas", sys, { to: "ready_for_submission" });
  if (s.stage === "ready") return;
  const attachments = [...docs, poa!];
  const letter = buildCoverLetter({ caseNumber: number, municipalCaseNumber: null, propertyDesignation: s.property, projectType: s.type, organizationName: organization.name, submissionType: "initial", attachments: attachments.map((a) => a.type) });
  const failed = s.stage === "send_failed";
  if (failed) {
    await event(at(0.8), "status", "Ansökan godkändes för inskick", ["internal", reviewer], { to: "submitting" });
    await event(new Date(at(0.8).getTime() + 4000), "status", "Utskicket misslyckades", sys, { description: "Mottagarens server svarade inte (simulerat fel). Ansökan är inte skickad.", to: "ready_for_submission" });
    return;
  }
  const messageId = `<seed-${number}@mock.byggflode.example>`;
  const draft = (await q.one<{ id: string }>(
    "insert into submission_drafts (organization_id, case_id, submission_type, version, channel, recipient_email, subject, body_text, status, input_fingerprint, created_at) values ($1,$2,'initial',1,$3,$4,$5,$6,'sent','seed',$7) returning id",
    [organizationId, c.id, municipality.submission_method, municipality.building_permit_email, letter.subject, letter.body, sentAt]))!;
  const submission = (await q.one<{ id: string }>(
    `insert into submissions (organization_id, case_id, draft_id, submission_type, channel, status, recipient_email, subject_snapshot, body_snapshot, approved_by, approved_at, sent_at, provider, provider_message_id, idempotency_key, created_at)
     values ($1,$2,$3,'initial',$4,'sent',$5,$6,$7,$8,$9,$9,'mock',$10,$11,$9) returning id`,
    [organizationId, c.id, draft.id, municipality.submission_method, municipality.building_permit_email, letter.subject, letter.body, reviewer, sentAt, messageId, `seed:${number}`]))!;
  for (const [i, a] of attachments.entries()) {
    await q.rows("insert into submission_documents values ($1,$2,$3,$4,1,$5)", [submission.id, a.id, attachmentFilename(number, i + 1, a.type, "application/pdf"), a.checksum, i]);
  }
  await recordOutbound(q, { caseId: c.id, organizationId, submissionId: submission.id, audience: "municipality", to: municipality.building_permit_email, subject: letter.subject, body: letter.body, messageId, createdAt: sentAt });
  await event(new Date(sentAt.getTime() - 60_000), "status", "Ansökan godkändes för inskick", ["internal", reviewer], { to: "submitting" });
  await event(sentAt, "status", "Ansökan skickades till kommunen", sys, { description: `Simulerat utskick till ${municipality.building_permit_email}`, to: "submitted" });

  // 4. Kommunens svar
  const context: ScenarioContext = { caseNumber: number, municipalNumber, property: s.property, deadline: addDays(today(), s.deadline ?? 10) };
  const inbound = async (scenario: string, when: Date) => {
    const subject = scenarioById(scenario).subject(context);
    const body = scenarioById(scenario).body(context);
    const email = (await q.one<{ id: string }>(
      `insert into email_messages (organization_id, case_id, direction, audience, provider, provider_message_id, in_reply_to, sender_email, recipient_email, subject, body_text, status, matching_method, sender_trusted, created_at)
       values ($1,$2,'inbound','municipality','mock',$3,$4,$5,$6,$7,$8,'processed','thread',true,$9) returning id`,
      [organizationId, c.id, `<seed-${number}-${scenario}@kommun.example>`, messageId, municipality.building_permit_email, `arende+${number}@inkorg.byggflode.example`, subject, body, when]))!;
    const parsed = parseMunicipalEmail({ subject, body });
    await q.rows("insert into email_parse_results (email_message_id, parser_version, classification, result, processing_status) values ($1,$2,$3,$4,'applied')", [email.id, PARSER_VERSION, parsed.classification, JSON.stringify(parsed)]);
    return email.id;
  };
  if (level >= 4) { const when = at(prepared + 0.09); await inbound("acknowledgment", when); await event(when, "email", "Kommunen bekräftade att ansökan är mottagen", muni); }
  if (level === 4) return;
  const registered = at(prepared + 0.14);
  await inbound("registration", registered);
  await event(registered, "status", `Diarienummer ${municipalNumber} registrerades`, muni, { to: "registered" });
  if (level === 5) return;
  const processing = at(prepared + 0.3);
  await inbound("processing", processing);
  await event(processing, "status", "Kommunen har börjat handlägga ansökan", muni, { to: "under_municipal_review" });
  if (s.stage === "processing") return;

  if (s.stage === "supplement" || s.stage === "supplement_review") {
    const when = at(0.72);
    const emailId = await inbound("multi_supplement", when);
    const items: [string, DocumentType][] = [["Uppdaterad situationsplan med avstånd till fastighetsgräns", "site_plan"], ["Fasadritning mot söder", "facade_drawing"], ["Sektionsritning med färdiga golvnivåer", "section_drawing"]];
    const review = s.stage === "supplement_review";
    await event(when, "status", "Kommunen begär 3 kompletteringar", muni, { description: `Senast ${context.deadline}`, to: "supplementation_required" });
    await supplement(q, { organizationId, caseId: c.id, source: "municipality", deadline: context.deadline, items, assignedTo: manager, createdAt: when, status: review ? "completed" : "open", emailId, description: "Kommunen begär 3 kompletteringar." });
    await note(q, manager, c.id, "Kommunen begär komplettering", `${s.property}: tre handlingar`, `/cases/${c.id}?flik=handlingar`, when);
    if (review) {
      for (const [, type] of items) {
        const old = (await q.one<{ id: string; document_group_id: string }>("update documents set is_current = false where case_id = $1 and document_type = $2 and is_current returning id, document_group_id", [c.id, type]))!;
        await addDoc(type, at(0.9), { groupId: old.document_group_id, version: 2 });
      }
      await q.rows("update cases set municipal_deadline = $2 where id = $1", [c.id, context.deadline]);
      await event(at(0.9), "document", "3 kompletterande handlingar laddades upp", user, { to: "supplementation_review" });
    }
    return;
  }

  const approved = s.stage === "approved";
  await inbound(approved ? "approved" : "rejected", new Date(decidedAt.getTime() - 3_600_000));
  const pdf = await decisionPdf({ approved, property: s.property, municipalNumber, caseNumber: number, date: decidedDay! });
  await storeDocument(q, { organizationId, caseId: c.id, type: "municipal_decision", filename: `beslut_${number}.pdf`, bytes: pdf.bytes, text: pdf.text, mimeType: "application/pdf", source: "municipality", uploadedBy: null, createdAt: decidedAt, reviewStatus: "passed" });
  await event(decidedAt, "status", approved ? "Bygglovet är beviljat" : "Ansökan fick avslag", ["internal", reviewer], { description: "Beslutet är verifierat av Byggflöde.", to: s.stage as CaseStatus });
  if (approved) await event(new Date(decidedAt.getTime() + 1000), "email", "Startbesked krävs innan bygget får börja", muni, { description: "Ett beviljat bygglov är inte ett startbesked." });
  await note(q, manager, c.id, approved ? "Bygglovet är beviljat" : "Ansökan fick avslag", s.property, `/cases/${c.id}`, decidedAt);
}

async function supplement(q: Q, s: { organizationId: string; caseId: string; source: string; deadline: string; items: [string, DocumentType][]; assignedTo: string; createdAt: Date; status: "open" | "completed"; emailId?: string; description: string }) {
  const request = (await q.one<{ id: string }>(
    `insert into supplementation_requests (organization_id, case_id, source, source_email_id, round_number, title, description, deadline, status, created_at) values ($1,$2,$3,$4,1,$5,$6,$7,$8,$9) returning id`,
    [s.organizationId, s.caseId, s.source, s.emailId ?? null, s.source === "municipality" ? "Komplettering till kommunen" : "Komplettering till Byggflöde", s.description, s.deadline, s.status === "open" ? "open" : "ready_for_review", s.createdAt]))!;
  for (const [i, [title, type]] of s.items.entries()) {
    await q.rows(
      "insert into tasks (organization_id, case_id, supplementation_request_id, title, document_type, status, priority, assigned_to, due_date, completed_at, deduplication_key, created_at) values ($1,$2,$3,$4,$5,$6,'high',$7,$8,$9,$10,$11)",
      [s.organizationId, s.caseId, request.id, title, type, s.status, s.assignedTo, s.deadline, s.status === "completed" ? new Date() : null, `${request.id}:${i}`, s.createdAt]);
  }
}
const note = (q: Q, userId: string, caseId: string, title: string, message: string, url: string, when: Date) =>
  q.rows("insert into notifications (user_id, case_id, title, message, action_url, created_at) values ($1,$2,$3,$4,$5,$6)", [userId, caseId, title, message, url, when]);

async function seedUnmatched(q: Q) {
  const s = scenarioById("unidentified");
  const context: ScenarioContext = { caseNumber: "", municipalNumber: "", property: "", deadline: today() };
  const when = new Date(Date.now() - 5 * 3_600_000);
  const email = (await q.one<{ id: string }>(
    `insert into email_messages (direction, audience, provider, provider_message_id, sender_email, recipient_email, subject, body_text, status, created_at)
     values ('inbound','municipality','mock','<seed-unmatched@kommun.example>','bygglov@boras.example','bygglov@byggflode.example',$1,$2,'unmatched',$3) returning id`, [s.subject(context), s.body(context), when]))!;
  const parsed = parseMunicipalEmail({ subject: s.subject(context), body: s.body(context) });
  await q.rows("insert into email_parse_results (email_message_id, parser_version, classification, result, review_reasons, processing_status) values ($1,$2,$3,$4,$5,'pending')",
    [email.id, PARSER_VERSION, parsed.classification, JSON.stringify(parsed), JSON.stringify(["Mejlet kunde inte kopplas till ett ärende."])]);
  await q.rows("insert into notifications (user_id, title, message, action_url, created_at) select user_id, 'Mejl kräver manuell kontroll', 'Mejlet kunde inte kopplas till ett ärende.', $1, $2 from internal_users", [`/admin/inbox?mejl=${email.id}`, when]);
}
