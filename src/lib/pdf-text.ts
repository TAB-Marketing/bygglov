import "server-only";

/** Läser textlagret i en PDF. Skannade ritningar saknar text och ger en tom sträng. */
export async function readPdf(bytes: Uint8Array): Promise<{ text: string; pageCount: number }> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const parts: string[] = [];
    for (let n = 1; n <= Math.min(pdf.numPages, 20); n++) {
      const content = await (await pdf.getPage(n)).getTextContent();
      parts.push(content.items.map((item) => ("str" in item ? item.str : "")).join(" "));
    }
    return { text: parts.join("\n").replaceAll("\u0000", "").slice(0, 50_000), pageCount: pdf.numPages };
  } finally {
    await task.destroy();
  }
}
