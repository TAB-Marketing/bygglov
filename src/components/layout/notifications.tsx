"use client";

import { Bell } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { markNotificationsRead } from "@/app/actions";
import { button } from "@/components/ui/primitives";
import { CHANGED, useAction } from "@/components/use-action";

const BUSY_MS = 1000;
const IDLE_MS = 12000;

export type Notification = { id: string; title: string; message: string; url: string; read: boolean; when: string };

export function Notifications({ items, unread }: { items: Notification[]; unread: number }) {
  const { run } = useAction();
  const router = useRouter();
  return (
    <>
      <button type="button" popoverTarget="notifications" className={button("outline", "icon", "relative size-11")} aria-label={unread ? `Notiser, ${unread} olästa` : "Notiser"}>
        <Bell size={19} strokeWidth={1.8} aria-hidden />
        {unread > 0 && <span className="absolute -top-1 -right-1 min-w-5 rounded-full bg-danger px-1 text-center text-xs leading-5 font-semibold text-white" aria-hidden>{unread}</span>}
      </button>
      <div id="notifications" popover="auto" className="corner-popover p-2">
        <div className="flex items-center justify-between px-3 py-2">
          <h2 className="font-semibold">Notiser</h2>
          {unread > 0 && <button type="button" className={button("ghost", "sm")} onClick={() => run(() => markNotificationsRead())}>Markera alla som lästa</button>}
        </div>
        {items.length === 0 && <p className="px-3 pb-4 text-muted">Du har inga notiser.</p>}
        <ul>
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" className="flex w-full gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-canvas"
                onClick={(e) => { e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover(); router.push(n.url); if (!n.read) run(() => markNotificationsRead(n.id)); }}>
                <span className={`mt-2 size-2 shrink-0 rounded-full ${n.read ? "bg-transparent" : "bg-pine-700"}`} aria-hidden />
                <span className="min-w-0"><span className="block font-medium">{n.title}{!n.read && <span className="sr-only"> (oläst)</span>}</span><span className="block text-sm text-muted">{n.message}</span><span className="block text-sm text-muted">{n.when}</span></span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

/** Hämtar om sidan när något har ändrats på servern. Frågar tätt under en granskning, annars sällan, och pausar i bakgrundsflikar. */
export function LiveRefresh() {
  const router = useRouter();
  useEffect(() => {
    const seen = new Map<string, string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    let inFlight = false;
    const check = async () => {
      if (inFlight || stopped) return;
      inFlight = true;
      clearTimeout(timer);
      let wait = IDLE_MS;
      if (!document.hidden) {
        try {
          const response = await fetch("/api/pulse");
          if (!stopped && response.ok) {
            const { data } = (await response.json()) as { data: { value: string; busy: boolean; source: string } };
            const last = seen.get(data.source);
            if (last !== undefined && last !== data.value) router.refresh();
            seen.set(data.source, data.value);
            if (data.busy) wait = BUSY_MS;
          }
        } catch { /* tillfälligt nätfel, försök igen nästa gång */ }
      }
      clearTimeout(timer);
      inFlight = false;
      if (!stopped) timer = setTimeout(check, wait);
    };
    const wake = () => { if (!document.hidden) void check(); };
    void check();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener(CHANGED, wake);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", wake); window.removeEventListener(CHANGED, wake); };
  }, [router]);
  return null;
}
