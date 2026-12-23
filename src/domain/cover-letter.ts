import { DOCUMENT_LABEL, PROJECT_TYPES, type ProjectType } from "./labels";
import type { DocumentType } from "./types";

/** En komplettering kan vara ett svar i text, utan nya handlingar. Då skriver granskaren svaret här. */
export const ANSWER_PLACEHOLDER = "[Skriv svaret till kommunen här]";

type Input = {
  caseNumber: string;
  municipalCaseNumber: string | null;
  propertyDesignation: string;
  projectType: string;
  organizationName: string;
  submissionType: "initial" | "supplementation";
  attachments: DocumentType[];
};

/** Följebrevet räknar bara upp bilagor som faktiskt ligger i utkastet. */
export function buildCoverLetter(input: Input): { subject: string; body: string } {
  const list = attachmentList(input.attachments);
  const phrase = PROJECT_TYPES[input.projectType as ProjectType]?.phrase ?? PROJECT_TYPES.other.phrase;
  if (input.submissionType === "supplementation") {
    const reference = input.municipalCaseNumber ?? input.caseNumber;
    return {
      subject: `Komplettering – ${reference} – ${input.propertyDesignation} – ${input.caseNumber}`,
      body: `Hej,

Härmed kompletterar vi ansökan om bygglov avseende ${phrase} på fastigheten ${input.propertyDesignation}${input.municipalCaseNumber ? `, ert diarienummer ${input.municipalCaseNumber}` : ""}.

${input.attachments.length > 0 ? `Bifogat finns följande handlingar:\n\n${list}` : ANSWER_PLACEHOLDER}

Vi tar gärna emot en bekräftelse på att kompletteringen har kommit in.

Vänligen inkludera vår referens ${input.caseNumber} i er återkoppling.

Med vänliga hälsningar
${input.organizationName}`,
    };
  }
  return {
    subject: `Bygglovsansökan – ${input.propertyDesignation} – ${input.caseNumber}`,
    body: `Hej,

Härmed översänder vi en ansökan om bygglov avseende ${phrase} på fastigheten ${input.propertyDesignation}.

Ansökan lämnas in av ${input.organizationName} på uppdrag av sökanden.

Bifogat finns följande handlingar:

${list}

Vi tar gärna emot en mottagningsbekräftelse samt diarienummer för fortsatt kommunikation i ärendet.

Vänligen inkludera vår referens ${input.caseNumber} i er återkoppling.

Med vänliga hälsningar
${input.organizationName}`,
  };
}

export const attachmentList = (types: DocumentType[]) => types.map((type, i) => `${i + 1}. ${DOCUMENT_LABEL[type]}`).join("\n");

/** Byter bilagelistan i ett redigerat brev. Returnerar null om listan inte går att känna igen. */
export function replaceAttachmentList(body: string, types: DocumentType[]): string | null {
  const pattern = /(Bifogat finns följande handlingar:\s*\n\s*\n)(?:\d+\. .*(?:\n|$))+/;
  return pattern.test(body) ? body.replace(pattern, (_, intro: string) => `${intro}${attachmentList(types)}\n`) : null;
}
