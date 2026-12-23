import type { Metadata } from "next";
import clsx from "clsx";
import Link from "@/components/ui/link";
import { MailList, MailView } from "@/components/mail";
import { PageHeader } from "@/components/layout/shell";
import { Empty } from "@/components/ui/primitives";
import { getDb } from "@/db/client";
import { requirePortalUser } from "@/lib/session";
import { listEmails, type EmailItem } from "@/services/queries";

export const metadata: Metadata = { title: "Inkorg" };

const FOLDERS: Record<string, { label: string; test: (e: EmailItem) => boolean }> = {
  alla: { label: "Alla", test: () => true },
  kommunen: { label: "Från kommunen", test: (e) => e.direction === "inbound" },
  kompletteringar: { label: "Kompletteringar", test: (e) => Boolean(e.result?.events.includes("supplementation_request")) },
  beslut: { label: "Beslut", test: (e) => Boolean(e.result?.events.some((x) => x.startsWith("decision"))) },
  skickade: { label: "Skickade", test: (e) => e.direction === "outbound" },
};

export default async function InboxPage({ searchParams }: PageProps<"/inbox">) {
  const user = await requirePortalUser();
  const all = await listEmails(await getDb(), { organizationId: user.organizationId, internal: false });
  const { mapp, mejl } = await searchParams;
  const folder = typeof mapp === "string" && FOLDERS[mapp] ? mapp : "alla";
  const emails = all.filter(FOLDERS[folder]!.test);
  const chosen = emails.find((e) => e.id === mejl);
  const active = chosen ?? emails[0];
  return (
    <>
      <PageHeader title="Inkorg" subtitle="Mejl till och från kommunen och dina slutkunder." />
      <div className="card p-4">
        <nav aria-label="Mappar" className="mb-4 flex flex-wrap gap-1.5">
          {Object.entries(FOLDERS).map(([key, f]) => <Link key={key} href={`/inbox?mapp=${key}`} aria-current={key === folder ? "true" : undefined} className={clsx("inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-medium", key === folder ? "bg-pine-900 text-white" : "bg-canvas hover:bg-raised")}>{f.label}<span className={key === folder ? "text-white/80" : "text-muted"}>{all.filter(f.test).length}</span></Link>)}
        </nav>
        {!active ? <Empty title="Mappen är tom" /> : (
          <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
            <div className={clsx("lg:max-h-[70dvh] lg:overflow-y-auto lg:border-r lg:border-line lg:pr-3", chosen && "max-lg:hidden")}><MailList emails={emails} activeId={active.id} href={(id) => `/inbox?mapp=${folder}&mejl=${id}`} /></div>
            <div className={clsx("min-w-0 p-1 lg:p-3", !chosen && "max-lg:hidden")}>
              <Link href={`/inbox?mapp=${folder}`} className="mb-4 inline-block font-medium underline underline-offset-4 lg:hidden">Tillbaka till listan</Link>
              <MailView email={active} caseHref={active.case_id && `/cases/${active.case_id}`} />
            </div>
          </div>
        )}
      </div>
    </>
  );
}
