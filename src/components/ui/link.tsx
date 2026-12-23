"use client";

import NextLink, { useLinkStatus } from "next/link";
import { useState, type ComponentProps } from "react";

/** Visar direkt att klicket togs emot, medan servern tar fram sidan. */
function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="nav-progress" aria-hidden /> : null;
}

/**
 * Länk som hämtar sidan i förväg först när man är på väg att klicka. En lista kan ha dussintals länkar,
 * och att hämta alla på en gång skulle starta ett serveranrop för var och en. Menyn använder prefetch="auto".
 */
export default function Link({ prefetch, children, onPointerEnter, onFocus, onTouchStart, ...rest }: ComponentProps<typeof NextLink>) {
  const [near, setNear] = useState(false);
  return (
    <NextLink {...rest} prefetch={prefetch ?? (near ? "auto" : false)}
      onPointerEnter={(e) => { setNear(true); onPointerEnter?.(e); }}
      onFocus={(e) => { setNear(true); onFocus?.(e); }}
      onTouchStart={(e) => { setNear(true); onTouchStart?.(e); }}>
      {children}<Pending />
    </NextLink>
  );
}
