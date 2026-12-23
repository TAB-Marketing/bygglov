"use client";

import { ArrowRight, Play } from "lucide-react";
import Link from "@/components/ui/link";
import { useState } from "react";
import { simulateInbound, type SimulationResult } from "@/app/actions";
import { SCENARIOS, type ScenarioContext } from "@/demo/scenarios";
import { MATCH_LABEL } from "@/domain/email-matching";
import { DemoSwitch } from "@/components/case/demo-switch";
import { EMAIL_CLASS, STATUS } from "@/domain/labels";
import type { CaseStatus } from "@/domain/types";
import { Badge, button, Empty, Facts } from "../ui/primitives";
import { useAction } from "../use-action";

export type SimCase = { id: string; label: string; status: CaseStatus; sender: string; context: ScenarioContext; hasNumber: boolean };

export function Simulator({ cases, initialCase }: { cases: SimCase[]; initialCase: string }) {
  const { run, pending } = useAction();
  const fill = (caseId: string, scenarioId: string) => {
    const c = cases.find((x) => x.id === caseId)!, s = SCENARIOS.find((x) => x.id === scenarioId)!;
    return { from: c.sender, to: "bygglov@byggflode.example", subject: s.subject(c.context), body: s.body(c.context) };
  };
  const [caseId, setCaseId] = useState(initialCase);
  const [scenario, setScenario] = useState(SCENARIOS[0]!.id);
  const [mail, setMail] = useState(() => fill(initialCase, SCENARIOS[0]!.id));
  const [result, setResult] = useState<SimulationResult | null>(null);
  const chosen = cases.find((c) => c.id === caseId)!;
  const current = SCENARIOS.find((s) => s.id === scenario)!;
  const choose = (c: string, s: string) => { setCaseId(c); setScenario(s); setMail(fill(c, s)); setResult(null); };
  const send = () => { setResult(null); run(() => simulateInbound(mail), { onDone: setResult }); };
  const needsNumber = !chosen.hasNumber && ["multi_supplement", "processing", "approved", "rejected"].includes(scenario);

  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <h2 className="text-[1.0625rem] font-semibold">Kommunens mejl</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="arende" className="font-medium">Fyll i uppgifter från</label><select id="arende" value={caseId} onChange={(e) => choose(e.target.value, scenario)} className="field mt-1">{cases.map((c) => <option key={c.id} value={c.id}>{c.label} · {STATUS[c.status].label}</option>)}</select></div>
          <div><label htmlFor="scenario" className="font-medium">Scenario</label><select id="scenario" value={scenario} onChange={(e) => choose(caseId, e.target.value)} className="field mt-1">{SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
        </div>
        <p className="rounded-xl bg-canvas px-4 py-3 text-sm"><span className="font-medium">Simuleringen ändrar demodata. Förväntat resultat: </span>{current.expects} {needsNumber && <span className="font-medium text-warning">Det valda ärendet saknar diarienummer, så mejlet kommer inte att kunna kopplas. Kör scenariot Diarienummer först.</span>}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="fran" className="font-medium">Avsändare</label><input id="fran" value={mail.from} onChange={(e) => setMail({ ...mail, from: e.target.value })} className="field mt-1" /></div>
          <div><label htmlFor="till" className="font-medium">Mottagare</label><input id="till" value={mail.to} onChange={(e) => setMail({ ...mail, to: e.target.value })} className="field mt-1" /></div>
        </div>
        <div><label htmlFor="simamne" className="font-medium">Ämne</label><input id="simamne" value={mail.subject} onChange={(e) => setMail({ ...mail, subject: e.target.value })} className="field mt-1" /></div>
        <div><label htmlFor="simtext" className="font-medium">Meddelande</label><textarea id="simtext" rows={12} value={mail.body} onChange={(e) => setMail({ ...mail, body: e.target.value })} className="field mt-1" /></div>
        <button disabled={pending} className={button("primary")}><Play size={17} aria-hidden />{pending ? "Tolkar mejlet…" : "Simulera inkommande mejl"}</button>
        <p className="text-sm text-muted">Valet av ärende fyller bara i texten. Systemet får inte veta vilket ärende du valde, utan måste hitta det själv.</p>
      </form>
      <section className="card p-5" aria-live="polite">
        <h2 className="mb-4 text-[1.0625rem] font-semibold">Vad systemet gjorde</h2>
        {pending ? <div className="space-y-3" role="status"><span className="sr-only">Tolkar mejlet</span>{[80, 60, 70].map((w) => <div key={w} className="h-5 animate-pulse rounded bg-raised" style={{ width: `${w}%` }} />)}</div>
          : !result ? <Empty title="Inget mejl är skickat ännu">Skicka ett mejl för att se hur det kopplas, tolkas och uppdaterar ärendet.</Empty>
          : <Result result={result} />}
      </section>
    </div>
  );
}

function Result({ result: r }: { result: SimulationResult }) {
  const p = r.parsed;
  const [tone, title, text] = r.duplicate ? ["bg-info-soft text-info", "Mejlet är redan behandlat", "Samma meddelande har kommit tidigare. Inga nya uppgifter eller händelser skapades."]
    : r.status === "processed" ? ["bg-success-soft text-success", "Ärendet är uppdaterat", p.summary]
    : r.status === "unmatched" ? ["bg-warning-soft text-warning", "Mejlet kunde inte kopplas", "Det ligger i den interna kön. Inget ärende är ändrat."] : ["bg-warning-soft text-warning", "Väntar på en människa", "Ärendets status är inte ändrad."];
  return (
    <div className="space-y-5">
      <div className={`rounded-2xl p-4 ${tone}`}><p className="text-lg font-semibold">{title}</p><p>{text}</p>{r.reviewReasons.length > 0 && <ul className="mt-2 list-disc pl-5">{r.reviewReasons.map((x) => <li key={x}>{x}</li>)}</ul>}</div>
      <Facts items={[
        ["Ärende", r.caseLabel], ["Hittat via", r.method && MATCH_LABEL[r.method]],
        ["Innehåll", <span key="c" className="flex flex-wrap gap-1.5">{(p.events.length ? p.events : ["unknown"]).map((e) => <Badge key={e} tone={EMAIL_CLASS[e]!.tone}>{EMAIL_CLASS[e]!.label}</Badge>)}</span>],
        ["Diarienummer", p.municipalCaseNumber], ["Tidsfrist", p.deadline], ["Status nu", r.statusAfter && <Badge tone={STATUS[r.statusAfter as CaseStatus].tone}>{STATUS[r.statusAfter as CaseStatus].label}</Badge>],
        ["Skapade uppgifter", !r.duplicate && r.tasks.length > 0 && <ul className="list-disc pl-5">{r.tasks.map((t) => <li key={t}>{t}</li>)}</ul>],
      ]} />
      {p.evidence.length > 0 && <div><h3 className="text-sm text-muted">Bygger på de här meningarna</h3><ul className="mt-1 space-y-1.5">{[...new Set(p.evidence.map((e) => e.quote))].map((q) => <li key={q} className="rounded-lg bg-canvas px-3 py-2">”{q}”</li>)}</ul></div>}
      <div className="flex flex-wrap gap-2">
        {(r.status === "pending_review" || r.status === "unmatched") && <Link href={`/admin/inbox?mejl=${r.emailId}`} className={button("primary", "sm")}>Hantera mejlet<ArrowRight size={15} aria-hidden /></Link>}
        {r.caseId && r.status === "processed" && <DemoSwitch caseId={r.caseId} label="Visa resultatet som byggföretag" />}
        {r.caseId && <Link href={`/admin/reviews/${r.caseId}?flik=historik`} className={button("outline", "sm")}>Öppna ärendet</Link>}
      </div>
      <details><summary className="text-sm font-medium">Visa tolkningen som JSON</summary><pre className="mt-2 max-h-80 overflow-auto rounded-xl bg-pine-950 p-4 text-xs text-white">{JSON.stringify(p, null, 2)}</pre></details>
    </div>
  );
}
