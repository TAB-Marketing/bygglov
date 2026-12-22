import type { ParsedEmail } from "./email-parser";

export type MatchCandidate = {
  id: string;
  case_number: string;
  municipal_case_number: string | null;
  property_designation: string;
  municipality_email: string | null;
};

export type MatchMethod = "thread" | "recipient_address" | "case_number" | "municipal_number" | "manual";
export type Match = { caseId: string | null; method: MatchMethod | null; conflict: boolean; suggestions: string[] };

export const MATCH_LABEL: Record<MatchMethod, string> = {
  thread: "Svar i befintlig mejltråd",
  recipient_address: "Ärende-ID i mottagaradressen",
  case_number: "Vårt ärendenummer i mejlet",
  municipal_number: "Känt diarienummer från samma kommun",
  manual: "Kopplat manuellt",
};

export const domainOf = (email: string | null) => email?.split("@")[1]?.toLowerCase().replace(/>$/, "") ?? null;

/**
 * Alla säkra signaler måste peka på samma ärende, annars avgör en människa.
 * Fastighetsbeteckning ger bara ett förslag: samma fastighet kan ha flera ärenden.
 */
export function matchCase(
  email: { sender: string; recipient: string; inReplyToCaseId: string | null },
  parsed: Pick<ParsedEmail, "caseReference" | "municipalCaseNumber" | "propertyDesignation">,
  candidates: MatchCandidate[],
): Match {
  const signals: { method: MatchMethod; caseId: string }[] = [];
  if (email.inReplyToCaseId) signals.push({ method: "thread", caseId: email.inReplyToCaseId });

  const tagged = email.recipient.match(/\+(BF-\d{4}-\d{4,})@/i)?.[1]?.toUpperCase();
  const byNumber = (number: string | null | undefined) => candidates.find((c) => c.case_number === number);
  const viaRecipient = byNumber(tagged);
  if (viaRecipient) signals.push({ method: "recipient_address", caseId: viaRecipient.id });
  const viaReference = byNumber(parsed.caseReference);
  if (viaReference) signals.push({ method: "case_number", caseId: viaReference.id });

  const sameNumber = parsed.municipalCaseNumber
    ? candidates.filter((c) => c.municipal_case_number?.toUpperCase() === parsed.municipalCaseNumber && domainOf(c.municipality_email) === domainOf(email.sender))
    : [];
  if (sameNumber.length === 1) signals.push({ method: "municipal_number", caseId: sameNumber[0]!.id });

  const distinct = [...new Set([...signals.map((s) => s.caseId), ...(sameNumber.length > 1 ? sameNumber.map((c) => c.id) : [])])];
  if (distinct.length === 1 && signals[0]) return { caseId: distinct[0]!, method: signals[0].method, conflict: false, suggestions: [] };

  const byProperty = parsed.propertyDesignation
    ? candidates.filter((c) => parsed.propertyDesignation!.toLowerCase().endsWith(c.property_designation.toLowerCase()) || c.property_designation.toLowerCase() === parsed.propertyDesignation!.toLowerCase()).map((c) => c.id)
    : [];
  return { caseId: null, method: null, conflict: distinct.length > 1, suggestions: distinct.length > 1 ? distinct : byProperty };
}
