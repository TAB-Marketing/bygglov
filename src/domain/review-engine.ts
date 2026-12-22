import { normalize } from "./documents";
import { DOCUMENT_LABEL } from "./labels";
import type { CheckMethod, CheckResult, CheckSeverity, DocumentType } from "./types";

export type CheckOutcome = {
  documentId: string | null; documentType: DocumentType | null; key: string; title: string; method: CheckMethod;
  result: CheckResult; severity: CheckSeverity; confidence: number | null; explanation: string; recommendation: string | null;
  page: number | null; source: string | null;
};
export type EngineDocument = { id: string; type: DocumentType; filename: string; text: string; mimeType: string; size: number; checksum: string };
export type EngineInput = {
  propertyDesignation: string;
  requirements: { document_type: DocumentType | null; is_required: boolean; title: string; description: string; source_reference: string | null }[];
  hasRuleSet: boolean;
  documents: EngineDocument[];
  maxTotalMb: number | null;
};

const SCALED: DocumentType[] = ["site_plan", "floor_plan", "facade_drawing", "section_drawing", "land_section"];
const DRAWINGS: DocumentType[] = [...SCALED, "new_construction_map"];

/** Kontroller som går att räkna ut utan AI: ur ärendets data och ur texten i PDF:erna. */
export function runRuleChecks(input: EngineInput): CheckOutcome[] {
  const out: CheckOutcome[] = [];
  const rule = (o: Partial<CheckOutcome> & Pick<CheckOutcome, "key" | "title" | "result" | "severity" | "explanation">) =>
    out.push({ documentId: null, documentType: null, method: "rule", confidence: null, recommendation: null, page: null, source: null, ...o });

  if (!input.hasRuleSet) {
    rule({ key: "rule_set", title: "Kravlista", result: "failed", severity: "blocking", explanation: "Det finns ingen aktiv kravlista för kommunen och åtgärdstypen.", recommendation: "Byggflöde behöver lägga upp och kontrollera kommunens krav." });
  }
  for (const req of input.requirements) {
    if (!req.document_type) continue;
    const present = input.documents.some((d) => d.type === req.document_type);
    rule({
      key: `document_${req.document_type}`, documentType: req.document_type, title: `${DOCUMENT_LABEL[req.document_type]} finns`, source: req.source_reference,
      result: present ? "passed" : req.is_required ? "failed" : "warning",
      severity: present ? "info" : req.is_required ? "blocking" : "warning",
      explanation: present ? "Handlingen är uppladdad." : req.is_required ? "Handlingen krävs enligt kravlistan men saknas." : "Handlingen är inte obligatorisk men efterfrågas ofta.",
      recommendation: present ? null : `Ladda upp ${DOCUMENT_LABEL[req.document_type].toLowerCase()}. ${req.description}`,
    });
  }

  const seen = new Map<string, string>();
  for (const doc of input.documents) {
    const twin = seen.get(doc.checksum);
    if (twin) {
      rule({ key: "duplicate", documentId: doc.id, documentType: doc.type, title: "Dubblett", result: "warning", severity: "warning", explanation: `Filen har exakt samma innehåll som ${twin}.`, recommendation: "Ta bort den ena filen eller ladda upp rätt handling." });
    } else seen.set(doc.checksum, doc.filename);
  }
  if (input.maxTotalMb) {
    const total = input.documents.reduce((sum, d) => sum + d.size, 0) / 1_000_000;
    const ok = total <= input.maxTotalMb;
    rule({ key: "total_size", title: "Bilagornas storlek", result: ok ? "passed" : "failed", severity: ok ? "info" : "blocking", explanation: `Handlingarna är ${total.toFixed(1).replace(".", ",")} MB. Kommunens gräns är ${input.maxTotalMb} MB.`, recommendation: ok ? null : "Komprimera filerna eller välj en annan inskickskanal." });
  }

  for (const doc of input.documents.filter((d) => DRAWINGS.includes(d.type))) {
    const text = doc.text.replace(/\s+/g, " ").trim();
    const check = (o: Pick<CheckOutcome, "key" | "title" | "result" | "severity" | "explanation"> & { recommendation?: string }) =>
      out.push({ documentId: doc.id, documentType: doc.type, method: "text", confidence: null, recommendation: null, page: 1, source: null, ...o });
    if (text.length < 10) {
      check({ key: "text_layer", title: "Läsbar text i filen", result: "unable_to_verify", severity: "warning", explanation: "Filen innehåller ingen läsbar text, till exempel för att den är skannad. Fastighetsbeteckning och skala kan därför inte kontrolleras automatiskt.", recommendation: "Kontrollera handlingen manuellt eller ladda upp en PDF direkt från ritprogrammet." });
      continue;
    }
    const wanted = normalize(input.propertyDesignation);
    if (normalize(text).includes(wanted)) {
      check({ key: "property", title: "Fastighetsbeteckning på handlingen", result: "passed", severity: "info", explanation: `"${input.propertyDesignation}" står på handlingen.` });
    } else {
      check({ key: "property", title: "Fastighetsbeteckning på handlingen", result: "warning", severity: "warning", explanation: `"${input.propertyDesignation}" hittades inte i handlingens text.`, recommendation: "Kontrollera att handlingen hör till rätt fastighet och att beteckningen är rättstavad." });
    }
    if (SCALED.includes(doc.type)) {
      const scale = text.match(/\b1\s?:\s?(20|50|100|200|400|500|1000)\b/)?.[0];
      check(scale
        ? { key: "scale", title: "Angiven skala", result: "passed", severity: "info", explanation: `Skala ${scale.replace(/\s/g, "")} är angiven. Att måtten stämmer med skalan är inte kontrollerat.` }
        : { key: "scale", title: "Angiven skala", result: "warning", severity: "warning", explanation: "Ingen skala hittades i handlingens text.", recommendation: "Ange skala på ritningen." });
    }
  }

  if (input.documents.some((d) => d.type === "site_plan")) {
    rule({ key: "zoning", documentType: "zoning_plan", title: "Överensstämmelse med detaljplan", result: "unable_to_verify", severity: "warning", explanation: "Placering, höjd och byggrätt mot detaljplanen kräver georeferens och exakta mått. Det bedöms inte automatiskt.", recommendation: "Kontrolleras av Byggflödes granskare." });
  }
  return out;
}

export function summarize(results: Pick<CheckOutcome, "result" | "severity">[]): { overall: "passed" | "warnings" | "blocked"; summary: string } {
  const blocking = results.filter((r) => r.severity === "blocking" && r.result !== "passed").length;
  const warnings = results.filter((r) => r.severity !== "blocking" && (r.result === "warning" || r.result === "unable_to_verify" || r.result === "failed")).length;
  if (blocking) return { overall: "blocked", summary: blocking === 1 ? "En sak måste åtgärdas innan ansökan kan skickas." : `${blocking} saker måste åtgärdas innan ansökan kan skickas.` };
  if (warnings) return { overall: "warnings", summary: "Inga blockerande avvikelser. Några punkter behöver ses över av en människa." };
  return { overall: "passed", summary: "Inga avvikelser hittades." };
}

export function documentReviewStatus(results: Pick<CheckOutcome, "result" | "severity">[]): string {
  if (results.some((r) => r.result === "failed")) return "failed";
  if (results.some((r) => r.result === "unable_to_verify")) return "manual_review";
  if (results.some((r) => r.result === "warning")) return "warning";
  return "passed";
}
