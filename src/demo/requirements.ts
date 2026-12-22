import type { ProjectType } from "@/domain/labels";
import type { DocumentType } from "@/domain/types";

type Req = { type: DocumentType; required: boolean; description: string };

const D: Record<string, Req> = {
  application: { type: "application_form", required: true, description: "Ifylld ansökan med uppgifter om fastighet, sökande och åtgärd." },
  map: { type: "new_construction_map", required: false, description: "Kartunderlag för nybyggnad med höjder och gränser." },
  site: { type: "site_plan", required: true, description: "Visar byggnadens läge på tomten med norrpil, skala och avstånd till tomtgräns." },
  floor: { type: "floor_plan", required: true, description: "Planlösning med rumsfunktioner och yttermått." },
  facade: { type: "facade_drawing", required: true, description: "Alla berörda fasader med marknivåer, material och kulör." },
  section: { type: "section_drawing", required: true, description: "Snitt genom byggnaden med höjder och takvinkel." },
};
const optional = (r: Req): Req => ({ ...r, required: false });
const house = [D.application!, D.map!, D.site!, D.floor!, D.facade!, D.section!];

/** Generell exempelmall. Den är inte hämtad från någon kommun och får bara användas i demon. */
export const DEMO_REQUIREMENTS: Record<ProjectType, Req[]> = {
  new_single_family_house: house,
  new_multi_family_house: house,
  extension: [D.application!, D.site!, D.floor!, D.facade!, D.section!],
  accessory_building: [D.application!, D.site!, D.floor!, D.facade!, optional(D.section!)],
  garage: [D.application!, D.site!, D.floor!, D.facade!, optional(D.section!)],
  facade_change: [D.application!, D.facade!, optional(D.site!)],
  change_of_use: [D.application!, D.floor!, optional(D.site!)],
  demolition: [D.application!, D.site!],
  ground_works: [D.application!, D.site!, optional(D.section!)],
  other: [D.application!, D.site!],
};
