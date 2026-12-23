import { describe, expect, it } from "vitest";
import { boundaryDistance, buildingFor, siteFor } from "@/demo/building";
import { drawing } from "@/demo/drawings";
import { classifyDocument } from "@/domain/documents";
import { PROJECT_TYPES, type ProjectType } from "@/domain/labels";
import type { DocumentType } from "@/domain/types";
import { readPdf } from "@/lib/pdf-text";

const { exampleFilename } = await import("@/demo/examples");
const TYPES: DocumentType[] = ["application_form", "new_construction_map", "site_plan", "floor_plan", "facade_drawing", "section_drawing", "land_section", "technical_description", "control_plan", "zoning_plan", "other"];
const PROPERTIES = ["Hovås 12:34", "Onsala 8:112", "Ugglum 9:204", "Ytterby 4:19", "Testby 1:23"];

describe("demohandlingar", () => {
  it("går att öppna, är märkta som påhittade och har samma text i filen som i databasen", async () => {
    for (const type of TYPES) {
      const pdf = await drawing({ type, property: "Hovås 12:34", project: "Villa (test) \\ å" });
      const read = await readPdf(pdf.bytes);
      const flat = (s: string) => s.replace(/\s+/g, "");
      expect(read.pageCount).toBe(1);
      expect(flat(read.text)).toBe(flat(pdf.text));
      expect(read.text).toMatch(/FIKTIV EXEMPELHANDLING/);
      expect(read.text).toContain("Hovås 12:34");
      expect(pdf.text).not.toContain("?");
    }
  });
  it("visar samma hus oavsett när ritningen skapas", async () => {
    const input = { type: "floor_plan" as const, property: "Hovås 12:34", project: "Villa" };
    expect((await drawing(input)).bytes).toEqual((await drawing(input)).bytes);
  });
  it("utelämnar norrpil och skala bara i varianterna med fel", async () => {
    const text = async (type: DocumentType, variant: "ok" | "no_north_arrow" | "unclear") => (await drawing({ type, property: "Testby 1:23", project: "Villa", variant })).text;
    expect(await text("site_plan", "ok")).toContain("Norrpil");
    expect(await text("site_plan", "no_north_arrow")).not.toContain("Norrpil");
    expect(await text("facade_drawing", "ok")).toMatch(/1:100/);
    expect(await text("facade_drawing", "unclear")).not.toMatch(/1:\d+ \(A3\)/);
  });
  it("placerar rum och öppningar inom huset och nya hus minst 4,5 meter från gränsen", () => {
    for (const property of PROPERTIES) for (const type of Object.keys(PROJECT_TYPES) as ProjectType[]) {
      const b = buildingFor(property, type);
      for (const r of b.rooms) { expect(r.x).toBeGreaterThan(0); expect(r.x + r.w).toBeLessThan(b.W); expect(r.y + r.h).toBeLessThan(b.D); }
      for (const side of ["S", "N", "E", "W"] as const) {
        const found = b.openings.filter((o) => o.side === side).sort((p, q) => p.at - q.at);
        found.forEach((o, i) => {
          expect(o.at - o.w / 2).toBeGreaterThan(i ? found[i - 1]!.at + found[i - 1]!.w / 2 : 0);
          expect(o.at + o.w / 2).toBeLessThan(side === "S" || side === "N" ? b.W : b.D);
        });
      }
      const { boundary, objects } = siteFor(property, b);
      for (const o of objects) boundary.forEach((p, i) => expect(boundaryDistance(o, p, boundary[(i + 1) % 4]!).distance).toBeGreaterThanOrEqual(4.5));
    }
  });
  it("får filnamn som ger rätt dokumenttyp vid uppladdning", () => {
    for (const type of TYPES.filter((t) => t !== "other")) expect(classifyDocument(exampleFilename(type, "Hovås 12:34"))).toBe(type);
  });
});
