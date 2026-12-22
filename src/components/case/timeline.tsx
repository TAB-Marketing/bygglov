import { Bot, FileText, Flag, Mail, NotebookPen, PenLine, Search, ListChecks, Plus, type LucideIcon } from "lucide-react";
import { formatDay, formatTime, toDay } from "@/lib/dates";
import type { EventItem } from "@/services/queries";
import { Badge } from "../ui/primitives";

const ICON: Record<string, LucideIcon> = { created: Plus, document: FileText, authorization: PenLine, review: Search, status: Flag, email: Mail, task: ListChecks, note: NotebookPen };
const ACTOR: Record<string, string> = { internal: "Byggflöde", system: "Byggflöde", ai: "Automatisk granskning", municipality: "Kommunen", customer: "Slutkunden", user: "Byggföretaget" };

export function Timeline({ events, internal }: { events: EventItem[]; internal: boolean }) {
  return (
    <div className="space-y-6">
      {[...Map.groupBy(events, (e) => toDay(e.created_at))].map(([day, items]) => (
        <section key={day}>
          <h3 className="mb-3 text-sm font-semibold text-muted">{formatDay(day)}</h3>
          <ol className="space-y-4 ml-3.5 border-l-2 border-line pl-5">
            {items.map((e) => {
              const Icon = e.actor_type === "ai" ? Bot : ICON[e.event_type] ?? Flag;
              return (
                <li key={e.id} className="relative">
                  <span className="absolute top-0 -left-[2.15rem] grid size-7 place-items-center rounded-full bg-pine-100 text-pine-800 ring-4 ring-white" aria-hidden><Icon size={14} /></span>
                  <p className="font-medium">{e.title} {internal && e.visibility === "internal" && <Badge tone="neutral">Bara internt</Badge>}</p>
                  {e.description && <p className="whitespace-pre-line">{e.description}</p>}
                  {/* Kunden ser vem på det egna företaget som gjort något, men inte vilken intern granskare. */}
                  <p className="text-sm text-muted">{formatTime(e.created_at)} · {e.actor && (internal || e.actor_type === "user") ? e.actor : ACTOR[e.actor_type]}</p>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
