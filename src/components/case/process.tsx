import clsx from "clsx";
import { Check, X } from "lucide-react";
import type { ProcessStep } from "@/domain/readiness";

const STATE = { done: "klart", active: "pågår", blocked: "behöver åtgärdas", upcoming: "kommande" };

export function ProcessBar({ steps }: { steps: ProcessStep[] }) {
  return (
    <ol className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 xl:grid-cols-6" aria-label="Ärendets väg till beslut">
      {steps.map((s, i) => (
        <li key={s.label}>
          <div className={clsx("mb-2 h-1.5 rounded-full", s.state === "done" ? "bg-pine-700" : s.state === "active" ? "bg-lime-deep" : s.state === "blocked" ? "bg-danger" : "bg-line")} aria-hidden />
          <p className="flex items-center gap-2 text-sm">
            <span className={clsx("grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold", s.state === "done" ? "bg-pine-900 text-white" : s.state === "active" ? "bg-lime text-pine-950" : s.state === "blocked" ? "bg-danger text-white" : "bg-raised text-muted")} aria-hidden>
              {s.state === "done" ? <Check size={14} /> : s.state === "blocked" ? <X size={14} /> : i + 1}
            </span>
            <span className={clsx("min-w-0", s.state === "upcoming" ? "text-muted" : "font-medium")}>{s.label}<span className="sr-only">, {STATE[s.state]}</span></span>
          </p>
        </li>
      ))}
    </ol>
  );
}
