"use client";

import Link from "@/components/ui/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { updateCase } from "@/app/actions";
import { button } from "@/components/ui/primitives";
import { useAction } from "@/components/use-action";
import { PROJECT_TYPES, type ProjectType } from "@/domain/labels";
import { LABEL, validate, type Field, type Values } from "./new-case-form";

const SECTIONS: { title: string; fields: Field[] }[] = [
  { title: "Fastighet", fields: ["propertyDesignation", "propertyAddress", "postalCode", "city", "municipalityId"] },
  { title: "Projekt", fields: ["title", "projectType", "houseModel", "externalReference", "assignedTo", "description"] },
  { title: "Slutkund", fields: ["firstName", "lastName", "email", "phone"] },
];
const LOCKED: Field[] = ["propertyDesignation", "propertyAddress", "postalCode", "city", "municipalityId", "projectType", "firstName", "lastName"];
const SIGNED: Field[] = ["propertyDesignation", "projectType", "firstName", "lastName"];
const REVIEWED: Field[] = ["propertyDesignation", "projectType", "municipalityId"];
const REQUIRED: Field[] = ["propertyDesignation", "municipalityId", "title", "projectType", "assignedTo", "firstName", "lastName", "email"];

export function EditCaseForm({ caseId, initial, municipalities, members, locked, authorization }: {
  caseId: string; initial: Values; municipalities: { id: string; name: string }[]; members: { id: string; name: string }[]; locked: boolean; authorization: string | null;
}) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const router = useRouter();
  const { run, pending } = useAction();
  const changed = (fields: Field[]) => fields.some((f) => values[f].trim() !== initial[f]);
  const live = authorization === "signed" || authorization === "pending";
  const consequences = [
    live && (changed(SIGNED) || (authorization === "pending" && changed(["email"]))) && "Fullmakten slutar gälla och behöver skickas för signering på nytt.",
    changed(REVIEWED) && "Handlingarna behöver granskas på nytt mot de nya uppgifterna.",
  ].filter(Boolean);

  const submit = () => {
    const all = SECTIONS.flatMap((s) => s.fields).filter((f) => !(locked && LOCKED.includes(f)));
    const found = Object.fromEntries(all.map((f) => [f, validate(f, values[f])] as const).filter(([, e]) => e)) as Partial<Record<Field, string>>;
    setErrors(found);
    const first = all.find((f) => found[f]);
    if (first) { document.getElementById(first)?.focus(); return; }
    run(() => updateCase(caseId, { ...values, projectType: values.projectType as ProjectType }), {
      success: (r) => r.authorizationRevoked ? "Sparat. Skicka fullmakten på nytt." : "Uppgifterna är sparade", onDone: () => router.push(`/cases/${caseId}`),
    });
  };
  const options: Partial<Record<Field, { value: string; label: string }[]>> = {
    municipalityId: municipalities.map((m) => ({ value: m.id, label: m.name })), assignedTo: members.map((m) => ({ value: m.id, label: m.name })),
    projectType: Object.entries(PROJECT_TYPES).map(([value, t]) => ({ value, label: t.label })),
  };
  const input = (field: Field) => {
    const shared = {
      id: field, name: field, value: values[field], disabled: locked && LOCKED.includes(field), className: "field mt-1.5 disabled:bg-raised disabled:text-muted", "aria-invalid": errors[field] ? true : undefined,
      "aria-describedby": errors[field] ? `${field}-fel` : undefined, onChange: (e: { target: { value: string } }) => { setValues({ ...values, [field]: e.target.value }); setErrors({ ...errors, [field]: undefined }); },
    };
    return (
      <div key={field} className={field === "description" ? "sm:col-span-2" : undefined}>
        <label htmlFor={field} className="font-medium">{LABEL[field]}{!REQUIRED.includes(field) && <span className="font-normal text-muted"> (valfritt)</span>}</label>
        {options[field] ? <select {...shared}>{!values[field] && <option value="">Välj</option>}{options[field].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
          : field === "description" ? <textarea {...shared} rows={3} /> : <input {...shared} type={field === "email" ? "email" : "text"} autoComplete="off" />}
        {errors[field] && <p id={`${field}-fel`} className="mt-1 text-sm font-medium text-danger">{errors[field]}</p>}
      </div>
    );
  };
  return (
    <form className="card mx-auto max-w-3xl space-y-8 p-5 sm:p-8" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
      {locked && <p className="rounded-xl bg-info-soft px-4 py-3 text-info">Ansökan är inskickad. Uppgifter som står i ansökan och fullmakten går därför inte att ändra här.</p>}
      {SECTIONS.map((s) => <section key={s.title}><h2 className="mb-4 text-xl font-semibold">{s.title}</h2><div className="grid gap-5 sm:grid-cols-2">{s.fields.map(input)}</div></section>)}
      <div role="status">{consequences.length > 0 && <ul className="list-disc rounded-xl bg-warning-soft py-3 pr-4 pl-9 text-warning">{consequences.map((c) => <li key={String(c)}>{c}</li>)}</ul>}</div>
      <div className="flex justify-end gap-3"><Link href={`/cases/${caseId}`} className={button("outline")}>Avbryt</Link><button disabled={pending} className={button("primary")}>{pending ? "Sparar…" : "Spara"}</button></div>
    </form>
  );
}
