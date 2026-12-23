import "server-only";
import type { Db, Q } from "@/db/client";
import type { DocumentType, Priority } from "@/domain/types";
import { AppError, notFound } from "@/lib/errors";
import { assertCanEdit, assertInternal, assertSameOrganization, type User } from "@/lib/session";
import { getCaseFor, syncCase, transitionCase, type CaseRow } from "./case-state";
import { recordOutbound } from "./emails";
import { actorOf, addEvent, audit, notifyCustomerTeam } from "./log";

export type RequestItem = { title: string; description?: string; documentType: DocumentType | null };

export async function createSupplementation(q: Q, c: CaseRow, input: {
  source: "internal" | "municipality"; description: string; deadline: string | null; items: RequestItem[]; priority: Priority; emailId?: string; createdBy?: string;
}): Promise<void> {
  const request = (await q.one<{ id: string; round_number: number }>(
    `insert into supplementation_requests (organization_id, case_id, source, source_email_id, round_number, title, description, deadline, status, created_by)
     values ($1,$2,$3,$4,(select coalesce(max(round_number),0)+1 from supplementation_requests where case_id = $2 and source = $3),$5,$6,$7,'open',$8) returning id, round_number`,
    [c.organization_id, c.id, input.source, input.emailId ?? null, input.source === "municipality" ? "Komplettering till kommunen" : "Komplettering till Byggflöde", input.description, input.deadline, input.createdBy ?? null],
  ))!;
  for (const [i, item] of input.items.entries()) {
    await q.rows(
      `insert into tasks (organization_id, case_id, supplementation_request_id, title, description, document_type, priority, assigned_to, due_date, deduplication_key)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (deduplication_key) do nothing`,
      [c.organization_id, c.id, request.id, item.title, item.description ?? null, item.documentType, input.priority, c.assigned_to, input.deadline, `${request.id}:${i}`],
    );
  }
}

export async function requestFromCustomer(db: Db, user: User, caseId: string, input: { items: RequestItem[]; message: string; dueDate: string | null; priority: Priority }): Promise<void> {
  assertInternal(user);
  const items = input.items.filter((i) => i.title.trim());
  if (items.length === 0) throw new AppError("NO_ITEMS", "Lägg till minst en sak som kunden ska komplettera med.", 422);
  await db.tx(async (q) => {
    const c = await getCaseFor(q, user, caseId);
    await transitionCase(q, c, "customer_action_required", actorOf(user), { title: "Komplettering begärd av Byggflöde", description: items.map((i) => i.title).join(", ") });
    await createSupplementation(q, c, { source: "internal", description: input.message, deadline: input.dueDate, items, priority: input.priority, createdBy: user.id });
    const to = await q.one<{ email: string }>("select email from profiles where id = coalesce($1::uuid, $2::uuid)", [c.assigned_to, c.created_by]);
    if (to) await recordOutbound(q, { caseId, organizationId: c.organization_id, audience: "customer", to: to.email, subject: `Komplettering behövs för ${c.property_designation}`, body: input.message });
    await notifyCustomerTeam(q, c, { title: "Komplettering behövs", message: `${c.property_designation}: ${items.length === 1 ? items[0]!.title : `${items.length} saker att åtgärda`}`, url: `/cases/${caseId}?flik=handlingar` });
    await audit(q, actorOf(user), "supplementation.request", { type: "case", id: c.id, organizationId: c.organization_id }, { items: items.length });
  });
}

export async function updateTask(db: Db, user: User, taskId: string, change: { status?: "open" | "in_progress" | "completed"; assignedTo?: string | null; comment?: string }): Promise<string> {
  assertCanEdit(user);
  return db.tx(async (q) => {
    const task = await q.one<{ id: string; organization_id: string; case_id: string; title: string; audience: string; status: string }>("select * from tasks where id = $1", [taskId]);
    if (!task || (task.audience === "internal" && !user.isInternal)) throw notFound("Uppgiften");
    assertSameOrganization(user, task.organization_id, "Uppgiften");
    const c = await getCaseFor(q, user, task.case_id);
    if (change.status && change.status !== task.status) {
      const done = change.status === "completed";
      await q.rows("update tasks set status = $2, completed_at = case when $3 then now() end, completed_by = case when $3 then $4::uuid end where id = $1", [taskId, change.status, done, user.id]);
      if (done) await addEvent(q, c, actorOf(user), { type: "task", title: `Uppgift klar: ${task.title}`, description: change.comment?.trim() || null, visibility: task.audience === "internal" ? "internal" : "customer" });
      await syncCase(q, c.id);
    }
    if (change.assignedTo !== undefined) {
      const member = change.assignedTo === null || await q.one("select 1 from organization_members where user_id = $1 and organization_id = $2", [change.assignedTo, task.organization_id]);
      if (!member) throw new AppError("INVALID_ASSIGNEE", "Personen tillhör inte företaget.", 422);
      await q.rows("update tasks set assigned_to = $2 where id = $1", [taskId, change.assignedTo]);
    }
    return c.id;
  });
}
