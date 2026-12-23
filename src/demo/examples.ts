import "server-only";
import { DOCUMENT_LABEL, type ProjectType } from "@/domain/labels";
import type { DocumentType } from "@/domain/types";
import type { Q } from "@/db/client";
import { today } from "@/lib/dates";
import { drawing, type DrawingInput } from "./drawings";
import { DEMO_REQUIREMENTS } from "./requirements";

type Variant = NonNullable<DrawingInput["variant"]>;
/** Den simulerade granskningen läser felen ur filnamnet, så ändelserna måste stämma med providers/review.ts. */
const SUFFIX: Record<Variant, string> = { ok: "", no_north_arrow: "_utan_norrpil", unclear: "_otydlig" };
const slug = (text: string) => text.toLowerCase().replace(/[^a-zåäö0-9]+/g, "_");
export const exampleFilename = (type: DocumentType, property: string, variant: Variant = "ok") => `${slug(DOCUMENT_LABEL[type])}_${slug(property)}${SUFFIX[variant]}.pdf`;

type Case = { id: string; property_designation: string; title: string; project_type: string };

/** Ärendets uppgifter, så att exempelhandlingarna visar rätt fastighet, sökande och åtgärd. */
export async function exampleDetails(q: Q, c: Case): Promise<Omit<DrawingInput, "type">> {
  const row = await q.one<{ address: string | null; city: string | null; municipality: string; customer: string; organization: string }>(
    `select c.property_address as address, c.city, m.name as municipality, k.first_name || ' ' || k.last_name as customer, o.name as organization
       from cases c join municipalities m on m.id = c.municipality_id join customers k on k.id = c.customer_id join organizations o on o.id = c.organization_id where c.id = $1`, [c.id]);
  return {
    property: c.property_designation, project: c.title, projectType: c.project_type as ProjectType, date: today(),
    address: [row?.address, row?.city].filter(Boolean).join(", "), municipality: row?.municipality, customer: row?.customer, organization: row?.organization,
  };
}

/** Alla demohandlingar för ett ärende, plus varianter med fel som granskningen ska hitta. */
export async function exampleFiles(q: Q, c: Case): Promise<Record<string, Uint8Array>> {
  const details = await exampleDetails(q, c);
  const required = DEMO_REQUIREMENTS[c.project_type as ProjectType].map((r) => r.type);
  const extra: DocumentType[] = c.project_type === "facade_change" ? ["control_plan"] : ["land_section", "technical_description", "control_plan"];
  const wanted: [folder: string, type: DocumentType, variant: Variant][] = [
    ...[...required, ...extra].map((type) => ["Korrekta handlingar", type, "ok"] as [string, DocumentType, Variant]),
    ...(required.includes("site_plan") ? [["Handlingar med fel", "site_plan", "no_north_arrow"] as [string, DocumentType, Variant]] : []),
    ...(required.includes("facade_drawing") ? [["Handlingar med fel", "facade_drawing", "unclear"] as [string, DocumentType, Variant]] : []),
  ];
  const files: Record<string, Uint8Array> = {};
  for (const [folder, type, variant] of wanted) files[`${folder}/${exampleFilename(type, c.property_designation, variant)}`] = (await drawing({ ...details, type, variant })).bytes;
  return files;
}
