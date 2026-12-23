import { normalize } from "./documents";
import type { DocumentType } from "./types";

/**
 * Regelbaserad tolkning av svenska kommunmejl. Returnerar bara sådant som går att peka på i texten
 * och hittar aldrig på datum eller nummer. En AI-leverantör kan senare ersätta den bakom samma typ.
 */
export const PARSER_VERSION = "rules-1";

export type MunicipalEvent =
  | "acknowledgment" | "registration" | "supplementation_request" | "processing_started"
  | "decision_approved" | "decision_rejected" | "fee_notice";

/** Det en granskare kan ange när tolkningen är fel eller saknas. */
export const MANUAL_KINDS = [
  "supplementation_request", "deadline_extension", "registration", "processing_started", "acknowledgment", "decision_approved", "decision_rejected", "fee_notice", "information",
] as const;
export type ManualKind = (typeof MANUAL_KINDS)[number];

export type ParsedEmail = {
  caseReference: string | null;
  municipalCaseNumber: string | null;
  propertyDesignation: string | null;
  classification: MunicipalEvent | ManualKind | "unknown";
  events: MunicipalEvent[];
  deadline: string | null;
  deadlineAmbiguous: boolean;
  /** Beslutets datum när det står i mejlet. */
  decisionDate?: string | null;
  requiredActions: { title: string; description: string; documentType: DocumentType | null }[];
  mentionsStartNotice: boolean;
  summary: string;
  evidence: { field: string; quote: string }[];
};

const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"];

const iso = (y: number, m: number, d: number): string | null => {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
};

/** Fullständiga datum i texten. Datum utan år ger ambiguous, eftersom året då skulle bli en gissning. */
export function extractDates(text: string): { dates: { iso: string; index: number }[]; ambiguous: boolean } {
  const dates: { iso: string; index: number }[] = [];
  let ambiguous = false;
  for (const m of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
    const value = iso(+m[1]!, +m[2]!, +m[3]!);
    if (value) dates.push({ iso: value, index: m.index });
  }
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2})\\s+(${MONTHS.join("|")})(?:\\s+(20\\d{2}))?\\b`, "gi"))) {
    if (!m[3]) { ambiguous = true; continue; }
    const value = iso(+m[3], MONTHS.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!);
    if (value) dates.push({ iso: value, index: m.index });
  }
  if (/\b\d{1,2}\/\d{1,2}\b/.test(text)) ambiguous = true;
  return { dates: dates.sort((a, b) => a.index - b.index), ambiguous };
}

const DOCUMENT_WORDS: [RegExp, DocumentType][] = [
  [/marksektion/, "land_section"],
  [/nybyggnadskarta/, "new_construction_map"],
  [/situationsplan/, "site_plan"],
  [/fasadritning|fasad mot/, "facade_drawing"],
  [/(?<!mark)sektionsritning/, "section_drawing"],
  [/planritning/, "floor_plan"],
  [/fullmakt/, "power_of_attorney"],
  [/kontrollplan/, "control_plan"],
  [/teknisk beskrivning/, "technical_description"],
  [/ansokningsblankett|undertecknad ansokan/, "application_form"],
];
const documentTypeIn = (text: string) => DOCUMENT_WORDS.find(([p]) => p.test(normalize(text)))?.[1] ?? null;

/** \b i JavaScript räknar inte å, ä och ö som bokstäver, så ordgränser måste skrivas ut. */
const words = (alternatives: string) => new RegExp(`(?<!\\p{L})(?:${alternatives})(?!\\p{L})`, "iu");

/** "Kan komma att avslås" är en upplysning i en begäran, inte ett beslut. */
const CONDITIONAL = words("kan(?!\\s+meddela)(?:\\s+\\p{L}+){0,4}\\s+(?:avslå|avslås)|riskerar|om ni inte|om kompletteringen inte|annars");
/** "Vi beviljar anstånd" gäller tidsfristen, inte bygglovet. */
const NOT_A_PERMIT = words("anstånd|förlängd tid|längre tid|kan bevilja|kan beviljas|innan bygglov|när bygglov");

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const MUNICIPAL_NUMBER = /\b((?:BYGG|BN|SBN|MBN|SBF|PBN|BMN|LOV|L|B)[ -]?20\d{2}[-:/]\d{1,6})\b/;
const LABELLED_NUMBER = /\b(?:diarienummer|diarienr|dnr)\.?:?\s+([A-ZÅÄÖ]{0,6}[ -]?\d{2,4}[-:/]\d{1,6}(?:[-:/]\d+)?)/i;

export function extractMunicipalCaseNumber(text: string): string | null {
  const labelled = text.match(LABELLED_NUMBER)?.[1];
  const value = (labelled ?? text.match(MUNICIPAL_NUMBER)?.[1])?.replace(/\s+/g, " ").trim();
  return value && !/^BF-/i.test(value) ? value.toUpperCase() : null;
}

export const extractCaseReference = (text: string): string | null => text.match(/\bBF-20\d{2}-\d{4,}\b/i)?.[0].toUpperCase() ?? null;

export function parseMunicipalEmail(input: { subject: string; body: string }): ParsedEmail {
  const text = `${input.subject}\n${input.body}`;
  const sentences = sentencesOf(input.body);
  const evidence: ParsedEmail["evidence"] = [];
  const find = (field: string, pattern: RegExp, except?: RegExp): boolean => {
    const quote = sentences.find((s) => pattern.test(s) && !except?.test(s));
    if (quote) evidence.push({ field, quote });
    return Boolean(quote);
  };

  const caseReference = extractCaseReference(text);
  const municipalCaseNumber = extractMunicipalCaseNumber(text);
  if (municipalCaseNumber) {
    const quote = sentences.find((s) => s.toUpperCase().includes(municipalCaseNumber));
    if (quote) evidence.push({ field: "municipalCaseNumber", quote });
  }

  const events: MunicipalEvent[] = [];
  // Avslag först, och aldrig båda: "avslå" och "bevilja" i samma mejl ska till en människa.
  const rejected = find("decision", words("avslå|avslår|avslagit|avslagits|avslag på|avslås|beslutat att avvisa|har avvisat|har avvisats"), CONDITIONAL);
  const approved = find("decision", words("beslutat att bevilja|beviljar|beviljas|har beviljats|bygglov beviljat"), NOT_A_PERMIT)
    && !words("(?:inte|ej)\\s+(?:bevilja|beviljas|beviljats)").test(input.body);
  if (approved && !rejected) events.push("decision_approved");
  if (rejected && !approved) events.push("decision_rejected");

  const requests = find("supplementation", words("komplettera|kompletteras|kompletteringar|komplettering|behöver|saknas"), words("tagit emot|mottagit"))
    && !words("är nu komplett|ansökan är komplett|inga kompletteringar|behöver inte|behöver ej").test(input.body);
  if (requests && !approved && !rejected) events.push("supplementation_request");
  if (find("processing", words("är nu komplett|överlämnats till|handläggare har utsetts|handläggning(?:en)? har påbörjats"))) events.push("processing_started");
  if (municipalCaseNumber && find("registration", words("registrerats|har fått diarienummer|fått diarienummer|diarieförts"))) events.push("registration");
  if (find("acknowledgment", words("har tagit emot|bekräftar att vi|mottagit er"))) events.push("acknowledgment");
  if (find("fee", words("avgift(?:en|er)?|faktura(?:n)?"))) events.push("fee_notice");

  const decided = approved || rejected ? sentences.filter((s) => /beslut/i.test(s)).flatMap((s) => extractDates(s).dates.map((d) => d.iso)) : [];
  const decisionDate = new Set(decided).size === 1 ? decided[0]! : null;

  const requiredActions: ParsedEmail["requiredActions"] = [];
  let deadline: string | null = null;
  let deadlineAmbiguous = false;
  if (events.includes("supplementation_request")) {
    const items = [...input.body.matchAll(/^\s*(?:\d+[.)]|[-•*])\s+(.+)$/gm)].map((m) => m[1]!.trim().replace(/\.$/, ""));
    if (items.length > 0) {
      for (const item of items) {
        requiredActions.push({ title: capitalize(item), description: `Kommunen efterfrågar: ${item}.`, documentType: documentTypeIn(item) });
      }
    } else {
      // Bara namngivna handlingar blir uppgifter. "Fler ritningar" är för vagt för att bli ett krav.
      const seen = new Set<DocumentType>();
      for (const sentence of sentences.filter((s) => /komplettera|behöver|saknas/i.test(s))) {
        for (const [pattern, type] of DOCUMENT_WORDS) {
          if (!pattern.test(normalize(sentence)) || seen.has(type)) continue;
          seen.add(type);
          requiredActions.push({ title: `Ladda upp ${LOWER[type] ?? "handling"}`, description: sentence, documentType: type });
        }
      }
    }
    const deadlineSentences = sentences.filter((s) => /senast|tillhanda|inkomma|före den|innan den/i.test(s));
    const found = deadlineSentences.map((s) => ({ s, ...extractDates(s) }));
    const unique = [...new Set(found.flatMap((f) => f.dates.map((d) => d.iso)))];
    deadlineAmbiguous = unique.length > 1 || (unique.length === 0 && found.some((f) => f.ambiguous));
    if (unique.length === 1) {
      deadline = unique[0]!;
      evidence.push({ field: "deadline", quote: found.find((f) => f.dates.length > 0)!.s });
    }
  }

  const mentionsStartNotice = find("startNotice", /startbesked/i);
  const propertyDesignation = text.match(/\b(\p{Lu}\p{Ll}+(?:[- ]\p{Lu}?\p{Ll}+){0,3} (?:\d+|S|GA):\d+)\b/u)?.[1]?.replace(/^(Avseende|Fastigheten|Ansökan) /, "") ?? null;
  const classification = events[0] ?? "unknown";

  return {
    caseReference, municipalCaseNumber, propertyDesignation, classification, events, deadline, deadlineAmbiguous, decisionDate,
    requiredActions, mentionsStartNotice, summary: summarize(events, requiredActions.length, municipalCaseNumber), evidence,
  };
}

const LOWER: Partial<Record<DocumentType, string>> = {
  land_section: "marksektionsritning", new_construction_map: "nybyggnadskarta", site_plan: "situationsplan",
  facade_drawing: "fasadritning", section_drawing: "sektionsritning", floor_plan: "planritning", power_of_attorney: "fullmakt",
  control_plan: "kontrollplan", technical_description: "teknisk beskrivning", application_form: "ansökningsblankett",
};

function summarize(events: MunicipalEvent[], actions: number, number: string | null): string {
  if (events.includes("decision_approved")) return "Kommunen meddelar att bygglov har beviljats. Beslutet behöver verifieras.";
  if (events.includes("decision_rejected")) return "Kommunen meddelar att ansökan har avslagits. Beslutet behöver verifieras.";
  const parts: string[] = [];
  if (events.includes("registration")) parts.push(`har registrerat ansökan med diarienummer ${number}`);
  if (events.includes("supplementation_request")) {
    parts.push(actions === 0 ? "begär komplettering, men det framgår inte vad som saknas" : actions === 1 ? "begär en komplettering" : `begär ${actions} kompletteringar`);
  }
  if (events.includes("processing_started")) parts.push("har börjat handlägga ansökan");
  if (events.includes("acknowledgment")) parts.push("bekräftar att ansökan är mottagen");
  if (events.includes("fee_notice")) parts.push("informerar om en avgift");
  return parts.length ? `Kommunen ${parts.join(" och ")}.` : "Meddelandet kunde inte tolkas automatiskt.";
}
