import type { AuthorizationStatus, CaseStatus, CheckResult, DocumentType, Priority, Role, SubmissionMethod, Tone } from "./types";

export const STATUS: Record<CaseStatus, { label: string; tone: Tone }> = {
  draft: { label: "Utkast", tone: "neutral" },
  documents_received: { label: "Underlag mottaget", tone: "neutral" },
  reviewing: { label: "Regelkoll & fullmakt", tone: "info" },
  customer_action_required: { label: "Inväntar kund", tone: "warning" },
  ready_for_submission: { label: "Redo att skickas", tone: "success" },
  submitting: { label: "Skickas", tone: "info" },
  submitted: { label: "Inskickat", tone: "info" },
  registered: { label: "Registrerat hos kommunen", tone: "info" },
  supplementation_required: { label: "Komplettering krävs", tone: "danger" },
  supplementation_review: { label: "Komplettering granskas", tone: "warning" },
  under_municipal_review: { label: "Under handläggning", tone: "info" },
  approved: { label: "Beviljat", tone: "success" },
  rejected: { label: "Avslag", tone: "danger" },
  withdrawn: { label: "Återkallat", tone: "neutral" },
  archived: { label: "Arkiverat", tone: "neutral" },
};

export const DOCUMENT_LABEL: Record<DocumentType, string> = {
  application_form: "Ansökningsblankett",
  new_construction_map: "Nybyggnadskarta",
  site_plan: "Situationsplan",
  floor_plan: "Planritning",
  facade_drawing: "Fasadritning",
  section_drawing: "Sektionsritning",
  land_section: "Marksektionsritning",
  zoning_plan: "Detaljplan",
  technical_description: "Teknisk beskrivning",
  control_plan: "Kontrollplan",
  power_of_attorney: "Fullmakt",
  municipal_decision: "Kommunens beslut",
  municipal_correspondence: "Kommunkorrespondens",
  other: "Övrig handling",
};

export const PROJECT_TYPES = {
  new_single_family_house: { label: "Nybyggnad av enbostadshus", phrase: "nybyggnad av ett enbostadshus" },
  new_multi_family_house: { label: "Nybyggnad av flerbostadshus", phrase: "nybyggnad av ett flerbostadshus" },
  extension: { label: "Tillbyggnad", phrase: "tillbyggnad" },
  accessory_building: { label: "Komplementbyggnad", phrase: "nybyggnad av en komplementbyggnad" },
  garage: { label: "Garage eller carport", phrase: "nybyggnad av garage eller carport" },
  facade_change: { label: "Fasadändring", phrase: "fasadändring" },
  change_of_use: { label: "Ändrad användning", phrase: "ändrad användning" },
  demolition: { label: "Rivning", phrase: "rivning" },
  ground_works: { label: "Markåtgärd", phrase: "markåtgärd" },
  other: { label: "Annat", phrase: "en byggåtgärd" },
} as const;
export type ProjectType = keyof typeof PROJECT_TYPES;
export const projectTypeLabel = (type: string) => PROJECT_TYPES[type as ProjectType]?.label ?? type;

export const AUTHORIZATION: Record<AuthorizationStatus, { label: string; tone: Tone }> = {
  pending: { label: "Väntar på signering", tone: "warning" },
  signed: { label: "Signerad", tone: "success" },
  declined: { label: "Avböjd", tone: "danger" },
  expired: { label: "Utgången", tone: "danger" },
  revoked: { label: "Återkallad", tone: "neutral" },
};

export const PRIORITY: Record<Priority, { label: string; tone: Tone }> = {
  low: { label: "Låg", tone: "neutral" },
  normal: { label: "Normal", tone: "neutral" },
  high: { label: "Hög", tone: "warning" },
  urgent: { label: "Brådskande", tone: "danger" },
};

export const CHECK: Record<CheckResult, { label: string; tone: Tone }> = {
  passed: { label: "Godkänd", tone: "success" },
  warning: { label: "Behöver ses över", tone: "warning" },
  failed: { label: "Avvikelse", tone: "danger" },
  not_applicable: { label: "Ej tillämplig", tone: "neutral" },
  unable_to_verify: { label: "Kan inte verifieras automatiskt", tone: "warning" },
};

export const REVIEW_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Ej granskad", tone: "neutral" },
  passed: { label: "Godkänd", tone: "success" },
  warning: { label: "Behöver ses över", tone: "warning" },
  failed: { label: "Avvikelse", tone: "danger" },
  manual_review: { label: "Manuell kontroll", tone: "warning" },
};

export const CHANNEL: Record<SubmissionMethod, string> = {
  email: "E-post",
  e_service: "Kommunens e-tjänst",
  manual: "Manuellt",
  unknown: "Okänd",
};

export const ROLE: Record<Role, string> = {
  owner: "Företagsägare",
  project_manager: "Projektledare",
  viewer: "Läsbehörighet",
  reviewer: "Intern granskare",
  super_admin: "Super admin",
};

export const EMAIL_CLASS: Record<string, { label: string; tone: Tone }> = {
  acknowledgment: { label: "Mottagningsbekräftelse", tone: "info" },
  registration: { label: "Registrering", tone: "info" },
  supplementation_request: { label: "Begäran om komplettering", tone: "danger" },
  processing_started: { label: "Handläggning påbörjad", tone: "info" },
  decision_approved: { label: "Beslut: beviljat", tone: "success" },
  decision_rejected: { label: "Beslut: avslag", tone: "danger" },
  fee_notice: { label: "Avgift", tone: "neutral" },
  deadline_extension: { label: "Ny tidsfrist", tone: "info" },
  information: { label: "Information", tone: "neutral" },
  unknown: { label: "Oklart innehåll", tone: "neutral" },
};
