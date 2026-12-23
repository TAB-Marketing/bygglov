import type { Metadata } from "next";
import Link from "@/components/ui/link";
import clsx from "clsx";
import { Deadline } from "@/components/cases/bits";
import { PageHeader } from "@/components/layout/shell";
import { TaskRow } from "@/components/tasks";
import { Card, Empty } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { daysUntil } from "@/lib/dates";
import { requirePortalUser } from "@/lib/session";
import { listMembers, listTasks, type TaskItem } from "@/services/queries";

export const metadata: Metadata = { title: "Uppgifter" };

const GROUPS: [string, (t: TaskItem) => boolean][] = [
  ["Försenade", (t) => t.status !== "completed" && t.due_date !== null && daysUntil(t.due_date) < 0],
  ["I dag", (t) => t.status !== "completed" && t.due_date !== null && daysUntil(t.due_date) === 0],
  ["Kommande sju dagar", (t) => t.status !== "completed" && t.due_date !== null && daysUntil(t.due_date) > 0 && daysUntil(t.due_date) <= 7],
  ["Senare", (t) => t.status !== "completed" && t.due_date !== null && daysUntil(t.due_date) > 7],
  ["Utan tidsfrist", (t) => t.status !== "completed" && t.due_date === null],
  ["Slutförda", (t) => t.status === "completed"],
];

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const user = await requirePortalUser();
  const db = await getDb();
  const mine = (await searchParams).visa === "mina";
  const [all, members] = await Promise.all([listTasks(db, { organizationId: user.organizationId }), listMembers(db, user.organizationId)]);
  const tasks = all.filter((t) => !mine || t.assigned_to === user.id);
  return (
    <>
      <PageHeader title="Uppgifter" subtitle="Kompletteringar från Byggflöde och kommunen. Övriga steg finns i ärendeöversikten." />
      <nav aria-label="Filter" className="flex gap-1.5 px-1">
        {[["Alla", "/tasks", !mine], ["Mina", "/tasks?visa=mina", mine]].map(([label, href, active]) => <Link key={String(label)} href={String(href)} aria-current={active ? "true" : undefined} className={clsx("inline-flex min-h-9 items-center rounded-full px-4 text-sm font-medium", active ? "bg-pine-900 text-white" : "bg-white hover:bg-raised")}>{label}</Link>)}
      </nav>
      {tasks.length === 0 && <Card><Empty title="Inga uppgifter">Uppgifter skapas när Byggflöde eller kommunen begär komplettering.</Empty></Card>}
      {GROUPS.map(([title, test]) => {
        const rows = tasks.filter(test);
        return rows.length > 0 && (
          <Card key={title} title={title}>
            <ul className="divide-y divide-line">{rows.map((t) => <TaskRow key={t.id} members={members} canEdit={user.role !== "viewer"} task={{ id: t.id, caseId: t.case_id, title: t.title, description: t.description, status: t.status, priority: t.priority, needsDocument: Boolean(t.document_type), source: t.source, property: t.property_designation, assignedTo: t.assigned_to, deadline: <Deadline day={t.due_date} /> }} />)}</ul>
          </Card>
        );
      })}
    </>
  );
}
