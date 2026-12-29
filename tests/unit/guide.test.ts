import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { Guide } from "@/components/case/guide";
import type { CaseState } from "@/services/case-state";

vi.mock("@/components/ui/link", () => ({ default: "a" }));
vi.mock("lucide-react", () => ({ ArrowRight: () => null }));
vi.mock("@/components/case/actions", () => ({ PreflightButton: () => null }));
vi.mock("@/components/case/demo-switch", () => ({ DemoSwitch: () => null }));

type Example = {
  case: Pick<CaseState["case"], "id" | "status">;
  documents?: Pick<CaseState["documents"][number], "id" | "document_type" | "source">[];
  authorization?: { status: "pending" };
  readiness: CaseState["readiness"];
};

function render(state: Example, tab: string, editable = true, demo = true) {
  return renderToStaticMarkup(createElement(Guide, { state: state as CaseState, tab, editable, demo, tasks: [], customer: "Kim" }));
}

it("visar bara instruktionen om att prova signering när knappen finns", () => {
  const state: Example = {
    case: { id: "a", status: "reviewing" },
    authorization: { status: "pending" },
    readiness: { issues: [{ code: "authorization", waiting: "signer", title: "Väntar på underskrift" }], requiredDocuments: [], isReady: false },
  };
  expect(render(state, "fullmakt")).toContain("Öppna signeringen");
  expect(render(state, "fullmakt", false)).not.toContain("Öppna signeringen");
  expect(render(state, "fullmakt", true, false)).not.toContain("Öppna signeringen");
  expect(render(state, "oversikt", false)).not.toContain("prova signeringen");
  expect(render(state, "oversikt", false)).toContain("Väntar på Kim");
});

it("öppnar avslagsbeslutet från både översikten och Handlingar", () => {
  const state: Example = {
    case: { id: "a", status: "rejected" },
    documents: [
      { id: "tidigare", document_type: "municipal_decision", source: "municipality" },
      { id: "ritning", document_type: "site_plan", source: "customer_upload" },
      { id: "beslut", document_type: "municipal_decision", source: "municipality" },
    ],
    readiness: { issues: [], requiredDocuments: [], isReady: true },
  };
  for (const tab of ["oversikt", "handlingar"]) {
    expect(render(state, tab)).toContain('href="/cases/a?flik=handlingar&amp;dok=beslut"');
  }
});

it("visar kommunens svar vid beviljat bygglov eller om beslutshandlingen saknas", () => {
  for (const status of ["approved", "rejected"] as const) {
    const html = render({ case: { id: "a", status }, documents: [], readiness: { issues: [], requiredDocuments: [], isReady: true } }, "oversikt");
    expect(html).toContain('href="/cases/a?flik=kommunikation"');
    expect(html).not.toContain("Läs beslutet under Handlingar");
  }
});
