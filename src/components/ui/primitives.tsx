import clsx from "clsx";
import type { ReactNode } from "react";
import type { Tone } from "@/domain/types";

const TONE: Record<Tone, string> = {
  neutral: "bg-raised text-ink", info: "bg-info-soft text-info", success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning", danger: "bg-danger-soft text-danger",
};
export const Badge = ({ tone, children }: { tone: Tone; children: ReactNode }) => (
  <span className={clsx("inline-flex items-center rounded-md px-2 py-0.5 text-[0.8125rem] font-medium whitespace-nowrap", TONE[tone])}>{children}</span>
);

const BUTTON = {
  primary: "bg-lime text-pine-950 hover:bg-lime-deep font-semibold",
  dark: "bg-pine-900 text-white hover:bg-pine-800 font-semibold",
  outline: "border border-line bg-white hover:border-pine-700 hover:bg-canvas font-medium",
  ghost: "hover:bg-raised font-medium",
  danger: "bg-danger text-white hover:brightness-110 font-semibold",
};
export const button = (variant: keyof typeof BUTTON = "outline", size: "sm" | "md" | "icon" = "md", extra?: string) =>
  clsx("inline-flex items-center justify-center gap-2 rounded-full transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed text-center",
    size === "md" ? "min-h-11 px-5 py-2" : size === "sm" ? "min-h-9 px-3.5 py-1.5 text-sm" : "size-10 shrink-0", BUTTON[variant], extra);

export function Card({ title, action, children, className, id }: { title?: string; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={clsx("card p-5", className)} id={id}>
      {title && (
        <div className="mb-4 flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-[1.0625rem] font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="rounded-xl bg-canvas px-5 py-8 text-center">
    <p className="font-semibold">{title}</p>
    {children && <div className="mx-auto mt-1 max-w-prose text-muted">{children}</div>}
  </div>
);

export const Facts = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="space-y-3">
    {items.filter(([, v]) => Boolean(v)).map(([k, v]) => (
      <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="font-medium">{v}</dd></div>
    ))}
  </dl>
);
