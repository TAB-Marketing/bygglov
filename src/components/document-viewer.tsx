"use client";

import { ChevronLeft, ChevronRight, Download, Maximize, Minimize, ZoomIn, ZoomOut } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useRef, useState } from "react";
import { button } from "./ui/primitives";

/** Visar PDF och bilder på samma sätt i alla webbläsare, även mobila som saknar inbyggd PDF-visning. */
export function DocumentViewer({ id, name, mimeType, page: startPage = 1 }: { id: string; name: string; mimeType: string; page?: number }) {
  const url = `/api/documents/${id}`;
  const isPdf = mimeType === "application/pdf";
  const panel = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const sync = () => setExpanded(document.fullscreenElement === panel.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(startPage);
  const [zoom, setZoom] = useState(1);
  const [state, setState] = useState<"loading" | "ready" | "error">(isPdf ? "loading" : "ready");

  useEffect(() => {
    if (!isPdf) return;
    let cancelled = false;
    let destroy = () => {};
    void (async () => {
      try {
        const lib = await import("pdfjs-dist");
        lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const task = lib.getDocument({ url, verbosity: 0 });
        destroy = () => void task.destroy();
        const loaded = await task.promise;
        if (!cancelled) setPdf(loaded);
      } catch { if (!cancelled) setState("error"); }
    })();
    return () => { cancelled = true; destroy(); };
  }, [isPdf, url]);

  useEffect(() => {
    if (!pdf || !canvas.current) return;
    let cancelled = false;
    let stop = () => {};
    void (async () => {
      try {
        const p = await pdf.getPage(Math.min(page, pdf.numPages));
        if (cancelled || !canvas.current) return;
        // Ritas i hög upplösning och skalas med CSS, så att tunna linjer förblir skarpa.
        const viewport = p.getViewport({ scale: Math.min(3200, 1800 * zoom) / p.getViewport({ scale: 1 }).width });
        canvas.current.width = viewport.width;
        canvas.current.height = viewport.height;
        const task = p.render({ canvas: canvas.current, viewport });
        stop = () => task.cancel();
        await task.promise;
        if (!cancelled) setState("ready");
      } catch (error) { if (!cancelled && (error as Error).name !== "RenderingCancelledException") setState("error"); }
    })();
    return () => { cancelled = true; stop(); };
  }, [pdf, page, zoom]);

  const pages = pdf?.numPages ?? 1;
  return (
    <div ref={panel} className="flex h-full min-h-0 flex-col fullscreen:bg-white fullscreen:p-4">
      <div className="flex flex-wrap items-center gap-1 pb-3">
        <p className="mr-auto min-w-0 truncate text-sm font-medium" title={name}>{name}</p>
        <div className="flex items-center gap-1">
        {pages > 1 && <>
          <button type="button" className={button("ghost", "icon")} disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Föregående sida"><ChevronLeft size={18} aria-hidden /></button>
          <span className="text-sm tabular-nums" aria-live="polite">Sida {page} av {pages}</span>
          <button type="button" className={button("ghost", "icon")} disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Nästa sida"><ChevronRight size={18} aria-hidden /></button>
        </>}
        <button type="button" className={button("ghost", "icon")} disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)} aria-label="Zooma ut"><ZoomOut size={18} aria-hidden /></button>
        <span className="w-12 text-center text-sm tabular-nums">{Math.round(zoom * 100)} %</span>
        <button type="button" className={button("ghost", "icon")} disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.5)} aria-label="Zooma in"><ZoomIn size={18} aria-hidden /></button>
        <button type="button" className={button("ghost", "icon")} aria-label={expanded ? "Avsluta helskärm" : "Visa i helskärm"}
          onClick={() => { if (expanded) void document.exitFullscreen(); else if (!document.fullscreenEnabled) window.open(url, "_blank", "noopener"); else void panel.current?.requestFullscreen().catch(() => window.open(url, "_blank", "noopener")); }}>
          {expanded ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
        <a href={`${url}?ladda-ned`} className={button("ghost", "icon")} aria-label="Ladda ned"><Download size={18} aria-hidden /></a>
        </div>
      </div>
      <div className="relative min-h-64 flex-1 overflow-auto rounded-xl bg-raised p-3" tabIndex={0} role="region" aria-label={`Förhandsvisning av ${name}`}>
        {state === "loading" && <p className="absolute inset-0 grid place-items-center text-muted" role="status">Öppnar handlingen…</p>}
        {state === "error" && <p className="absolute inset-0 grid place-items-center p-6 text-center" role="alert">Handlingen kunde inte visas. Ladda ned den i stället.</p>}
        {isPdf ? <canvas ref={canvas} style={{ width: `${zoom * 100}%`, visibility: state === "ready" ? "visible" : "hidden" }} className="block max-w-none bg-white shadow-sm" />
          // eslint-disable-next-line @next/next/no-img-element -- privat fil bakom behörighetskontroll, ska inte gå via bildoptimeraren
          : <img src={url} alt={name} style={{ width: `${zoom * 100}%` }} className="block max-w-none bg-white shadow-sm" />}
      </div>
    </div>
  );
}
