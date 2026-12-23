import { describe, expect, it } from "vitest";
import { buildCoverLetter, replaceAttachmentList } from "@/domain/cover-letter";
import { attachmentFilename, classifyDocument, detectMimeType, sanitizeFilename } from "@/domain/documents";
import { matchCase, type MatchCandidate } from "@/domain/email-matching";
import { extractDates, extractMunicipalCaseNumber, parseMunicipalEmail } from "@/domain/email-parser";
import { getCaseReadiness, getNextRecommendedAction, getProcessSteps, isBlocking, type ReadinessInput } from "@/domain/readiness";
import { runRuleChecks } from "@/domain/review-engine";
import { canTransition, getAvailableTransitions } from "@/domain/state-machine";
import { CASE_STATUSES } from "@/domain/types";

describe("state machine", () => {
  it("tillåter huvudflödet", () => {
    expect(canTransition("draft", "documents_received", "system")).toBe(true);
    expect(canTransition("ready_for_submission", "submitting", "internal")).toBe(true);
    expect(canTransition("submitting", "submitted", "system")).toBe(true);
  });
  it("låter aldrig kunden eller systemet skicka eller fatta beslut", () => {
    expect(canTransition("ready_for_submission", "submitting", "customer")).toBe(false);
    for (const from of CASE_STATUSES) for (const to of ["approved", "rejected"] as const) {
      expect(canTransition(from, to, "system")).toBe(false);
      expect(canTransition(from, to, "customer")).toBe(false);
    }
  });
  it("kan bara nå inskickat från pågående utskick", () => {
    expect(CASE_STATUSES.filter((s) => canTransition(s, "submitted", "system"))).toEqual(["submitting"]);
  });
  it("har inga vägar ut ur arkiverat", () => expect(getAvailableTransitions("archived", "internal")).toEqual([]));
});

const ready: ReadinessInput = {
  status: "reviewing", hasRuleSet: true, requirements: [{ document_type: "site_plan", is_required: true }, { document_type: "section_drawing", is_required: false }],
  currentDocumentTypes: ["site_plan"], authorization: "signed", preflight: { status: "completed", isCurrent: true, blockingIssues: 0 }, openCustomerTasks: 0,
};
describe("readiness", () => {
  it("är redo när allt finns", () => expect(getCaseReadiness(ready).isReady).toBe(true));
  it.each([
    [{ currentDocumentTypes: [] }, "missing_document"], [{ authorization: "pending" }, "authorization"], [{ authorization: "expired" }, "authorization"], [{ authorization: null }, "authorization"],
    [{ preflight: { status: "completed", isCurrent: false, blockingIssues: 0 } }, "preflight"], [{ preflight: null }, "preflight"], [{ preflight: { status: "failed", isCurrent: true, blockingIssues: 0 } }, "preflight"],
    [{ preflight: { status: "completed", isCurrent: true, blockingIssues: 1 } }, "deviation"], [{ openCustomerTasks: 1 }, "open_task"], [{ hasRuleSet: false }, "no_rule_set"],
  ] as [Partial<ReadinessInput>, string][])("blockeras av %o", (change, code) => {
    expect(getCaseReadiness({ ...ready, ...change }).issues.map((i) => i.code)).toEqual([code]);
  });
  it("låter en människas bedömning gå före", () => {
    expect(isBlocking({ result: "failed", severity: "blocking", override_result: "not_applicable" })).toBe(false);
    expect(isBlocking({ result: "passed", severity: "info", override_result: "failed" })).toBe(true);
    expect(isBlocking({ result: "unable_to_verify", severity: "blocking", override_result: null })).toBe(true);
  });
});

describe("dokument", () => {
  it("klassificerar från filnamn och text", () => {
    expect(classifyDocument("Situationsplan_utan_norrpil.pdf")).toBe("site_plan");
    expect(classifyDocument("marksektion-A.pdf")).toBe("land_section");
    expect(classifyDocument("A-40.1.pdf", "PLANRITNING Fastighet Hovås 12:34")).toBe("floor_plan");
    expect(classifyDocument("scan001.pdf")).toBe("other");
  });
  it("avgör filtyp från innehållet", () => {
    expect(detectMimeType(new TextEncoder().encode("%PDF-1.7"))).toBe("application/pdf");
    expect(detectMimeType(new TextEncoder().encode("<html>"))).toBeNull();
  });
  it("sanerar filnamn", () => {
    expect(sanitizeFilename("../../etc/pass:wd")).toBe("passwd");
    expect(sanitizeFilename("ritning åäö.pdf")).toBe("ritning åäö.pdf");
  });
  it("namnger bilagor", () => {
    expect(attachmentFilename("BF-2026-0042", 1, "application_form", "application/pdf")).toBe("BF-2026-0042_01_Ansokningsblankett.pdf");
    expect(attachmentFilename("BF-2026-0042", 2, "site_plan", "image/png")).toBe("BF-2026-0042_02_Situationsplan.png");
  });
});

describe("följebrev", () => {
  const input = { caseNumber: "BF-2026-0042", municipalCaseNumber: null, propertyDesignation: "Hovås 12:34", projectType: "new_single_family_house", organizationName: "Exempelhus AB", submissionType: "initial" as const, attachments: ["site_plan" as const] };
  it("nämner bara bilagor som är med", () => {
    const { subject, body } = buildCoverLetter(input);
    expect(subject).toBe("Bygglovsansökan – Hovås 12:34 – BF-2026-0042");
    expect(body).toContain("1. Situationsplan");
    expect(body).not.toContain("Fullmakt");
  });
  it("uppdaterar listan i ett redigerat brev", () => {
    const body = replaceAttachmentList(buildCoverLetter(input).body.replace("Hej,", "Hej igen,"), ["floor_plan", "power_of_attorney"]);
    expect(body).toContain("Hej igen,");
    expect(body).toContain("1. Planritning\n2. Fullmakt\n\nVi tar");
    expect(body).not.toContain("Situationsplan");
    expect(replaceAttachmentList("Egen text", ["site_plan"])).toBeNull();
  });
});

describe("granskningsregler", () => {
  const doc = { id: "1", type: "site_plan" as const, filename: "a.pdf", mimeType: "application/pdf", size: 1000, checksum: "x", text: "SITUATIONSPLAN Hovås 12:34 Skala 1:500 (A3)" };
  const base = { propertyDesignation: "Hovås 12:34", hasRuleSet: true, maxTotalMb: 20, requirements: [{ document_type: "site_plan" as const, is_required: true, title: "", description: "", source_reference: null }] };
  const result = (key: string, input: Parameters<typeof runRuleChecks>[0]) => runRuleChecks(input).find((r) => r.key === key)?.result;
  it("läser fastighet och skala ur texten", () => {
    expect(result("property", { ...base, documents: [doc] })).toBe("passed");
    expect(result("scale", { ...base, documents: [doc] })).toBe("passed");
    expect(result("property", { ...base, documents: [{ ...doc, text: "SITUATIONSPLAN Askim 1:2 Skala 1:500" }] })).toBe("warning");
  });
  it("gissar inte när texten saknas", () => expect(result("text_layer", { ...base, documents: [{ ...doc, text: "" }] })).toBe("unable_to_verify"));
  it("hittar saknade handlingar, dubbletter och för stora paket", () => {
    expect(result("document_site_plan", { ...base, documents: [] })).toBe("failed");
    expect(result("duplicate", { ...base, documents: [doc, { ...doc, id: "2" }] })).toBe("warning");
    expect(result("total_size", { ...base, documents: [{ ...doc, size: 21_000_000 }] })).toBe("failed");
  });
  it("påstår aldrig att detaljplanen är kontrollerad", () => expect(result("zoning", { ...base, documents: [doc] })).toBe("unable_to_verify"));
});

const parse = (body: string, subject = "") => parseMunicipalEmail({ subject, body });
describe("tolkning av kommunmejl, specens åtta scenarier", () => {
  it("1 mottagningsbekräftelse", () => {
    const r = parse("Hej,\n\nVi bekräftar att vi har tagit emot er ansökan avseende Göteborg Hovås 12:34.\n\nEr referens är BF-2026-0042.\n\nMed vänliga hälsningar\nBygglovsenheten");
    expect(r).toMatchObject({ events: ["acknowledgment"], caseReference: "BF-2026-0042", municipalCaseNumber: null, propertyDesignation: "Göteborg Hovås 12:34" });
  });
  it("2 diarienummer", () => {
    expect(parse("Hej,\n\nEr ansökan med referens BF-2026-0042 har registrerats med diarienummer BYGG 2026-1234.\n\nVänligen ange detta diarienummer vid fortsatt kommunikation."))
      .toMatchObject({ events: ["registration"], municipalCaseNumber: "BYGG 2026-1234" });
  });
  it("3 diarienummer och komplettering", () => {
    const r = parse("Hej,\n\nEr ansökan avseende BF-2026-0042 har fått diarienummer BYGG 2026-1234.\n\nFör att vi ska kunna fortsätta handläggningen behöver ni komplettera med en marksektionsritning.\n\nKompletteringen ska vara oss tillhanda senast den 15 januari 2027.");
    expect(r).toMatchObject({ classification: "supplementation_request", events: ["supplementation_request", "registration"], deadline: "2027-01-15", municipalCaseNumber: "BYGG 2026-1234" });
    expect(r.requiredActions).toMatchObject([{ title: "Ladda upp marksektionsritning", documentType: "land_section" }]);
  });
  it("4 flera kompletteringar", () => {
    const r = parse("Hej,\n\nVi behöver följande kompletteringar i ärende BYGG 2026-1234:\n\n1. Uppdaterad situationsplan med avstånd till fastighetsgräns.\n2. Fasadritning mot söder.\n3. Sektionsritning med färdiga golvnivåer.\n\nHandlingarna ska inkomma senast 2027-01-25.");
    expect(r.requiredActions.map((a) => a.documentType)).toEqual(["site_plan", "facade_drawing", "section_drawing"]);
    expect(r.deadline).toBe("2027-01-25");
  });
  it("5 handläggning påbörjad är inte en komplettering", () => {
    expect(parse("Hej,\n\nAnsökan i ärende BYGG 2026-1234 är nu komplett och har överlämnats till ansvarig handläggare.").events).toEqual(["processing_started"]);
  });
  it("6 beviljat, med startbesked separat", () => {
    expect(parse("Hej,\n\nByggnadsnämnden har beslutat att bevilja bygglov i ärende BYGG 2026-1234.\n\nBeslutet bifogas detta meddelande.\n\nObservera att åtgärden inte får påbörjas innan startbesked har meddelats."))
      .toMatchObject({ events: ["decision_approved"], mentionsStartNotice: true });
  });
  it("7 avslag", () => {
    expect(parse("Hej,\n\nByggnadsnämnden har beslutat att avslå ansökan i ärende BYGG 2026-1234.\n\nBeslut och information om hur beslutet kan överklagas bifogas.").events).toEqual(["decision_rejected"]);
  });
  it("8 oidentifierat ger inga uppgifter", () => {
    expect(parse("Hej,\n\nVi behöver fler ritningar för det aktuella projektet.\n\nVänligen återkom.")).toMatchObject({ caseReference: null, municipalCaseNumber: null, requiredActions: [] });
  });
  it("tolkar inte ett nekat bygglov som beviljat", () => {
    expect(parse("Bygglov kan inte beviljas enligt detaljplanen.").events).not.toContain("decision_approved");
  });
});

describe("datum och diarienummer", () => {
  it("läser svenska datum", () => {
    expect(extractDates("senast den 3 mars 2027").dates[0]?.iso).toBe("2027-03-03");
    expect(extractDates("2027-02-31").dates).toEqual([]);
  });
  it("gissar inte år", () => {
    const r = parse("Vi behöver en situationsplan senast den 15 januari.");
    expect(r).toMatchObject({ deadline: null, deadlineAmbiguous: true });
  });
  it("förväxlar inte vårt nummer med kommunens", () => {
    expect(extractMunicipalCaseNumber("Er referens BF-2026-0042")).toBeNull();
    expect(extractMunicipalCaseNumber("Dnr: SBN 2026-77")).toBe("SBN 2026-77");
  });
});

describe("ärendematchning", () => {
  const cases: MatchCandidate[] = [
    { id: "a", case_number: "BF-2026-0042", municipal_case_number: "BYGG 2026-1", property_designation: "Hovås 12:34", municipality_email: "bygglov@goteborg.example" },
    { id: "b", case_number: "BF-2026-0043", municipal_case_number: "BYGG 2026-1", property_designation: "Särö 1:2", municipality_email: "bygglov@kungsbacka.example" },
  ];
  const mail = { sender: "bygglov@goteborg.example", recipient: "x@y.example", inReplyToCaseId: null };
  const none = { caseReference: null, municipalCaseNumber: null, propertyDesignation: null };
  it("matchar på ärendenummer och mottagaradress", () => {
    expect(matchCase(mail, { ...none, caseReference: "BF-2026-0042" }, cases)).toMatchObject({ caseId: "a", method: "case_number" });
    expect(matchCase({ ...mail, recipient: "arende+BF-2026-0043@inkorg.example" }, none, cases)).toMatchObject({ caseId: "b", method: "recipient_address" });
  });
  it("skiljer samma diarienummer i olika kommuner åt", () => {
    expect(matchCase(mail, { ...none, municipalCaseNumber: "BYGG 2026-1" }, cases)).toMatchObject({ caseId: "a", method: "municipal_number" });
  });
  it("stoppar motstridiga signaler", () => {
    expect(matchCase({ ...mail, inReplyToCaseId: "b" }, { ...none, caseReference: "BF-2026-0042" }, cases)).toMatchObject({ caseId: null, conflict: true });
  });
  it("kopplar aldrig enbart på fastighet", () => {
    expect(matchCase(mail, { ...none, propertyDesignation: "Göteborg Hovås 12:34" }, cases)).toMatchObject({ caseId: null, suggestions: ["a"] });
  });
});

describe("prioriterade åtgärder", () => {
  it("lyfter kommunens krav framför en inaktuell granskning och behåller första inskicket", () => {
    const status = "supplementation_required";
    const state = getCaseReadiness({ ...ready, status, openCustomerTasks: 2, preflight: null });
    expect(getNextRecommendedAction(status, state)).toMatchObject({ waitingOn: "customer", tab: "handlingar" });
    const steps = getProcessSteps(status, state, "signed", true);
    expect(steps[0]).toEqual({ label: "Ansökan inskickad", state: "done" });
    expect(steps[2]?.state).toBe("blocked");
  });
  it("skiljer på väntande signatur och arbete som går att utföra", () => {
    const pending = { ...ready, authorization: "pending" as const };
    expect(getNextRecommendedAction("reviewing", getCaseReadiness(pending)).waitingOn).toBe("signer");
    expect(getNextRecommendedAction("reviewing", getCaseReadiness({ ...pending, preflight: null })).tab).toBe("granskning");
    expect(getNextRecommendedAction("reviewing", getCaseReadiness({ ...ready, preflight: { status: "processing", blockingIssues: 0, isCurrent: true } })).waitingOn).toBe("internal");
  });
});
