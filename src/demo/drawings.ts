import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { DOCUMENT_LABEL } from "@/domain/labels";
import type { DocumentType } from "@/domain/types";

/** Förenklade exempelritningar. Texten samlas upp, så att seed-data får samma textlager som PDF:en. */
export type Pdf = { bytes: Uint8Array; text: string };
export type DrawingInput = { type: DocumentType; property: string; project: string; variant?: "ok" | "no_north_arrow" | "unclear"; seed?: number };

const INK = rgb(0.1, 0.14, 0.13);
const SOFT = rgb(0.45, 0.5, 0.49);
const FILL = rgb(0.92, 0.95, 0.93);
const GREEN = rgb(0.09, 0.27, 0.24);
const RED = rgb(0.72, 0.2, 0.2);

class Sheet {
  readonly words: string[] = [];
  constructor(readonly page: PDFPage, readonly regular: PDFFont, readonly bold: PDFFont) {}
  text(value: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: RGB; rotate?: number; center?: boolean } = {}) {
    const font = o.bold ? this.bold : this.regular;
    const size = o.size ?? 10;
    this.words.push(value);
    this.page.drawText(value, { x: o.center ? x - font.widthOfTextAtSize(value, size) / 2 : x, y, size, font, color: o.color ?? INK, rotate: degrees(o.rotate ?? 0) });
  }
  line(x1: number, y1: number, x2: number, y2: number, w = 1, color = INK, dash?: number[]) {
    this.page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: w, color, dashArray: dash });
  }
  rect(x: number, y: number, width: number, height: number, w = 1, fill?: RGB, border = INK) {
    this.page.drawRectangle({ x, y, width, height, borderWidth: w, borderColor: border, color: fill });
  }
  poly(points: [number, number][], w = 1, fill?: RGB) {
    const top = this.page.getHeight();
    this.page.drawSvgPath(`M ${points.map(([x, y]) => `${x} ${top - y}`).join(" L ")} Z`, { x: 0, y: top, borderColor: INK, borderWidth: w, color: fill });
  }
  dim(x1: number, y1: number, x2: number, y2: number, label: string) {
    this.line(x1, y1, x2, y2, 0.6, SOFT);
    const vertical = x1 === x2;
    for (const [x, y] of [[x1, y1], [x2, y2]] as const) this.line(x - 4, y - 4, x + 4, y + 4, 0.8, SOFT);
    if (vertical) this.text(label, x1 - 6, (y1 + y2) / 2 - 10, { size: 9, rotate: 90, color: SOFT });
    else this.text(label, (x1 + x2) / 2, y1 + 5, { size: 9, center: true, color: SOFT });
  }
}

async function create(size: [number, number]) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage(size);
  const sheet = new Sheet(page, await pdf.embedFont(StandardFonts.Helvetica), await pdf.embedFont(StandardFonts.HelveticaBold));
  return { sheet, finish: async (): Promise<Pdf> => ({ bytes: await pdf.save(), text: sheet.words.join(" ") }) };
}

export async function drawing(input: DrawingInput): Promise<Pdf> {
  if (input.type === "application_form") return applicationForm(input);
  const { sheet: s, finish } = await create([1190, 842]);
  const scale = input.type === "site_plan" || input.type === "new_construction_map" ? "1:500" : "1:100";
  s.rect(24, 24, 1142, 794, 1.4);
  s.rect(866, 24, 300, 168, 1.2, rgb(1, 1, 1));
  s.text(DOCUMENT_LABEL[input.type].toUpperCase(), 882, 164, { size: 15, bold: true });
  const rows = [["Fastighet", input.property], ["Projekt", input.project], ["Skala", input.variant === "unclear" ? "ej angiven" : `${scale} (A3)`], ["Ritning", `A-${40 + (input.seed ?? 0) % 9}.${input.type.length}`]];
  rows.forEach(([k, v], i) => { s.text(k!, 882, 138 - i * 19, { size: 9, color: SOFT }); s.text(v!, 950, 138 - i * 19, { size: 10 }); });
  s.line(866, 62, 1166, 62);
  s.text("FIKTIV EXEMPELHANDLING", 882, 44, { size: 11, bold: true, color: RED });
  s.text("Får inte användas i ett verkligt ärende", 882, 31, { size: 8, color: SOFT });

  const w = 11 + ((input.seed ?? 0) % 5);
  const draw: Partial<Record<DocumentType, () => void>> = {
    site_plan: () => site(s, input, w, false), new_construction_map: () => site(s, input, w, true),
    floor_plan: () => floor(s, w), facade_drawing: () => facades(s, w), section_drawing: () => section(s, w, false), land_section: () => section(s, w, true),
  };
  (draw[input.type] ?? (() => s.text(`Exempelinnehåll för ${DOCUMENT_LABEL[input.type].toLowerCase()}`, 80, 700, { size: 16 })))();
  if (input.variant === "unclear") for (let i = 0; i < 26; i++) s.rect(60 + (i * 131) % 960, 230 + (i * 89) % 500, 150, 26, 0, rgb(0.93, 0.93, 0.93));
  return finish();
}

function site(s: Sheet, input: DrawingInput, w: number, map: boolean) {
  s.poly([[110, 250], [720, 215], [790, 700], [150, 750]], 2);
  s.line(40, 178, 840, 128, 8, rgb(0.86, 0.88, 0.87));
  s.text("Gata", 400, 166, { size: 10, color: SOFT });
  s.text(input.property, 180, 716, { size: 13, bold: true });
  for (const [i, [x, y]] of ([[110, 250], [720, 215], [790, 700], [150, 750]] as const).entries()) { s.page.drawCircle({ x, y, size: 5, borderColor: INK, borderWidth: 1.2 }); s.text(`${i + 1}`, x - 16, y + 4, { size: 9 }); }
  for (let i = 0; i < 4; i++) s.line(140 + i * 8, 320 + i * 105, 745 + i * 12, 285 + i * 112, 0.5, rgb(0.62, 0.74, 0.68), [6, 5]);
  if (map) {
    s.text("Tomtarea 1 142 m²", 180, 694, { size: 11 });
    for (const [x, y, v] of [[250, 330, "+41,2"], [600, 420, "+42,6"], [340, 600, "+43,1"], [690, 640, "+43,8"]] as const) s.text(`x ${v}`, x, y, { size: 10 });
    s.text("VA-anslutningspunkt", 520, 238, { size: 9, color: SOFT });
  } else {
    s.rect(300, 400, w * 17, 150, 1.8, FILL);
    s.text("Nytt bostadshus", 300 + w * 8.5, 480, { size: 12, bold: true, center: true });
    s.text("Färdigt golv +42,30", 300 + w * 8.5, 462, { size: 10, center: true });
    s.rect(590, 300, 90, 70, 1.4, FILL);
    s.text("Garage", 635, 332, { size: 10, center: true });
    s.dim(136, 470, 300, 470, "9,6 m");
    s.dim(420, 550, 420, 727, "10,4 m");
    s.dim(300 + w * 17, 520, 763, 520, `${(16.8 - w * 0.4).toFixed(1).replace(".", ",")} m`);
    s.dim(300, 385, 300 + w * 17, 385, `${w},0 m`);
  }
  if (input.variant !== "no_north_arrow") {
    s.poly([[1040, 640], [1064, 740], [1088, 640], [1064, 662]], 1.2, INK);
    s.text("N", 1064, 748, { size: 18, bold: true, center: true });
    s.text("Norrpil", 1064, 618, { size: 8, color: SOFT, center: true });
  }
  s.line(880, 230, 1080, 230, 2); s.text("0", 878, 238, { size: 9 }); s.text("20 m", 1068, 238, { size: 9 });
}

function floor(s: Sheet, w: number) {
  const x = 110, y = 270, W = w * 48, H = 420;
  s.rect(x, y, W, H, 7);
  s.line(x + W * 0.45, y, x + W * 0.45, y + H, 4);
  s.line(x, y + H * 0.42, x + W * 0.45, y + H * 0.42, 4);
  s.line(x + W * 0.45, y + H * 0.55, x + W, y + H * 0.55, 4);
  s.line(x + W * 0.72, y + H * 0.55, x + W * 0.72, y + H, 4);
  s.line(x + W * 0.22, y, x + W * 0.22, y + H * 0.42, 4);
  const room = (name: string, area: string, fx: number, fy: number) => { s.text(name, x + W * fx, y + H * fy, { size: 12, bold: true, center: true }); s.text(area, x + W * fx, y + H * fy - 16, { size: 10, color: SOFT, center: true }); };
  room("Vardagsrum", "38,5 m²", 0.225, 0.72); room("Kök", "21,0 m²", 0.725, 0.3);
  room("Sovrum 1", "14,2 m²", 0.585, 0.8); room("Sovrum 2", "12,8 m²", 0.86, 0.8);
  room("Bad", "7,4 m²", 0.11, 0.22); room("Hall", "9,6 m²", 0.335, 0.22);
  for (const fx of [0.1, 0.28, 0.55, 0.8]) s.rect(x + W * fx, y + H - 5, 70, 10, 1, rgb(1, 1, 1));
  s.dim(x, y - 30, x + W, y - 30, `${w},0 m`); s.dim(x - 26, y, x - 26, y + H, "8,8 m");
}

function facades(s: Sheet, w: number) {
  const views = [["Fasad mot söder", 80, 520], ["Fasad mot norr", 620, 520], ["Fasad mot öster", 80, 250], ["Fasad mot väster", 480, 250]] as const;
  for (const [i, [name, x, y]] of views.entries()) {
    const W = i < 2 ? w * 26 : 230;
    s.rect(x + 20, y, W, 110, 1.4, FILL);
    s.poly(i < 2 ? [[x + 6, y + 110], [x + W + 34, y + 110], [x + W + 14, y + 190], [x + 26, y + 190]] : [[x + 6, y + 110], [x + W + 34, y + 110], [x + 20 + W / 2, y + 190]], 1.4, rgb(0.8, 0.84, 0.82));
    for (let n = 0; n < (i < 2 ? 4 : 2); n++) s.rect(x + 44 + n * (i < 2 ? w * 6 : 100), y + 40, 38, 42, 1, rgb(1, 1, 1));
    s.line(x - 10, y, x + W + 50, y, 2.2, GREEN);
    s.line(x - 10, y - 9, x + W + 50, y - 5, 0.8, SOFT, [5, 4]);
    s.text(name, x + 20, y + 204, { size: 12, bold: true });
    s.text("Ny marknivå +42,10", x + 20, y - 24, { size: 8, color: SOFT });
    s.text("Befintlig mark", x + 130, y - 24, { size: 8, color: SOFT });
  }
  s.text("Fasad: stående träpanel, kulör NCS S 1002-Y", 880, 520, { size: 10 });
  s.text("Tak: matt svart papp", 880, 502, { size: 10 });
}

function section(s: Sheet, w: number, land: boolean) {
  const x = 230, y = 300, W = 440;
  s.poly(land ? [[60, 340], [230, 305], [670, 295], [840, 250], [840, 205], [60, 205]] : [[60, 300], [840, 300], [840, 262], [60, 262]], 1, rgb(0.9, 0.92, 0.9));
  s.rect(x, y, W, 170, 3, rgb(1, 1, 1));
  s.poly([[x - 26, y + 170], [x + W + 26, y + 170], [x + W / 2, y + 330]], 3, rgb(1, 1, 1));
  s.rect(x, y - 14, W, 14, 1.4, FILL);
  s.text("Färdigt golv +42,30", x + 20, y + 14, { size: 10 });
  s.text("Bostad", x + W / 2, y + 84, { size: 12, bold: true, center: true });
  s.text("Takvinkel 27°", x + W + 40, y + 240, { size: 10 });
  s.text(`Sektion A-A, husbredd ${(w * 0.7).toFixed(1).replace(".", ",")} m`, 80, 740, { size: 13, bold: true });
  s.dim(x - 60, y, x - 60, y + 170, "Byggnadshöjd 3,6 m");
  s.dim(x + W + 150, y, x + W + 150, y + 330, "Nockhöjd 6,4 m");
  if (land) { s.text("Ny marknivå +42,10", 80, 352, { size: 10, color: GREEN }); s.text("Slänt 1:3", 740, 285, { size: 10 }); s.text("Befintlig marknivå +41,40", 610, 222, { size: 10, color: SOFT }); }
}

async function applicationForm(input: DrawingInput): Promise<Pdf> {
  const { sheet: s, finish } = await create([595, 842]);
  s.text("Ansökan om bygglov", 56, 764, { size: 22, bold: true });
  s.text("FIKTIV EXEMPELHANDLING. Detta är inte en kommunal blankett.", 56, 742, { size: 9, bold: true, color: RED });
  const fields = [["Fastighetsbeteckning", input.property], ["Projekt", input.project], ["Sökande", "Se fullmakt"], ["Ärendet avser", "Bygglov"], ["Preliminär byggstart", "Efter startbesked"], ["Kontrollansvarig", "Anges i samband med tekniskt samråd"]];
  fields.forEach(([k, v], i) => { const y = 690 - i * 58; s.rect(56, y - 14, 483, 44, 0.8, undefined, SOFT); s.text(k!, 66, y + 16, { size: 8, color: SOFT }); s.text(v!, 66, y - 4, { size: 12 }); });
  s.text("Underskrift", 56, 300, { size: 9, color: SOFT }); s.line(56, 270, 320, 270, 0.8, SOFT);
  return finish();
}

function wrap(text: string, font: PDFFont, size: number, max: number): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [""];
    for (const word of paragraph.split(" ")) {
      const candidate = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > max && lines.at(-1)) lines.push(word);
      else lines[lines.length - 1] = candidate;
    }
    return lines;
  });
}
/** Standardtypsnitten i PDF klarar bara Latin-1. Andra tecken byts mot ? i stället för att stoppa flödet. */
const latin = (text: string) => text.replaceAll("–", "-").replace(/[^\u0000-\u00ff\n]/g, "?");

async function letter(title: string, stamp: string, body: string, facts: [string, string][]): Promise<Pdf> {
  const { sheet: s, finish } = await create([595, 842]);
  s.rect(40, 772, 515, 34, 1.2, rgb(0.99, 0.94, 0.93), RED);
  s.text(stamp, 297, 784, { size: 12, bold: true, color: RED, center: true });
  s.text(latin(title), 56, 726, { size: 20, bold: true });
  let y = 690;
  for (const line of wrap(latin(body), s.regular, 11, 480)) { if (line) s.text(line, 56, y, { size: 11 }); y -= 17; }
  y -= 14;
  for (const [k, v] of facts) { s.text(latin(k), 56, y, { size: 9, color: SOFT }); s.text(latin(v), 200, y, { size: 11 }); y -= 22; }
  return finish();
}

export const authorizationPdf = (i: { text: string; customerName: string; organizationName: string; property: string; signedAt: string }) =>
  letter("Fullmakt", "SIMULERING – EJ JURIDISKT GILTIG".replace("–", "-"), i.text, [["Fullmaktsgivare", i.customerName], ["Fullmaktshavare", i.organizationName], ["Fastighet", i.property], ["Simulerat signerad", i.signedAt], ["Metod", "Simulerad BankID"]]);

export const decisionPdf = (i: { approved: boolean; property: string; municipalNumber: string; caseNumber: string; date: string }) =>
  letter(i.approved ? "Beslut om bygglov" : "Beslut: ansökan avslås", "FIKTIVT EXEMPELBESLUT",
    i.approved
      ? "Byggnadsnämnden beviljar bygglov för åtgärden enligt ansökan.\n\nÅtgärden får inte påbörjas innan byggnadsnämnden har gett startbesked."
      : "Byggnadsnämnden avslår ansökan om bygglov.\n\nHur beslutet kan överklagas framgår av en bilaga till beslutet.",
    [["Fastighet", i.property], ["Diarienummer", i.municipalNumber], ["Er referens", i.caseNumber], ["Datum", i.date]]);

export const coverSheetPdf = (i: { property: string; caseNumber: string; organization: string; municipality: string; files: string[] }) =>
  letter("Försättsblad", "DEMO - SAMMANSTÄLLT AV BYGGFLÖDE", `Handlingar till ansökan för ${i.property}.\n\n${i.files.map((f, n) => `${n + 1}. ${f}`).join("\n")}`, [["Vår referens", i.caseNumber], ["Inlämnas av", i.organization], ["Kommun", i.municipality]]);
