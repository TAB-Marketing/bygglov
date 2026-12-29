"use client";

import { useFormStatus } from "react-dom";
import { ArrowRight } from "lucide-react";
import { switchDemoCase } from "@/app/actions";
import { button } from "@/components/ui/primitives";

function SwitchButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return <button disabled={pending} className={button("dark", "md")}>
    {pending ? "Byter vy…" : label}<ArrowRight size={16} aria-hidden />
  </button>;
}

export function DemoSwitch({ caseId, label }: { caseId: string; label: string }) {
  return <form action={switchDemoCase.bind(null, caseId)}><SwitchButton label={label} /></form>;
}
