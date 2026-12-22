import { z } from "zod";
import type { DocumentType } from "@/domain/types";
import { normalize } from "@/domain/documents";

export type ReviewDocument = { id: string; type: DocumentType; filename: string; text: string; mimeType: string };

/** Allt som en AI-leverantör svarar valideras mot det här schemat innan det sparas. */
export const drawingCheckSchema = z.object({
  checkKey: z.string().min(1).max(80),
  documentId: z.uuid(),
  title: z.string().min(1).max(200),
  result: z.enum(["passed", "warning", "failed", "not_applicable", "unable_to_verify"]),
  severity: z.enum(["info", "warning", "blocking"]),
  confidence: z.number().min(0).max(1),
  explanation: z.string().min(1).max(1000),
  recommendation: z.string().max(1000).nullable(),
  page: z.number().int().positive().nullable(),
});
export type DrawingCheck = z.infer<typeof drawingCheckSchema>;

export interface ReviewProvider {
  readonly name: string;
  readonly promptVersion: string;
  reviewDrawings(input: { documents: ReviewDocument[]; projectType: string }): Promise<unknown>;
}

type Rule = {
  key: string; title: string; ok: string;
  /** Mönster i filnamnet som utlöser felet i demon. */
  trigger: RegExp;
  result: "failed" | "warning" | "unable_to_verify"; severity: "blocking" | "warning"; problem: string; fix: string;
};

const unclear: Omit<Rule, "key" | "title" | "ok"> = {
  trigger: /otydlig|suddig|skannad/, result: "unable_to_verify", severity: "blocking",
  problem: "Ritningen är för otydlig för att kunna bedömas.", fix: "Ladda upp en skarpare version, helst en PDF direkt från ritprogrammet.",
};

const RULES: Partial<Record<DocumentType, Rule[]>> = {
  site_plan: [
    { key: "north_arrow", title: "Norrpil på situationsplan", ok: "Norrpil finns på ritningen.", trigger: /utan norrpil/, result: "failed", severity: "blocking", problem: "Ingen norrpil kunde hittas på situationsplanen.", fix: "Komplettera situationsplanen med en tydlig norrpil och ladda upp en ny version." },
    { key: "boundary_distance", title: "Avstånd till tomtgräns", ok: "Avstånd mellan byggnad och tomtgräns är måttsatta.", trigger: /utan matt/, result: "failed", severity: "blocking", problem: "Avståndet mellan byggnaden och tomtgränsen är inte måttsatt.", fix: "Måttsätt det kortaste avståndet till varje tomtgräns." },
    { key: "placement", title: "Byggnadens placering", ok: "Byggnadens läge på tomten framgår.", ...unclear },
  ],
  floor_plan: [
    { key: "room_functions", title: "Rumsfunktioner", ok: "Rummens användning är angiven.", ...unclear },
    { key: "floor_dimensions", title: "Mått på planritning", ok: "Yttermått och invändiga mått finns.", trigger: /utan matt/, result: "warning", severity: "warning", problem: "Alla väsentliga mått kunde inte hittas.", fix: "Kontrollera att byggnadens yttermått är angivna." },
  ],
  facade_drawing: [
    { key: "ground_levels", title: "Marknivåer på fasad", ok: "Befintlig och ny marknivå är redovisad.", trigger: /utan marknivaer/, result: "failed", severity: "blocking", problem: "Marknivåerna är inte redovisade på fasadritningen.", fix: "Rita in befintlig och planerad marknivå på samtliga fasader." },
    { key: "facade_views", title: "Fasadvyer", ok: "Fasader mot samtliga väderstreck finns.", ...unclear },
  ],
  section_drawing: [
    { key: "building_height", title: "Byggnadens höjd", ok: "Byggnadshöjd och takvinkel framgår.", ...unclear },
  ],
};

/** Simulerad ritningsgranskning. Samma filer ger alltid samma resultat, styrt av filnamnet. */
export const mockReviewProvider: ReviewProvider = {
  name: "mock",
  promptVersion: "demo-1",
  async reviewDrawings({ documents }) {
    return documents.flatMap((doc) => {
      const name = normalize(doc.filename);
      return (RULES[doc.type] ?? []).map((rule): DrawingCheck => {
        const hit = rule.trigger.test(name);
        return {
          checkKey: rule.key, documentId: doc.id, title: rule.title, page: 1, confidence: hit ? 0.91 : 0.95,
          result: hit ? rule.result : "passed", severity: hit ? rule.severity : "info",
          explanation: hit ? rule.problem : rule.ok, recommendation: hit ? rule.fix : null,
        };
      });
    });
  },
};
