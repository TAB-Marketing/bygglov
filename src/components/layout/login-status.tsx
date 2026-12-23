"use client";

import { useFormStatus } from "react-dom";

export function LoginStatus() {
  const { pending } = useFormStatus();
  return <p role="status" className="text-sm font-medium text-pine-900">{pending && "Öppnar arbetsytan och hämtar dina ärenden…"}</p>;
}
