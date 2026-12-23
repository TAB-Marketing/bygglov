import { ChevronDown, LogOut, Menu, Search } from "lucide-react";
import Link from "@/components/ui/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { logOut, signIn } from "@/app/actions";
import { button } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { ROLE } from "@/domain/labels";
import { config } from "@/lib/config";
import { ago } from "@/lib/dates";
import { getUser, type User } from "@/lib/session";
import { DemoPanel } from "./demo-panel";
import { Logo } from "./logo";
import { Nav } from "./nav";
import { LiveRefresh, Notifications } from "./notifications";

async function navCounts(user: User): Promise<Record<string, number>> {
  const db = await getDb();
  if (user.isInternal) {
    const row = await db.one<{ reviews: number; mail: number }>(
      `select (select count(*)::int from cases where status in ('reviewing','ready_for_submission','submitting','supplementation_review')) as reviews,
              (select count(*)::int from email_messages where status in ('unmatched','pending_review')) as mail`);
    return { "/admin/reviews": row!.reviews, "/admin/inbox": row!.mail };
  }
  const row = await db.one<{ n: number }>("select count(*)::int as n from tasks where organization_id = $1 and audience = 'customer' and status in ('open','in_progress')", [user.organizationId]);
  return { "/tasks": row!.n };
}

export async function Shell({ user, area, children }: { user: User; area: "portal" | "admin"; children: ReactNode }) {
  const counts = await navCounts(user);
  const inner = (
    <>
      <Link href={area === "portal" ? "/dashboard" : "/admin"} className="mb-1 inline-flex rounded-lg px-1"><Logo name={config.appName} /></Link>
      <p className="mb-6 px-1 text-sm text-white/75">{area === "portal" ? user.organizationName : "Intern granskning"}</p>
      <Nav area={area} counts={counts} />
      <div className="mt-auto pt-6">{config.demoMode && <DemoPanel area={area} temporary={config.isTemporary} />}</div>
    </>
  );
  return (
    <div className="workspace lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
      <a href="#innehall" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">Hoppa till innehållet</a>
      <aside className="on-pine sticky top-0 hidden h-dvh p-3 pr-0 lg:block">
        <div className="flex h-full flex-col overflow-y-auto rounded-2xl bg-pine-950 p-4 text-white">{inner}</div>
      </aside>
      <div id="mobilmeny" popover="auto" className="drawer on-pine"><div className="flex min-h-full flex-col p-5">{inner}</div></div>
      <main id="innehall" className="mx-auto w-full max-w-[100rem] min-w-0 space-y-4 p-3 pb-10 sm:p-4 lg:p-3 lg:pb-10">{children}</main>
      <LiveRefresh />
    </div>
  );
}

export async function PageHeader({ title, subtitle, back }: { title: string; subtitle?: ReactNode; back?: { href: string; label: string } }) {
  const user = await getUser();
  if (!user) redirect("/login");
  const db = await getDb();
  const rows = await db.rows<{ unread: number; id: string; title: string; message: string; action_url: string; read_at: Date | null; created_at: Date }>(
    "select *, (count(*) filter (where read_at is null) over ())::int as unread from notifications where user_id = $1 order by created_at desc limit 12", [user.id]);
  const unread = rows[0]?.unread ?? 0;
  const search = user.isInternal ? { action: "/admin/reviews", extra: <input type="hidden" name="visa" value="alla" /> } : { action: "/cases", extra: null };
  return (
    <header className="card flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3 sm:rounded-[2rem] sm:px-6">
      <button type="button" popoverTarget="mobilmeny" className={button("outline", "icon", "size-11 lg:hidden")} aria-label="Öppna menyn"><Menu size={20} aria-hidden /></button>
      <div className="order-last min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-0">
        {back && <Link href={back.href} className="text-sm text-muted underline-offset-2 hover:underline">{back.label}</Link>}
        <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
      </div>
      {title !== "Bygglovsärenden" && <form action={search.action} role="search" className="relative ml-auto hidden w-64 md:block xl:w-80">
        {search.extra}
        <Search size={17} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden />
        <input type="search" name="q" aria-label="Sök ärende" placeholder="Sök fastighet, kund, nummer" className="field rounded-full pl-11 text-[0.9375rem]" />
      </form>}
      <div className="ml-auto flex items-center gap-2 md:ml-0">
        <Notifications unread={unread} items={rows.map((n) => ({ id: n.id, title: n.title, message: n.message, url: n.action_url, read: Boolean(n.read_at), when: ago(n.created_at) }))} />
        <button type="button" popoverTarget="konto" className="flex min-h-11 items-center gap-2.5 rounded-full border border-line py-1 pr-3 pl-1.5 hover:bg-canvas" aria-label={`Konto: ${user.name}`}>
          <span className="grid size-8 place-items-center rounded-full bg-pine-900 text-sm font-semibold text-white" aria-hidden>{user.name.split(" ").map((n) => n[0]).join("")}</span>
          <span className="hidden text-left leading-tight xl:block"><span className="block text-sm font-semibold">{user.name}</span><span className="block text-xs text-muted">{ROLE[user.role]}</span></span>
          <ChevronDown size={16} aria-hidden />
        </button>
        <div id="konto" popover="auto" className="corner-popover max-w-72 p-3">
          <p className="px-2 font-semibold">{user.name}</p>
          <p className="px-2 pb-3 text-sm text-muted">{user.email}<br />{ROLE[user.role]}</p>
          {config.demoMode && (
            <form action={signIn} className="border-t border-line pt-3">
              <p className="px-2 text-sm text-muted">Byt demoroll</p>
              {DEMO_ROLES.map(([email, label]) => <button key={email} name="email" value={email} className="block min-h-10 w-full rounded-lg px-2 text-left font-medium hover:bg-canvas">{label}</button>)}
            </form>
          )}
          <form action={logOut} className="mt-2 border-t border-line pt-2"><button className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 font-medium hover:bg-canvas"><LogOut size={16} aria-hidden />Logga ut</button></form>
        </div>
      </div>
    </header>
  );
}

export const DEMO_ROLES: [email: string, label: string][] = [
  ["anna@exempelhus.example", "Anna, ägare på Exempelhus"],
  ["erik@exempelhus.example", "Erik, projektledare på Exempelhus"],
  ["maja@exempelhus.example", "Maja, läsbehörighet på Exempelhus"],
  ["johan@demohem.example", "Johan, ägare på Demohem Väst"],
  ["petra@nordisk.example", "Petra, ägare på Nordisk Villademo"],
  ["lina@byggflode.example", "Lina, intern granskare"],
];
