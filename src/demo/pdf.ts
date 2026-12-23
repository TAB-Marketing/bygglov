import { deflateSync } from "node:zlib";
import { PDFDocument, StandardFonts, type PDFFont } from "pdf-lib";

/**
 * Liten PDF-skrivare för demohandlingarna. Ritkommandona skrivs direkt som text, vilket är många gånger
 * snabbare än ett objekt per streck. Det märks, eftersom exempeldatan skapar runt 200 filer vid start.
 */
export type Pdf = { bytes: Uint8Array; text: string };
export type Color = readonly [r: number, g: number, b: number];
export type Point = readonly [x: number, y: number];

export const INK: Color = [0.1, 0.12, 0.12];
export const SOFT: Color = [0.4, 0.44, 0.43];
export const FAINT: Color = [0.72, 0.75, 0.74];
export const RED: Color = [0.72, 0.2, 0.2];
export const WHITE: Color = [1, 1, 1];

let metrics: Promise<{ regular: PDFFont; bold: PDFFont }> | undefined;
/** Teckenbredderna läses en gång. Typsnitten bäddas inte in, eftersom alla PDF-läsare har dem. */
const loadMetrics = () => (metrics ??= PDFDocument.create().then(async (d) => ({ regular: await d.embedFont(StandardFonts.Helvetica), bold: await d.embedFont(StandardFonts.HelveticaBold) })));

/** Standardtypsnitten klarar bara Latin-1. Andra tecken byts mot ? i stället för att stoppa flödet. */
export const latin = (text: string) => text.replace(/[–—]/g, "-").replace(/[”“]/g, '"').replace(/’/g, "'").replace(/[^\n\u0020-\u007e\u00a0-\u00ff]/g, "?");
const n = (v: number) => String(Math.round(v * 100) / 100);

type TextOptions = { size?: number; bold?: boolean; color?: Color; angle?: number; align?: "left" | "center" | "right"; halo?: boolean };

export class Sheet {
  private readonly ops: string[] = [];
  private readonly words: string[] = [];
  /** Under 1 bleknar allt som ritas, för exempel på en dålig skanning. */
  contrast = 1;
  private constructor(readonly width: number, readonly height: number, private readonly fonts: { regular: PDFFont; bold: PDFFont }) {}

  static async create(width: number, height: number) { return new Sheet(width, height, await loadMetrics()); }

  private color(c: Color) { return c.map((v) => n(1 - (1 - v) * this.contrast)).join(" "); }
  private paint(path: string, w: number, fill?: Color, stroke: Color = INK, dash?: number[]) {
    const set = `${w} w [${dash?.join(" ") ?? ""}] 0 d ${this.color(stroke)} RG${fill ? ` ${this.color(fill)} rg` : ""}`;
    this.ops.push(`${set} ${path} ${fill ? (w > 0 ? "B" : "f") : "S"}`);
  }
  private path(points: readonly Point[], close: boolean) { return points.map(([x, y], i) => `${n(x)} ${n(y)} ${i ? "l" : "m"}`).join(" ") + (close ? " h" : ""); }

  textWidth(value: string, size: number, bold = false) { return (bold ? this.fonts.bold : this.fonts.regular).widthOfTextAtSize(latin(value), size); }
  text(raw: string, x: number, y: number, o: TextOptions = {}) {
    const value = latin(raw);
    const size = o.size ?? 9;
    const a = ((o.angle ?? 0) * Math.PI) / 180;
    const width = this.textWidth(value, size, o.bold);
    const shift = o.align === "center" ? width / 2 : o.align === "right" ? width : 0;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const [px, py] = [x - shift * cos, y - shift * sin];
    if (o.halo) {
      const corner = (u: number, v: number): Point => [px + u * cos - v * sin, py + u * sin + v * cos];
      this.poly([corner(-2, -size * 0.25), corner(width + 2, -size * 0.25), corner(width + 2, size * 0.85), corner(-2, size * 0.85)], 0, WHITE);
    }
    this.words.push(value);
    this.ops.push(`BT ${this.color(o.color ?? INK)} rg /${o.bold ? "B" : "R"} ${size} Tf ${[cos, sin, -sin, cos].map((v) => v.toFixed(4)).join(" ")} ${n(px)} ${n(py)} Tm (${value.replace(/[\\()]/g, "\\$&")}) Tj ET`);
  }
  line(x1: number, y1: number, x2: number, y2: number, w = 0.7, color: Color = INK, dash?: number[]) { this.paint(this.path([[x1, y1], [x2, y2]], false), w, undefined, color, dash); }
  polyline(points: readonly Point[], w = 0.7, color: Color = INK, dash?: number[]) { this.paint(this.path(points, false), w, undefined, color, dash); }
  poly(points: readonly Point[], w = 0.7, fill?: Color, stroke: Color = INK, dash?: number[]) { this.paint(this.path(points, true), w, fill, stroke, dash); }
  rect(x: number, y: number, width: number, height: number, w = 0.7, fill?: Color, stroke: Color = INK, dash?: number[]) { this.paint(`${n(x)} ${n(y)} ${n(width)} ${n(height)} re`, w, fill, stroke, dash); }
  circle(x: number, y: number, r: number, w = 0.7, fill?: Color, stroke: Color = INK) {
    const k = r * 0.5523;
    const c = (...v: number[]) => `${v.map(n).join(" ")} c`;
    this.paint(`${n(x + r)} ${n(y)} m ${c(x + r, y + k, x + k, y + r, x, y + r)} ${c(x - k, y + r, x - r, y + k, x - r, y)} ${c(x - r, y - k, x - k, y - r, x, y - r)} ${c(x + k, y - r, x + r, y - k, x + r, y)}`, w, fill, stroke);
  }
  /** Ritar bara det som hamnar innanför ytan. */
  clip(points: readonly Point[], draw: () => void) { this.ops.push(`q ${this.path(points, true)} W n`); draw(); this.ops.push("Q"); }
  /** Skraffering i 45 grader. */
  hatch(points: readonly Point[], gap = 5, color: Color = FAINT, w = 0.4) {
    const xs = points.map((p) => p[0]); const ys = points.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    this.clip(points, () => { for (let x = x0 - (y1 - y0); x < x1; x += gap) this.line(x, y0, x + (y1 - y0), y1, w, color); });
  }
  /** Måttlinje med snedstreck och text längs linjen. */
  dim(a: Point, b: Point, label: string, o: { size?: number; color?: Color } = {}) {
    const size = o.size ?? 8;
    const color = o.color ?? INK;
    let angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (angle > 90.01) angle -= 180; else if (angle <= -89.99) angle += 180;
    this.line(a[0], a[1], b[0], b[1], 0.45, color);
    for (const [x, y] of [a, b]) this.line(x - 3, y - 3, x + 3, y + 3, 0.9, color);
    const r = (angle * Math.PI) / 180;
    this.text(label, (a[0] + b[0]) / 2 - Math.sin(r) * 3, (a[1] + b[1]) / 2 + Math.cos(r) * 3, { size, angle, align: "center", color, halo: true });
  }
  wrap(text: string, size: number, max: number, bold = false): string[] {
    return latin(text).split("\n").flatMap((paragraph) => {
      const lines: string[] = [""];
      for (const word of paragraph.split(" ")) {
        const candidate = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
        if (this.textWidth(candidate, size, bold) > max && lines.at(-1)) lines.push(word);
        else lines[lines.length - 1] = candidate;
      }
      return lines;
    });
  }

  finish(title: string): Pdf {
    const latin1 = (s: string) => Buffer.from(s, "latin1");
    const content = deflateSync(latin1(this.ops.join("\n")));
    const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`;
    const objects: (string | Uint8Array)[][] = [
      ["<< /Type /Catalog /Pages 2 0 R /Lang (sv-SE) >>"],
      ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"],
      [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(this.width)} ${n(this.height)}] /Resources << /Font << /R 5 0 R /B 6 0 R >> >> /Contents 4 0 R >>`],
      [`<< /Length ${content.length} /Filter /FlateDecode >>\nstream\n`, content, "\nendstream"],
      [font("Helvetica")], [font("Helvetica-Bold")],
      [`<< /Title (${latin(title).replace(/[\\()]/g, "\\$&")}) /Producer (Byggflöde demo) >>`],
    ];
    const chunks: Uint8Array[] = [latin1("%PDF-1.4\n%\u00e2\u00e3\u00cf\u00d3\n")];
    let length = chunks[0]!.length;
    const push = (part: string | Uint8Array) => { const bytes = typeof part === "string" ? latin1(part) : part; chunks.push(bytes); length += bytes.length; };
    const offsets = objects.map((parts, i) => { const at = length; push(`${i + 1} 0 obj\n`); parts.forEach(push); push("\nendobj\n"); return at; });
    const start = length;
    push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
    push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${start}\n%%EOF\n`);
    return { bytes: new Uint8Array(Buffer.concat(chunks)), text: this.words.join(" ") };
  }
}
