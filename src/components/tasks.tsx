"use client";

import { Check, Upload } from "lucide-react";
import Link from "next/link";
import { updateTask } from "@/app/actions";
import { useAction } from "./use-action";
import { Badge, button } from "./ui/primitives";
import { PRIORITY } from "@/domain/labels";
import type { Priority } from "@/domain/types";

export type TaskView = { id: string; caseId: string; title: string; description: string | null; status: string; priority: Priority; needsDocument: boolean; source: string | null; property?: string; deadline: React.ReactNode; assignedTo: string | null };

export function TaskRow({ task, canEdit, members }: { task: TaskView; canEdit: boolean; members: { id: string; name: string }[] }) {
  const { run, pending } = useAction();
  const done = task.status === "completed";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 first:pt-0 last:pb-0">
      <div className="min-w-0 basis-64 grow">
        <p className="font-semibold">{task.title}{task.status === "in_progress" && <span className="ml-2 text-sm font-normal text-muted">Pågår</span>}</p>
        <p className="text-sm text-muted">{task.property && <Link href={`/cases/${task.caseId}`} className="underline underline-offset-2">{task.property}</Link>}{task.property && " · "}{task.source === "municipality" ? "Begärt av kommunen" : "Begärt av Byggflöde"}</p>
      </div>
      {!done && task.deadline}
      {!done && (task.priority === "high" || task.priority === "urgent") && <Badge tone={PRIORITY[task.priority].tone}>{PRIORITY[task.priority].label}</Badge>}
      {done ? <Badge tone="success">Klar</Badge> : canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={`Ansvarig för ${task.title}`} value={task.assignedTo ?? ""} disabled={pending} onChange={(e) => run(() => updateTask(task.id, { assignedTo: e.target.value || null }), { success: "Ansvarig är ändrad" })} className="field min-h-9 w-auto rounded-full py-1 text-sm">
            <option value="">Ingen ansvarig</option>{members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          {task.needsDocument
            ? <Link href={`/cases/${task.caseId}?flik=handlingar#uppgifter`} className={button("dark", "sm")}><Upload size={15} aria-hidden />Ladda upp</Link>
            : <>{task.status === "open" && <button type="button" disabled={pending} className={button("ghost", "sm")} onClick={() => run(() => updateTask(task.id, { status: "in_progress" }))}>Påbörja</button>}
              <button type="button" disabled={pending} className={button("dark", "sm")} onClick={() => run(() => updateTask(task.id, { status: "completed" }), { success: "Uppgiften är klar" })}><Check size={15} aria-hidden />Klar</button></>}
        </div>
      )}
    </li>
  );
}
