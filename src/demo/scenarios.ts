import { formatLongDate } from "@/lib/dates";

export type ScenarioContext = { caseNumber: string; municipalNumber: string; property: string; deadline: string };
export type Scenario = { id: string; label: string; expects: string; subject: (c: ScenarioContext) => string; body: (c: ScenarioContext) => string };

/** Testmejlen från specifikationen, med det valda ärendets uppgifter ifyllda. */
export const SCENARIOS: Scenario[] = [
  { id: "registration_supplement", label: "Diarienummer och komplettering", expects: "Sparar diarienumret, skapar en uppgift med tidsfrist och ändrar status till Komplettering krävs.",
    subject: (c) => `Ert ärende ${c.caseNumber}`,
    body: (c) => `Hej,\n\nEr ansökan avseende ${c.caseNumber} har fått diarienummer ${c.municipalNumber}.\n\nFör att vi ska kunna fortsätta handläggningen behöver ni komplettera med en marksektionsritning.\n\nKompletteringen ska vara oss tillhanda senast den ${formatLongDate(c.deadline)}.\n\nMed vänliga hälsningar\nBygglovsenheten` },
  { id: "acknowledgment", label: "Mottagningsbekräftelse", expects: "Registrerar bekräftelsen i tidslinjen. Status ändras inte.",
    subject: (c) => `Bekräftelse ${c.caseNumber}`,
    body: (c) => `Hej,\n\nVi bekräftar att vi har tagit emot er ansökan avseende ${c.property}.\n\nEr referens är ${c.caseNumber}.\n\nMed vänliga hälsningar\nBygglovsenheten` },
  { id: "registration", label: "Diarienummer", expects: "Sparar diarienumret och ändrar status till Registrerat hos kommunen.",
    subject: (c) => `Registrering av ${c.caseNumber}`,
    body: (c) => `Hej,\n\nEr ansökan med referens ${c.caseNumber} har registrerats med diarienummer ${c.municipalNumber}.\n\nVänligen ange detta diarienummer vid fortsatt kommunikation.` },
  { id: "multi_supplement", label: "Flera kompletteringar", expects: "Skapar tre uppgifter i samma kompletteringsrunda. Kräver att diarienumret redan är känt.",
    subject: (c) => `Begäran om komplettering ${c.municipalNumber}`,
    body: (c) => `Hej,\n\nVi behöver följande kompletteringar i ärende ${c.municipalNumber}:\n\n1. Uppdaterad situationsplan med avstånd till fastighetsgräns.\n2. Fasadritning mot söder.\n3. Sektionsritning med färdiga golvnivåer.\n\nHandlingarna ska inkomma senast ${c.deadline}.` },
  { id: "processing", label: "Handläggning påbörjad", expects: "Ändrar status till Under handläggning.",
    subject: (c) => `Handläggning av ${c.municipalNumber}`,
    body: (c) => `Hej,\n\nAnsökan i ärende ${c.municipalNumber} är nu komplett och har överlämnats till ansvarig handläggare.` },
  { id: "approved", label: "Beviljat bygglov", expects: "Status ändras inte förrän en granskare har verifierat beslutet.",
    subject: (c) => `Beslut i ärende ${c.municipalNumber}`,
    body: (c) => `Hej,\n\nByggnadsnämnden har beslutat att bevilja bygglov i ärende ${c.municipalNumber}.\n\nBeslutet bifogas detta meddelande.\n\nObservera att åtgärden inte får påbörjas innan startbesked har meddelats.` },
  { id: "rejected", label: "Avslag", expects: "Status ändras inte förrän en granskare har verifierat beslutet.",
    subject: (c) => `Beslut i ärende ${c.municipalNumber}`,
    body: (c) => `Hej,\n\nByggnadsnämnden har beslutat att avslå ansökan i ärende ${c.municipalNumber}.\n\nBeslut och information om hur beslutet kan överklagas bifogas.` },
  { id: "unidentified", label: "Mejl utan referens", expects: "Kopplas inte till något ärende. Hamnar i den interna kön.",
    subject: () => "Angående ert projekt",
    body: () => "Hej,\n\nVi behöver fler ritningar för det aktuella projektet.\n\nVänligen återkom." },
];
export const scenarioById = (id: string) => SCENARIOS.find((s) => s.id === id)!;
