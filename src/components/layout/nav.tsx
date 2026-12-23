"use client";

import clsx from "clsx";
import { Building2, ClipboardCheck, FolderOpen, Inbox, LayoutGrid, ListChecks, MailPlus, type LucideIcon } from "lucide-react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";

type Item = { href: string; label: string; icon: LucideIcon; exact?: boolean };
const PORTAL: Item[] = [
  { href: "/dashboard", label: "Översikt", icon: LayoutGrid },
  { href: "/cases", label: "Bygglovsärenden", icon: FolderOpen },
  { href: "/tasks", label: "Uppgifter", icon: ListChecks },
  { href: "/inbox", label: "Inkorg", icon: Inbox },
];
const ADMIN: Item[] = [
  { href: "/admin", label: "Översikt", icon: LayoutGrid, exact: true },
  { href: "/admin/reviews", label: "Granskningskö", icon: ClipboardCheck },
  { href: "/admin/inbox", label: "Kommunmejl", icon: Inbox },
  { href: "/admin/municipalities", label: "Kommuner", icon: Building2 },
  { href: "/admin/email-simulator", label: "E-postsimulator", icon: MailPlus },
];

export function Nav({ area, counts }: { area: "portal" | "admin"; counts: Record<string, number> }) {
  const path = usePathname();
  return (
    <nav aria-label="Huvudmeny">
      <ul className="space-y-1.5">
        {(area === "portal" ? PORTAL : ADMIN).map(({ href, label, icon: Icon, exact }) => {
          const active = exact ? path === href : path.startsWith(href);
          const count = counts[href];
          return (
            <li key={href}>
              <Link href={href} prefetch="auto" aria-current={active ? "page" : undefined}
                className={clsx("flex min-h-12 items-center gap-3 rounded-xl px-3.5 font-medium transition-colors duration-150", active ? "bg-lime text-pine-950" : "text-white/85 hover:bg-white/8 hover:text-white")}>
                <Icon size={19} strokeWidth={1.8} aria-hidden />
                <span className="flex-1">{label}</span>
                {Boolean(count) && <span className={clsx("min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs font-semibold tabular-nums", active ? "bg-pine-950 text-white" : "bg-white/14 text-white")}>{count}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
