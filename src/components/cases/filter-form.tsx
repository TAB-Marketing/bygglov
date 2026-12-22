"use client";

import { usePathname, useRouter } from "next/navigation";
import { useRef, type ReactNode } from "react";

/** Vanligt GET-formulär som skickas direkt vid ändring. Adressen går att dela och spara. */
export function FilterForm({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const ref = useRef<HTMLFormElement>(null);
  const submit = () => {
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(ref.current!)) if (typeof v === "string" && v) params.set(k, v);
    router.replace(`${path}${params.size ? `?${params}` : ""}`, { scroll: false });
  };
  return <form ref={ref} role="search" onSubmit={(e) => { e.preventDefault(); submit(); }} onChange={(e) => { if ((e.target as HTMLElement).tagName === "SELECT") submit(); }} className="flex flex-wrap gap-2">{children}</form>;
}
