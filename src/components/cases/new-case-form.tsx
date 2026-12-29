"use client";

import clsx from "clsx";
import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createCase } from "@/app/actions";
import { button } from "@/components/ui/primitives";
import { useAction } from "@/components/use-action";
import { PROJECT_TYPES, type ProjectType } from "@/domain/labels";

export type Field = "propertyDesignation" | "propertyAddress" | "postalCode" | "city" | "municipalityId" | "title" | "projectType" | "houseModel" | "description" | "externalReference" | "assignedTo" | "firstName" | "lastName" | "email" | "phone";
export type Values = Record<Field, string>;
const GROUPS: { title: string; fields: Field[] }[] = [
  { title: "Fastighet", fields: ["propertyDesignation", "propertyAddress", "postalCode", "city", "municipalityId"] },
  { title: "Projekt", fields: ["title", "projectType", "houseModel", "description", "externalReference", "assignedTo"] },
  { title: "Slutkund", fields: ["firstName", "lastName", "email", "phone"] },

];
const STEPS = [
  { title: "Uppgifter", fields: GROUPS.flatMap((group) => group.fields) },
  { title: "Kontrollera och skapa", fields: [] },
];
export const LABEL: Record<Field, string> = {
  propertyDesignation: "Fastighetsbeteckning", propertyAddress: "Gatuadress", postalCode: "Postnummer", city: "Ort", municipalityId: "Kommun", title: "Projektnamn", projectType: "Typ av åtgärd",
  houseModel: "Husmodell", description: "Beskrivning", externalReference: "Ert projektnummer", assignedTo: "Ansvarig projektledare", firstName: "Förnamn", lastName: "Efternamn", email: "E-postadress", phone: "Telefonnummer",
};


export function validate(field: Field, v: string): string | null {
  const value = v.trim();
  switch (field) {
    case "propertyDesignation": return !value ? "Ange fastighetsbeteckningen." : /^\p{L}.*\s(?:\S*\d+|S|GA):\d+$/u.test(value) ? null : "Skriv beteckningen med trakt och nummer, till exempel Hovås 12:34.";
    case "postalCode": return !value || /^\d{3} ?\d{2}$/.test(value) ? null : "Skriv postnumret med fem siffror.";
    case "municipalityId": return value ? null : "Välj kommun.";
    case "title": return value.length >= 2 ? null : "Ange ett projektnamn.";
    case "projectType": return value ? null : "Välj typ av åtgärd.";
    case "assignedTo": return value ? null : "Välj ansvarig.";
    case "firstName": return value ? null : "Ange förnamn.";
    case "lastName": return value ? null : "Ange efternamn.";
    case "email": return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : "Skriv en giltig e-postadress. Fullmakten skickas dit.";
    default: return null;
  }
}

export function NewCaseForm({ municipalities, members, requirements, userId }: {
  municipalities: { id: string; name: string }[]; members: { id: string; name: string }[]; requirements: Record<string, { label: string; required: boolean }[]>; userId: string;
}) {
  const draftKey = "byggflode-nytt-arende:" + userId;
  const empty = (): Values => ({ ...(Object.fromEntries(Object.keys(LABEL).map((k) => [k, ""])) as Values), assignedTo: members.some((m) => m.id === userId) ? userId : "" });
  const [values, setValues] = useState<Values>(empty);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [step, setStep] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const router = useRouter();
  const { run, pending } = useAction();

  // Påbörjade uppgifter överlever en omladdning men lämnar aldrig fliken.
  useEffect(() => {
    const saved = sessionStorage.getItem(draftKey);
    if (saved) try { setValues((v) => ({ ...v, ...(JSON.parse(saved) as Partial<Values>) })); } catch { sessionStorage.removeItem(draftKey); }
  }, [draftKey]);

  const set = (field: Field, value: string) => {
    const next = { ...values, [field]: value };
    setValues(next);
    sessionStorage.setItem(draftKey, JSON.stringify(next));
    if (errors[field]) setErrors((e) => ({ ...e, [field]: validate(field, value) ?? undefined }));
  };
  const goTo = (n: number, field?: Field) => {
    setStep(n);
    requestAnimationFrame(() => {
      const target = field ? document.getElementById(field) : heading.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    });
  };
  const demoMunicipality = municipalities.find((m) => m.name === "Göteborg");
  const useExample = () => {
    if (!demoMunicipality) return;
    const number = Math.floor(Math.random() * 9000) + 1000;
    const sample = { ...empty(), municipalityId: demoMunicipality.id, propertyDesignation: `Exempeltomten 7:${number}`,
      title: `Villa Exempel ${number}`, projectType: "new_single_family_house", firstName: "Kim", lastName: "Exempel", email: "kim@slutkund.example" };
    setValues(sample);
    sessionStorage.setItem(draftKey, JSON.stringify(sample));
    setErrors({});
    goTo(1);
  };
  const next = () => {
    const found = Object.fromEntries(STEPS[step]!.fields.map((f) => [f, validate(f, values[f])] as const).filter(([, e]) => e)) as Partial<Record<Field, string>>;
    setErrors(found);
    const first = STEPS[step]!.fields.find((f) => found[f]);
    if (first) {
      const el = document.getElementById(first);
      const details = el?.closest("details");
      if (details) details.open = true;
      el?.focus();
    }
    else goTo(step + 1);
  };
  const submit = () => run(() => createCase({ ...values, projectType: values.projectType as ProjectType }), {
    success: (c) => `Ärende ${c.caseNumber} är skapat`,
    onDone: (c) => { sessionStorage.removeItem(draftKey); router.push(`/cases/${c.id}?flik=handlingar`); },
  });

  const input = (field: Field, o: { optional?: boolean; hint?: string; type?: string; className?: string; options?: { value: string; label: string }[]; area?: boolean; inputMode?: "numeric" } = {}) => {
    const shared = {
      id: field, name: field, value: values[field], className: "field mt-1.5", "aria-invalid": errors[field] ? true : undefined, "aria-describedby": [errors[field] && `${field}-fel`, o.hint && `${field}-tips`].filter(Boolean).join(" ") || undefined,
      onChange: (e: { target: { value: string } }) => set(field, e.target.value),
      onBlur: () => { if (values[field]) setErrors((e) => ({ ...e, [field]: validate(field, values[field]) ?? undefined })); },
    };
    return (
      <div className={o.className}>
        <label htmlFor={field} className="font-medium">{LABEL[field]}{o.optional && <span className="font-normal text-muted"> (valfritt)</span>}</label>
        {o.options ? <select {...shared}><option value="">Välj</option>{o.options.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select>
          : o.area ? <textarea {...shared} rows={3} /> : <input {...shared} type={o.type ?? "text"} inputMode={o.inputMode} autoComplete="off" />}
        {o.hint && <p id={`${field}-tips`} className="mt-1 text-sm text-muted">{o.hint}</p>}
        {errors[field] && <p id={`${field}-fel`} className="mt-1 text-sm font-medium text-danger">{errors[field]}</p>}
      </div>
    );
  };
  const display = (f: Field) => f === "municipalityId" ? municipalities.find((m) => m.id === values[f])?.name : f === "assignedTo" ? members.find((m) => m.id === values[f])?.name : f === "projectType" ? PROJECT_TYPES[values[f] as ProjectType]?.label : values[f];
  const docs = requirements[`${values.municipalityId}:${values.projectType}`];

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <ol className="card flex gap-1 p-2" aria-label="Steg">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex-1">
            <button type="button" disabled={i >= step} onClick={() => goTo(i)} aria-current={i === step ? "step" : undefined}
              className={clsx("flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-2 text-sm font-medium disabled:cursor-default", i === step ? "bg-pine-900 text-white" : i < step ? "hover:bg-canvas" : "text-muted")}>
              <span className={clsx("grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold", i < step ? "bg-lime text-pine-950" : i === step ? "bg-white text-pine-950" : "bg-raised")}>{i < step ? <Check size={14} aria-label="Klart" /> : i + 1}</span>
              <span className="max-sm:sr-only">{s.title}</span>
            </button>
          </li>
        ))}
      </ol>
      <form className="card p-5 sm:p-8" noValidate onSubmit={(e) => { e.preventDefault(); if (step === 1) submit(); else next(); }}>
        <h2 ref={heading} tabIndex={-1} className="mb-1 text-xl font-semibold outline-none scroll-mt-24">{STEPS[step]!.title}</h2>
        <p className="mb-5 text-sm text-muted">{step === 0 ? "Uppgifterna sparas i den här fliken. Använd påhittade uppgifter i demon." : "Kontrollera uppgifterna. I nästa steg lägger du till ritningar. Inget skickas till kommunen nu."}</p>
        {step === 0 && <div className="space-y-6">
          {demoMunicipality && !Object.entries(values).some(([key, value]) => key !== "assignedTo" && value) &&
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-pine-100 p-4">
              <p className="text-sm">Vill du prova utan att skriva in uppgifter?</p>
              <button type="button" className={button("dark","sm")} onClick={useExample}>Fyll i ett exempel</button>
            </div>}
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-lg font-semibold">Vad ska byggas och var?</legend>
            {input("propertyDesignation", { hint: "Till exempel Hovås 12:34" })}
            {input("municipalityId", { options: municipalities.map((m) => ({ value: m.id, label: m.name })) })}
            {input("projectType", { options: Object.entries(PROJECT_TYPES).map(([value, t]) => ({ value, label: t.label })) })}
            {input("title", { hint: "Ett namn du känner igen, t.ex. Villa Hovås" })}
          </fieldset>
          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-3 text-lg font-semibold">Vem ska skriva under fullmakten?</legend>
            {input("firstName")}{input("lastName")}
            {input("email", { type: "email", hint: "Du väljer själv när fullmakten ska skickas." })}
            {input("assignedTo", { options: members.map((m) => ({ value: m.id, label: m.name })) })}
          </fieldset>
          <details className="rounded-xl border border-line p-4">
            <summary className="font-medium">Adress, husmodell och fler uppgifter (valfritt)</summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {input("propertyAddress")}{input("postalCode", { inputMode: "numeric" })}{input("city")}{input("phone", { type: "tel" })}
              {input("houseModel")}{input("externalReference")}{input("description", { area: true, className: "sm:col-span-2" })}
            </div>
          </details>
        </div>}
        {step === 1 && <div className="space-y-6">
          {GROUPS.map((s) => (
            <section key={s.title}>
              <div className="mb-2 flex items-center justify-between border-b border-line pb-2"><h3 className="font-semibold">{s.title}</h3><button type="button" onClick={() => goTo(0, s.fields[0])} className={button("ghost", "sm")} aria-label={`Ändra ${s.title.toLowerCase()}`}>Ändra</button></div>
              <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">{s.fields.filter((f) => values[f]).map((f) => <div key={f}><dt className="text-sm text-muted">{LABEL[f]}</dt><dd className="font-medium">{display(f)}</dd></div>)}</dl>
            </section>
          ))}
          {docs && <section><h3 className="mb-2 border-b border-line pb-2 font-semibold">Handlingar du behöver</h3><ul className="grid gap-1.5 sm:grid-cols-2">{docs.map((d) => <li key={d.label}>{d.label}{!d.required && <span className="text-muted"> (om det finns)</span>}</li>)}</ul><p className="mt-2 text-sm text-muted">Listan är demonstrationsdata och inte kommunens verkliga krav.</p></section>}
        </div>}
        <div className="mt-8 flex justify-between gap-3">
          {step > 0 ? <button type="button" className={button("outline")} onClick={() => goTo(step - 1)}>Tillbaka</button> : <span />}
          <button className={button("primary")} disabled={pending}>{step < 1 ? "Fortsätt" : pending ? "Skapar…" : "Skapa bygglovsärende"}</button>
        </div>
      </form>
    </div>
  );
}
