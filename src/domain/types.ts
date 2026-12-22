export const CASE_STATUSES = [
  "draft", "documents_received", "reviewing", "customer_action_required", "ready_for_submission",
  "submitting", "submitted", "registered", "supplementation_required", "supplementation_review",
  "under_municipal_review", "approved", "rejected", "withdrawn", "archived",
] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const DOCUMENT_TYPES = [
  "application_form", "new_construction_map", "site_plan", "floor_plan", "facade_drawing", "section_drawing",
  "land_section", "zoning_plan", "technical_description", "control_plan", "power_of_attorney",
  "municipal_decision", "municipal_correspondence", "other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export type Tone = "neutral" | "info" | "success" | "warning" | "danger";
export type Role = "owner" | "project_manager" | "viewer" | "reviewer" | "super_admin";
export type SubmissionMethod = "email" | "e_service" | "manual" | "unknown";
export type AuthorizationStatus = "pending" | "signed" | "declined" | "expired" | "revoked";
export type Priority = "low" | "normal" | "high" | "urgent";
export type CheckResult = "passed" | "warning" | "failed" | "not_applicable" | "unable_to_verify";
export type CheckSeverity = "info" | "warning" | "blocking";
export type CheckMethod = "rule" | "text" | "ai";
