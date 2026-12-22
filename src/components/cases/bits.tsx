import { CalendarClock } from "lucide-react";
import clsx from "clsx";
import { STATUS } from "@/domain/labels";
import type { Readiness } from "@/domain/readiness";
import type { CaseStatus } from "@/domain/types";
import { daysUntil, formatDate, formatDeadline } from "@/lib/dates";
import { Badge } from "../ui/primitives";

export const StatusBadge = ({ status }: { status: CaseStatus }) => <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>;

export function Deadline({ day }: { day: string | null }) {
  if (!day) return null;
  const n = daysUntil(day);
  return (
    <span className={clsx("inline-flex items-center gap-1.5 text-sm whitespace-nowrap", n <= 3 ? "font-semibold text-danger" : "text-muted")} title={formatDate(day)}>
      <CalendarClock size={16} aria-hidden /><span className="sr-only">Tidsfrist: </span>{formatDeadline(day)}
    </span>
  );
}

export function DocumentProgress({ readiness }: { readiness: Readiness }) {
  const total = readiness.requiredDocuments.length;
  const done = readiness.requiredDocuments.filter((d) => d.present).length;
  if (total === 0) return <span className="text-sm text-muted">Kravlista saknas</span>;
  return (
    <span className="block w-28">
      <span className="text-sm whitespace-nowrap">{done} av {total} handlingar</span>
      <span className="mt-1 flex gap-0.5" aria-hidden>{readiness.requiredDocuments.map((d) => <span key={d.type} className={clsx("h-1.5 flex-1 rounded-full", d.present ? "bg-pine-700" : "bg-line")} />)}</span>
    </span>
  );
}
