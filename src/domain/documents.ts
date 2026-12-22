import { DOCUMENT_LABEL } from "./labels";
import type { DocumentType } from "./types";

const NAME_HINTS: [RegExp, DocumentType][] = [
  [/nybyggnadskarta/, "new_construction_map"],
  [/marksektion/, "land_section"],
  [/situationsplan|sitplan/, "site_plan"],
  [/planritning|plan ?1|bottenplan|entreplan/, "floor_plan"],
  [/fasad/, "facade_drawing"],
  [/sektion/, "section_drawing"],
  [/detaljplan|planbestammelse/, "zoning_plan"],
  [/ansokan|blankett/, "application_form"],
  [/kontrollplan/, "control_plan"],
  [/fullmakt/, "power_of_attorney"],
  [/teknisk/, "technical_description"],
  [/beslut/, "municipal_decision"],
];

export const normalize = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[_-]+/g, " ");

/** Preliminär klassificering från filnamn och textlager. Användaren kan alltid ändra typen. */
export function classifyDocument(filename: string, text = ""): DocumentType {
  const name = normalize(filename);
  const byName = NAME_HINTS.find(([pattern]) => pattern.test(name));
  if (byName) return byName[1];
  const start = normalize(text.slice(0, 4000));
  return NAME_HINTS.find(([pattern]) => pattern.test(start))?.[1] ?? "other";
}

/** Tar bort sökvägar och styrtecken men behåller svenska tecken. */
export function sanitizeFilename(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? "";
  const clean = base.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "").replace(/^\.+/, "").trim();
  return (clean || "dokument").slice(-150);
}

/** Avgör filtypen från innehållet. Filändelse och webbläsarens MIME-typ går att förfalska. */
export function detectMimeType(bytes: Uint8Array): "application/pdf" | "image/png" | "image/jpeg" | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  return null;
}

const EXTENSION: Record<string, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" };

/** BF-2026-0042_02_Situationsplan.pdf. Löpnumret gör namnen unika även när två handlingar har samma typ. */
export function attachmentFilename(caseNumber: string, index: number, type: DocumentType, mimeType: string): string {
  const label = DOCUMENT_LABEL[type].normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-");
  return `${caseNumber}_${String(index).padStart(2, "0")}_${label}.${EXTENSION[mimeType] ?? "bin"}`;
}

/** Ordningen bilagorna får i en ansökan. */
export const ATTACHMENT_ORDER: DocumentType[] = [
  "application_form", "new_construction_map", "site_plan", "floor_plan", "facade_drawing", "section_drawing",
  "land_section", "technical_description", "control_plan", "zoning_plan", "other", "power_of_attorney",
];
