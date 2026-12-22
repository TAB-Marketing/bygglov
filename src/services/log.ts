import "server-only";
import type { Q } from "@/db/client";
import type { CaseStatus } from "@/domain/types";
import type { User } from "@/lib/session";

export type Actor = { type: "user" | "internal" | "system" | "ai" | "municipality" | "customer"; id: string | null };
export const SYSTEM: Actor = { type: "system", id: null };
export const actorOf = (user: User): Actor => ({ type: user.isInternal ? "internal" : "user", id: user.id });

type CaseRef = { id: string; organization_id: string };

export async function addEvent(q: Q, c: CaseRef, actor: Actor, event: {
  type: string; title: string; description?: string | null; visibility?: "customer" | "internal"; from?: CaseStatus; to?: CaseStatus;
}): Promise<void> {
  await q.rows(
    `insert into case_events (organization_id, case_id, event_type, title, description, actor_type, actor_id, visibility, old_status, new_status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [c.organization_id, c.id, event.type, event.title, event.description ?? null, actor.type, actor.id, event.visibility ?? "customer", event.from ?? null, event.to ?? null],
  );
  await q.rows("update cases set last_activity_at = now() where id = $1", [c.id]);
}

/** Audit-loggen får aldrig innehålla mejltexter, dokumentinnehåll eller personuppgifter. */
export async function audit(q: Q, actor: Actor, action: string, entity: { type: string; id: string; organizationId?: string | null }, details: Record<string, unknown> = {}): Promise<void> {
  await q.rows(
    "insert into audit_logs (organization_id, actor_id, actor_type, action, entity_type, entity_id, details) values ($1,$2,$3,$4,$5,$6,$7)",
    [entity.organizationId ?? null, actor.id, actor.type, action, entity.type, entity.id, JSON.stringify(details)],
  );
}

type Note = { title: string; message: string; url: string };

/** Ansvarig projektledare och företagets ägare får notisen, men inte den som själv utlöste den. */
export async function notifyCustomerTeam(q: Q, c: CaseRef, note: Note, exceptUserId: string | null = null): Promise<void> {
  await q.rows(
    `insert into notifications (user_id, case_id, title, message, action_url)
     select m.user_id, $1, $3, $4, $5 from organization_members m join cases c on c.id = $1
      where m.organization_id = $2 and (m.role = 'owner' or m.user_id = c.assigned_to) and m.user_id is distinct from $6`,
    [c.id, c.organization_id, note.title, note.message, note.url, exceptUserId],
  );
}
export async function notifyInternal(q: Q, caseId: string | null, note: Note): Promise<void> {
  await q.rows(
    "insert into notifications (user_id, case_id, title, message, action_url) select user_id, $1, $2, $3, $4 from internal_users",
    [caseId, note.title, note.message, note.url],
  );
}
