import { DOCUMENT_LABEL, PROJECT_TYPES, type ProjectType } from "@/domain/labels";
import type { DocumentType } from "@/domain/types";
import { OVERHANG, PARTITION, boundaryDistance, buildingFor, roomArea, siteFor, type Building, type Room, type Side } from "./building";
import { FAINT, INK, RED, SOFT, Sheet, WHITE, type Color, type Pdf, type Point } from "./pdf";

export type { Pdf } from "./pdf";
/** Exempelhandlingar för demon. Allt är påhittat, och varje fil är märkt med det. */
export type DrawingInput = {
  type: DocumentType; property: string; project: string; projectType?: ProjectType; variant?: "ok" | "no_north_arrow" | "unclear"; version?: number; date?: string;
  address?: string | null; municipality?: string; customer?: string; organization?: string;
};

const NEW: Color = [0.89, 0.93, 0.9];
const OLD: Color = [0.93, 0.93, 0.93];
const GLASS: Color = [0.86, 0.91, 0.93];
const GROUND: Color = [0.9, 0.89, 0.85];
const GREEN: Color = [0.35, 0.52, 0.42];
const BLUE: Color = [0.2, 0.38, 0.6];
const A3: [number, number] = [1190.55, 841.89];
const A4: [number, number] = [595.28, 841.89];
/** Punkter per meter i skala 1:1. */
const PT = 2834.65;

const sv = (v: number, digits = 1) => v.toFixed(digits).replace(".", ",");
const m = (v: number) => `${sv(v)} m`;
const square = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+$)/, " ");
const level = (v: number) => `${v < 0 ? "-" : "+"}${sv(Math.abs(v), 2)}`;
const typeOf = (i: DrawingInput): ProjectType => i.projectType ?? "new_single_family_house";

const NUMBER: Partial<Record<DocumentType, string>> = { new_construction_map: "K-01", site_plan: "A-01-1", floor_plan: "A-40-1", facade_drawing: "A-40-3", section_drawing: "A-40-2", land_section: "A-01-2", zoning_plan: "K-02" };

export async function drawing(i: DrawingInput): Promise<Pdf> {
  const b = buildingFor(i.property, typeOf(i));
  const wide = b.W > 16;
  const drawings: Partial<Record<DocumentType, [scale: number, draw: (s: Sheet, k: number) => void]>> = {
    site_plan: [200, (s, k) => sitePlan(s, k, b, i)],
    new_construction_map: [400, (s, k) => baseMap(s, k, b, i)],
    floor_plan: [wide ? 100 : 50, (s, k) => floorPlan(s, k, b)],
    facade_drawing: [wide ? 200 : 100, (s, k) => facades(s, k, b, i.property)],
    section_drawing: [50, (s, k) => section(s, k, b)],
    land_section: [200, (s, k) => landSection(s, k, b, i)],
  };
  const found = drawings[i.type];
  if (!found) return textDocument(i, b);
  const [scale, draw] = found;
  const s = await Sheet.create(...A3);
  if (i.variant === "unclear") s.contrast = 0.3;
  draw(s, PT / scale);
  titleBlock(s, i, `1:${scale} (A3)`);
  if (i.variant === "unclear") smudge(s);
  return s.finish(`${DOCUMENT_LABEL[i.type]} ${i.property}`);
}

function titleBlock(s: Sheet, i: DrawingInput, scale: string) {
  const [x, y, w, h] = [862, 28, 300, 158];
  s.rect(28, 28, s.width - 56, s.height - 56, 1.3);
  s.rect(x, y, w, h, 1.3, WHITE);
  s.text("BYGGLOVSHANDLING", x + 10, y + h - 15, { size: 8, bold: true });
  s.text(i.organization ?? "Exempelhus", x + w - 10, y + h - 15, { size: 8, align: "right" });
  s.line(x, y + h - 22, x + w, y + h - 22);
  s.text(DOCUMENT_LABEL[i.type].toUpperCase(), x + 10, y + h - 42, { size: 15, bold: true });
  const cell = (label: string, value: string, cx: number, cy: number) => { s.text(label, cx, cy + 11, { size: 6, color: SOFT }); s.text(value, cx, cy, { size: 9.5 }); };
  cell("FASTIGHET", i.property, x + 10, y + 86); cell("PROJEKT", i.project.slice(0, 32), x + 130, y + 86);
  s.line(x, y + 80, x + w, y + 80, 0.5);
  cell("SKALA", i.variant === "unclear" ? "ej läsbar" : scale, x + 10, y + 59); cell("DATUM", i.date ?? "-", x + 86, y + 59);
  cell("RITNING NR", NUMBER[i.type] ?? "-", x + 162, y + 59); cell("VERSION", String(i.version ?? 1), x + 244, y + 59);
  s.line(x, y + 52, x + w, y + 52, 0.5);
  s.text("FIKTIV EXEMPELHANDLING", x + 10, y + 32, { size: 11, bold: true, color: RED });
  s.text("Skapad för demo. Får inte användas i ett verkligt ärende.", x + 10, y + 18, { size: 7.5, color: SOFT });
}

/** Fläckar och streck som på en dåligt skannad ritning. */
function smudge(s: Sheet) {
  for (let n = 0; n < 34; n++) s.rect(40 + (n * 311) % 1020, 60 + (n * 197) % 700, 60 + (n * 37) % 120, 10 + (n * 13) % 26, 0, n % 3 ? [0.8, 0.8, 0.8] : WHITE);
  for (let n = 0; n < 9; n++) s.line(30, 90 + n * 83, s.width - 30, 84 + n * 84, 1.6, [0.6, 0.6, 0.6]);
}

function northArrow(s: Sheet, x: number, y: number) {
  s.circle(x, y, 26, 0.8);
  s.poly([[x, y + 34], [x - 10, y - 20], [x, y - 12]], 0.8, WHITE);
  s.poly([[x, y + 34], [x + 10, y - 20], [x, y - 12]], 0.8, INK);
  s.text("N", x, y + 39, { size: 15, bold: true, align: "center" });
  s.text("Norrpil", x, y - 40, { size: 7, color: SOFT, align: "center" });
}
function scaleBar(s: Sheet, k: number, x: number, y: number, meters: number) {
  const parts = meters === 4 ? 4 : 5;
  const step = meters / parts;
  for (let n = 0; n < parts; n++) { s.rect(x + n * step * k, y, step * k, 4, 0.6, n % 2 ? WHITE : INK); s.text(sv(n * step, step % 1 ? 1 : 0), x + n * step * k, y + 8, { size: 6.5, align: "center" }); }
  s.text(`${meters} m`, x + meters * k, y + 8, { size: 6.5, align: "center" });
}
function table(s: Sheet, x: number, y: number, title: string, rows: [string, string][], width = 270) {
  s.text(title, x, y, { size: 9.5, bold: true });
  rows.forEach(([k, v], n) => { const ry = y - 16 - n * 14; s.text(k, x, ry, { size: 8, color: SOFT }); s.text(v, x + width, ry, { size: 8, align: "right" }); s.line(x, ry - 4, x + width, ry - 4, 0.3, FAINT); });
}
/** Höjdmarkering: liten triangel med plushöjd. */
function levelMark(s: Sheet, x: number, y: number, text: string, align: "left" | "right" = "left") {
  s.poly([[x, y], [x - 4, y + 6], [x + 4, y + 6]], 0.6, WHITE);
  s.text(text, align === "left" ? x + 7 : x - 7, y + 3.5, { size: 7.5, align, halo: true });
}

// Situationsplan och karta

function tree(s: Sheet, x: number, y: number, r: number) {
  s.circle(x, y, r, 0.5, [0.93, 0.96, 0.92], GREEN);
  for (let n = 0; n < 6; n++) { const a = (n * Math.PI) / 3; s.line(x, y, x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7, 0.3, GREEN); }
}

function contours(s: Sheet, at: (x: number, y: number) => Point, z: (x: number, y: number) => number, x0: number, x1: number, y0: number, y1: number, step: number, labelX: number) {
  const slope = z(0, 1) - z(0, 0);
  for (let c = Math.ceil(z(x0, y0) / step) * step; c < z(x1, y1); c += step) {
    const points: Point[] = [];
    let label: Point | null = null;
    for (let x = x0; x <= x1; x += 2) {
      const y = (c - z(x, 0)) / slope;
      if (y < y0 || y > y1) continue;
      points.push(at(x, y));
      if (Math.abs(x - labelX) < 1) label = at(x, y);
    }
    if (points.length > 1) s.polyline(points, 0.45, GREEN, [7, 3]);
    if (label) s.text(level(c), label[0], label[1] - 2, { size: 6.5, color: GREEN, align: "center", halo: true });
  }
}

function sitePlan(s: Sheet, k: number, b: Building, i: DrawingInput) {
  const site = siteFor(i.property, b);
  const [ox, oy] = [440 - (site.width * k) / 2, 176];
  const at = (x: number, y: number): Point => [ox + x * k, oy + y * k];
  const outline = site.boundary.map(([x, y]) => at(x, y));
  // Gatan
  s.poly([at(-13, -8), [846, oy - 8.3 * k], [846, oy - 2.2 * k], at(-13, -1.6)].map(([x, y]): Point => [Math.max(x, 40), y]), 0.6, [0.94, 0.94, 0.94], SOFT);
  s.text("Exempelgatan", 440, oy - 5.4 * k, { size: 10, color: SOFT, align: "center" });
  s.poly(outline, 0, [0.985, 0.99, 0.98]);
  s.clip(outline, () => contours(s, at, site.level, -2, site.width + 2, 0, site.depth, 0.25, site.width - 3));
  s.poly(site.drive.map(([x, y]) => at(x, y)), 0.5, [0.9, 0.9, 0.9], SOFT);
  const [d0, d1] = [site.drive[0]!, site.drive[1]!];
  s.text("Infart", ...at((d0[0] + d1[0]) / 2, 1.2), { size: 7.5, align: "center" });
  for (const side of [0, 1]) s.rect(...at((side ? (d0[0] + d1[0]) / 2 : d0[0]) + 0.1, 2.6), ((d1[0] - d0[0]) / 2 - 0.2) * k, 4.6 * k, 0.4, undefined, SOFT, [3, 2]);
  s.text("P", ...at((d0[0] + d1[0]) / 2, 4.6), { size: 10, bold: true, align: "center", halo: true });
  // Grannfastigheter
  const [p1, p2, p3, p4] = site.boundary as [Point, Point, Point, Point];
  for (const [p, dx, dy] of [[p1, -8, 0.2], [p2, 8, -0.2], [p3, 8, -0.2], [p3, 0.2, 3.4], [p4, -8, 0.2], [p4, -0.1, 3.4]] as const) s.line(...at(p[0], p[1]), ...at(p[0] + dx, p[1] + dy), 0.8, SOFT, [9, 3, 2, 3]);
  s.text("Granne A", ...at(-4.4, site.depth * 0.6), { size: 9, color: SOFT, align: "center" });
  s.text("Granne B", ...at(site.width + 4.8, site.depth * 0.6), { size: 9, color: SOFT, align: "center" });
  s.text("Granne C", ...at(site.width / 2, site.depth + 1), { size: 9, color: SOFT, align: "center" });
  s.poly(outline, 1.7);
  outline.forEach(([x, y], n) => { s.circle(x, y, 3.2, 1, WHITE); s.text(String(n + 1), x + (n === 0 || n === 3 ? -10 : 7), y + 5, { size: 8, bold: true }); });
  s.text(i.property, ...at(1.6, site.depth - 2.2), { size: 13, bold: true });

  for (const [tx, ty, r] of [[2.6, site.depth - 6, 1.7], [site.width - 2.6, site.depth - 4.2, 2], [site.width * 0.46, site.depth - 3.6, 1.5], [2.4, 3, 1.3]] as const) tree(s, ...at(tx, ty), r * k);

  // Ledningar från gatan till huset
  const main = site.objects.find((o) => !o.isNew) ?? site.main;
  const pipe = main.x + main.w * 0.32;
  if (b.kind !== "facade_change") { for (const [n, c] of [BLUE, RED, GREEN].entries()) s.line(...at(pipe + n * 0.35, -2.4), ...at(pipe + n * 0.35, main.y), 0.8, c, [8, 2, 2, 2]); s.text("V S D", ...at(pipe + 1.1, 1.4), { size: 6.5, color: SOFT }); }

  for (const o of site.objects) {
    const [x, y] = at(o.x, o.y);
    const box: Point[] = [[x, y], [x + o.w * k, y], [x + o.w * k, y + o.h * k], [x, y + o.h * k]];
    s.poly(box, 0, o.isNew ? NEW : OLD);
    if (o.isNew) s.hatch(box, 7, [0.74, 0.82, 0.77]);
    s.poly(box, o.isNew ? 2 : 1.1);
    s.line(x, y + (o.h * k) / 2, x + o.w * k, y + (o.h * k) / 2, 0.5, SOFT);
    const [cx, cy] = [x + (o.w * k) / 2, y + (o.h * k) / 2];
    const size = Math.min(10, (o.w * k - 6) / s.textWidth(o.label, 1, true));
    s.text(o.label, cx, cy + 12, { size, bold: true, align: "center", halo: true });
    if (o.isNew || site.objects.length === 1) s.text(`FG ${level(b.floorLevel)}`, cx, cy - 16, { size: 8.5, align: "center", halo: true });
    if (o.isNew) {
      s.dim([x, y + o.h * k + 9], [x + o.w * k, y + o.h * k + 9], m(o.w));
      const outward = o.x + o.w / 2 > site.width / 2 && b.kind === "extension";
      s.dim([outward ? x + o.w * k + 9 : x - 9, y], [outward ? x + o.w * k + 9 : x - 9, y + o.h * k], m(o.h));
    }
  }
  // Kortaste avståndet från det nya till varje gräns. För en tillbyggnad räknas även den gamla delen.
  const measured = site.objects.filter((o) => o.isNew || b.kind === "facade_change" || b.kind === "extension");
  for (const [a, c] of [[p1, p2], [p2, p3], [p3, p4], [p4, p1]] as const) {
    const near = measured.map((o) => boundaryDistance(o, a, c)).sort((q, r) => q.distance - r.distance)[0]!;
    s.dim(at(...near.from), at(...near.to), m(near.distance), { size: 8.5, color: RED });
  }
  for (const [x, y] of [[3, 7], [site.width - 3, 12], [4, site.depth - 11], [site.width * 0.7, site.depth - 7]] as const) { const [px, py] = at(x, y); s.line(px - 2.5, py - 2.5, px + 2.5, py + 2.5, 0.5); s.line(px - 2.5, py + 2.5, px + 2.5, py - 2.5, 0.5); s.text(level(site.level(x, y)), px + 5, py - 2, { size: 7 }); }

  if (i.variant !== "no_north_arrow") northArrow(s, 1104, 740);
  const lx = 880;
  s.text("Teckenförklaring", lx, 780, { size: 9.5, bold: true });
  const legend: [string, (y: number) => void][] = [
    ["Fastighetsgräns med gränspunkt", (y) => { s.line(lx, y, lx + 28, y, 1.7); s.circle(lx + 14, y, 3, 1, WHITE); }],
    [b.kind === "facade_change" ? "Byggnad med ändrad fasad" : "Ny byggnad", (y) => { const p: Point[] = [[lx, y - 5], [lx + 28, y - 5], [lx + 28, y + 5], [lx, y + 5]]; s.poly(p, 1.6, b.kind === "facade_change" ? OLD : NEW); if (b.kind !== "facade_change") s.hatch(p, 5, [0.74, 0.82, 0.77]); }],
    ["Befintlig höjdkurva", (y) => s.line(lx, y, lx + 28, y, 0.6, GREEN, [7, 3])],
    ["Markhöjd, befintlig", (y) => { s.line(lx + 11, y - 3, lx + 17, y + 3, 0.6); s.line(lx + 11, y + 3, lx + 17, y - 3, 0.6); }],
    ["Avstånd till fastighetsgräns", (y) => s.dim([lx, y], [lx + 28, y], "", { color: RED })],
    ...(b.kind === "facade_change" ? [] : [["Ledningar: V vatten, S spillvatten, D dagvatten", (y: number) => s.line(lx, y, lx + 28, y, 0.8, BLUE, [8, 2, 2, 2])] as [string, (y: number) => void]]),
    ["Träd som sparas", (y) => tree(s, lx + 14, y, 6)],
  ];
  legend.forEach(([label, mark], n) => { const y = 760 - n * 18; mark(y); s.text(label, lx + 38, y - 3, { size: 8 }); });
  table(s, lx, 590, "Areor", [
    ["Fastighetens area", `${square(site.area)} m²`],
    ...site.objects.map((o): [string, string] => [o.label, `${sv(o.w * o.h)} m²`]),
    ["Byggnadsarea totalt", `${sv(site.builtArea)} m²`], ["Andel av fastigheten", `${sv((site.builtArea / site.area) * 100)} %`],
  ]);
  table(s, lx, 440, "Höjder", [["Färdigt golv", level(b.floorLevel)], ["Ny marknivå vid huset", level(b.groundLevel)], ["Byggnadshöjd", m(b.buildingHeight)], ["Nockhöjd", m(b.ridgeHeight)], ["Takvinkel", `${b.pitch}°`]]);
  s.text("Höjdsystem och koordinater är påhittade.", lx, 340, { size: 7.5, color: SOFT });
  scaleBar(s, k, lx + 4, 214, 10);
}

function baseMap(s: Sheet, k: number, b: Building, i: DrawingInput) {
  const site = siteFor(i.property, b);
  const [ox, oy] = [440 - (site.width * k) / 2, 270];
  const at = (x: number, y: number): Point => [ox + x * k, oy + y * k];
  const frame: Point[] = [[44, 44], [846, 44], [846, 798], [44, 798]];
  const [p1, p2, p3, p4] = site.boundary as [Point, Point, Point, Point];
  s.clip(frame, () => {
    contours(s, at, site.level, -60, 100, -36, 84, 0.5, site.width + 12);
    s.poly([at(-70, -8.6), at(110, -9.6), at(110, -3), at(-70, -2)], 0.6, [0.94, 0.94, 0.94], SOFT);
    s.text("Exempelgatan", ...at(site.width / 2, -6.4), { size: 9, color: SOFT, align: "center" });
    s.line(...at(-70, -4.6), ...at(110, -5.6), 0.8, BLUE, [8, 2, 2, 2]); s.line(...at(-70, -5), ...at(110, -6), 0.8, RED, [8, 2, 2, 2]);
    for (const x of [-1, 2]) { const dx = x * (site.width + 0.4); s.line(...at(p1[0] + dx, p1[1]), ...at(p4[0] + dx, p4[1] + 40), 0.7, SOFT); }
    for (const p of [p3, p4]) s.line(...at(p[0], p[1]), ...at(p[0], p[1] + 40), 0.7, SOFT);
    s.line(...at(-70, 1.4), ...at(p1[0], p1[1]), 0.7, SOFT); s.line(...at(p2[0], p2[1]), ...at(110, -2.4), 0.7, SOFT);
    s.line(...at(-70, p4[1] + 1.2), ...at(p4[0], p4[1]), 0.7, SOFT); s.line(...at(p3[0], p3[1]), ...at(110, p3[1] - 1.6), 0.7, SOFT);
    for (const [x, y, w, h, name] of [[-24, 9, 12, 8, "Granne A"], [site.width + 8, 10, 14, 8, "Granne B"], [4, site.depth + 14, 13, 9, "Granne C"], [2, -26, 12, 8, "Granne D"]] as const) { const [px, py] = at(x, y); s.rect(px, py, w * k, h * k, 0.8, OLD); s.line(px, py + h * k / 2, px + w * k, py + h * k / 2, 0.4, SOFT); s.text(name, px + w * k / 2, py - 11, { size: 7.5, color: SOFT, align: "center" }); }
    for (let x = -50; x <= 90; x += 10) for (let y = -30; y <= 80; y += 10) { const [px, py] = at(x, y); s.line(px - 3, py, px + 3, py, 0.3, SOFT); s.line(px, py - 3, px, py + 3, 0.3, SOFT); }
    // Prickmark: mark som inte får förses med byggnad.
    s.clip([at(p1[0], p1[1]), at(p2[0], p2[1]), at(p2[0], 5.1), at(p1[0], 6)], () => { for (let x = 0; x < site.width; x += 1.2) for (let y = -1; y < 6; y += 1.2) { const [px, py] = at(x + (Math.round(y / 1.2) % 2 ? 0.6 : 0), y); s.rect(px, py, 0.9, 0.9, 0, INK); } });
    for (let x = 3; x < site.width - 3.5; x += 6) for (let y = 9; y < site.depth - 1; y += 6) { const [px, py] = at(x, y); s.circle(px, py, 0.9, 0, INK); s.text(level(site.level(x, y)), px + 3, py - 2, { size: 6 }); }
  });
  s.poly(frame, 0.6);
  const old = site.objects.filter((o) => !o.isNew);
  for (const o of old) { const [x, y] = at(o.x, o.y); s.rect(x, y, o.w * k, o.h * k, 1, OLD); s.text(o.label, x + (o.w * k) / 2, y + (o.h * k) / 2 - 3, { size: 6.5, align: "center" }); }
  const outline = site.boundary.map(([x, y]) => at(x, y));
  s.poly(outline, 2);
  outline.forEach(([x, y], n) => { s.circle(x, y, 3, 1, WHITE); s.text(String(n + 1), x + (n === 0 || n === 3 ? -11 : 7), y + 5, { size: 8.5, bold: true, halo: true }); });
  s.text(i.property, ...at(site.width / 2, site.depth - 3), { size: 12, bold: true, align: "center", halo: true });
  const [vx, vy] = at(site.width * 0.3, -1);
  s.circle(vx, vy, 4, 1.2, WHITE, BLUE); s.text("Anslutningspunkt VA", vx + 8, vy - 10, { size: 7.5, color: BLUE, halo: true });

  if (i.variant !== "no_north_arrow") northArrow(s, 1104, 740);
  const lx = 880;
  s.text("Koordinater, påhittat lokalt system", lx, 660, { size: 9.5, bold: true });
  site.boundary.forEach(([x, y], n) => { const ry = 642 - n * 14; s.text(String(n + 1), lx, ry, { size: 8, bold: true }); s.text(`N ${sv(1000 + y, 2)}`, lx + 60, ry, { size: 8 }); s.text(`E ${sv(2000 + x, 2)}`, lx + 160, ry, { size: 8 }); s.line(lx, ry - 4, lx + 270, ry - 4, 0.3, FAINT); });
  table(s, lx, 560, "Fastighet", [["Area", `${square(site.area)} m²`], ["Lägsta markhöjd", level(site.level(0, 0))], ["Högsta markhöjd", level(site.level(site.width, site.depth))]]);
  table(s, lx, 470, "Planbestämmelser, exempel", [["B", "Bostäder"], ["Prickad mark", "Får inte förses med byggnad"], ["e1", "Största byggnadsarea 25 %"], ["h1", "Högsta nockhöjd 8,0 m"], ["p1", "Minst 4,5 m till fastighetsgräns"]]);
  s.text("Ekvidistans 0,5 m. Kartan är påhittad och bygger inte på någon mätning.", lx, 360, { size: 7.5, color: SOFT });
  scaleBar(s, k, lx + 4, 214, 20);
}

// Planritning

function floorPlan(s: Sheet, k: number, b: Building) {
  const [ox, oy] = [595 - (b.W * k) / 2, b.W > 16 ? 330 : 262];
  const at = (x: number, y: number): Point => [ox + x * k, oy + y * k];
  const box = (x: number, y: number, w: number, h: number, t = 0.6, fill?: Color, stroke: Color = INK, dash?: number[]) => s.rect(ox + x * k, oy + y * k, w * k, h * k, t, fill, stroke, dash);
  box(0, 0, b.W, b.D, 1.4, [0.25, 0.28, 0.27]);
  for (const r of b.rooms) box(r.x, r.y, r.w, r.h, 0.5, WHITE);
  if (b.extensionAt !== null) {
    const west = b.extensionAt < b.W / 2;
    const x = west ? 0 : b.extensionAt;
    const w = west ? b.extensionAt : b.W - b.extensionAt;
    for (const r of b.rooms.filter((q) => q.x + q.w / 2 > x && q.x + q.w / 2 < x + w)) box(r.x, r.y, r.w, r.h, 0.5, NEW);
    s.line(...at(b.extensionAt, -0.55), ...at(b.extensionAt, b.D + 0.3), 1, RED, [8, 3, 2, 3]);
    s.text("Tillbyggnad", ...at(x + w / 2, b.D + 0.16), { size: 10, bold: true, align: "center", color: RED });
    s.text("Befintligt", ...at(west ? b.extensionAt + 5 : b.extensionAt - 5, b.D + 0.16), { size: 10, bold: true, align: "center" });
  }
  // Öppna gränser mellan rum i samma volym visas inte som väggar.
  for (const a of b.rooms) for (const c of b.rooms) if (a !== c && Math.abs(a.y + a.h - c.y) < 0.001 && Math.abs(a.x - c.x) < 0.001) s.line(...at(a.x + 0.01, c.y), ...at(a.x + a.w - 0.01, c.y), 1.4, WHITE);
  for (const r of b.rooms) furnish(s, k, r, at);

  for (const d of b.doors) {
    const r = d.room;
    const horizontal = d.side === "S" || d.side === "N";
    const depth = b.extensionAt !== null && r.name === "Passage" && !horizontal && Math.abs((d.side === "E" ? r.x + r.w : r.x) - b.extensionAt) < 0.5 ? b.wall : PARTITION;
    const start = horizontal ? r.x + r.w * d.f - d.w / 2 : r.y + r.h * d.f - d.w / 2;
    const edge = d.side === "S" ? r.y : d.side === "N" ? r.y + r.h : d.side === "W" ? r.x : r.x + r.w;
    const out = d.side === "S" || d.side === "W" ? -1 : 1;
    const p = (along: number, across: number): Point => horizontal ? at(start + along, edge + across * out) : at(edge + across * out, start + along);
    s.poly([p(0, -0.02), p(d.w, -0.02), p(d.w, depth + 0.02), p(0, depth + 0.02)], 0, WHITE);
    s.line(...p(0, 0), ...p(0, depth), 0.6); s.line(...p(d.w, 0), ...p(d.w, depth), 0.6);
    if (!d.open) {
      s.line(...p(0, 0), ...p(0, -d.w), 1);
      s.polyline(Array.from({ length: 9 }, (_, n) => { const a = (n / 8) * (Math.PI / 2); return p(Math.sin(a) * d.w, -Math.cos(a) * d.w); }), 0.35, SOFT);
    }
  }
  for (const o of b.openings) {
    const horizontal = o.side === "S" || o.side === "N";
    const p = (along: number, inward: number): Point => {
      const across = o.side === "S" || o.side === "W" ? inward : (horizontal ? b.D : b.W) - inward;
      return horizontal ? at(o.at - o.w / 2 + along, across) : at(across, o.at - o.w / 2 + along);
    };
    s.poly([p(0, -0.01), p(o.w, -0.01), p(o.w, b.wall + 0.01), p(0, b.wall + 0.01)], 0.6, WHITE, o.isNew ? RED : INK);
    if (o.kind === "window" || o.kind === "glass") for (const t of [0.35, 0.5]) s.line(...p(0, b.wall * t), ...p(o.w, b.wall * t), 0.6, o.isNew ? RED : INK);
    else if (o.kind === "gate") s.line(...p(0, b.wall * 0.5), ...p(o.w, b.wall * 0.5), 1.4, INK, [6, 3]);
    else {
      // Entrédörren slår utåt och groventrén inåt, där måttkedjan annars är i vägen.
      const [from, way] = o.side === "S" ? [0, -1] : [b.wall, 1];
      s.line(...p(0, from), ...p(0, from + way * o.w), 1.2);
      s.polyline(Array.from({ length: 9 }, (_, n) => { const a = (n / 8) * (Math.PI / 2); return p(Math.sin(a) * o.w, from + way * Math.cos(a) * o.w); }), 0.35, SOFT);
      if (o.side === "S") s.text("Entré", ...p(o.w + 0.15, -0.6), { size: 7.5, color: SOFT });
    }
  }
  for (const r of b.rooms) {
    const narrow = s.textWidth(r.name, 9, true) > r.w * k - 6;
    const size = narrow ? Math.max(6, ((r.w * k - 6) / s.textWidth(r.name, 9, true)) * 9) : 9;
    const [x, y] = at(r.x + r.w / 2, r.y + r.h * (LABEL_AT[r.furniture] ?? 0.5));
    s.text(r.name, x, y + 1, { size, bold: true, align: "center", halo: true });
    s.text(`${sv(roomArea(r))} m²`, x, y - size, { size: size * 0.88, align: "center", halo: true });
  }
  // Snittets läge
  for (const [y, shift] of [[0, -11], [b.D, 11]] as const) { const x = at(b.cut, y)[0]; const py = at(b.cut, y)[1] + shift; s.line(x, py - 9, x, py + 9, 1.6, RED); s.poly([[x, py - 5], [x, py + 5], [x - 9, py]], 0, RED); s.text("A", x + 5, py - 4, { size: 11, bold: true, color: RED }); }

  // Måttkedjor: öppningar närmast huset och yttermått utanför.
  const chain = (points: number[], place: (v: number) => Point) => points.slice(1).forEach((v, n) => { const a = points[n]!; if (v - a > 0.02) s.dim(place(a), place(v), sv(v - a, 2), { size: (v - a) * k < 24 ? 5.5 : 7 }); });
  const stops = (side: Side, length: number) => [0, ...b.openings.filter((o) => o.side === side).flatMap((o) => [o.at - o.w / 2, o.at + o.w / 2]).sort((x, y) => x - y), length];
  const below = -1.2 * Math.max(k, 50);
  chain(stops("S", b.W), (v) => [at(v, 0)[0], oy + below]);
  s.dim([ox, at(0, b.D)[1] + 27], [at(b.W, 0)[0], at(0, b.D)[1] + 27], m(b.W), { size: 9 });
  chain(stops("W", b.D), (v) => [ox - 16, at(0, v)[1]]);
  s.dim([ox - 38, oy], [ox - 38, at(0, b.D)[1]], m(b.D), { size: 9 });
  s.text("Plan 1", 60, 788, { size: 14, bold: true });
  const total = b.rooms.reduce((sum, r) => sum + roomArea(r), 0);
  const living = b.rooms.filter((r) => r.furniture !== "garage" && r.furniture !== "storage").reduce((sum, r) => sum + roomArea(r), 0);
  table(s, 60, 118, "Areor", [["Byggnadsarea (BYA)", `${sv(b.W * b.D)} m²`], [b.kind === "garage" || b.kind === "accessory" ? "Rummens area" : "Boarea (BOA)", `${sv(b.kind === "garage" || b.kind === "accessory" ? total : living)} m²`]], 200);
  s.text(`Yttervägg ${Math.round(b.wall * 1000)} mm. Innervägg ${PARTITION * 1000} mm. Mått i meter.`, 300, 102, { size: 8 });
  s.text(b.kind === "facade_change" ? "Röda fönster ersätts. Planlösningen ändras inte." : b.kind === "garage" || b.kind === "accessory" ? (b.kind === "garage" ? "Streckade ytor visar uppställda bilar." : "Byggnaden har inget kök eller badrum.") : "K kyl, F frys, U ugn, DM diskmaskin, TM tvättmaskin, TT torktumlare, G garderob.", 300, 88, { size: 8 });
  scaleBar(s, k, 300, 54, 5);
}
const LABEL_AT: Partial<Record<Room["furniture"], number>> = { living: 0.85, kitchenN: 0.12, kitchenS: 0.86, double: 0.1, single: 0.36, bath: 0.4, laundry: 0.36, garage: 0.5 };

function furnish(s: Sheet, k: number, r: Room, at: (x: number, y: number) => Point) {
  const w = 0.45;
  /** u räknas från rummets inre sida, så att möbleringen följer med när huset spegelvänds. */
  const box = (u: number, v: number, bw: number, bh: number, label = "") => {
    const x = r.mirrored ? r.x + r.w - u - bw : r.x + u;
    s.rect(...at(x, r.y + v), bw * k, bh * k, w, WHITE, SOFT);
    if (label) s.text(label, ...at(x + bw / 2, r.y + v + bh / 2 - 0.06), { size: Math.min(6.5, k * 0.12), align: "center", color: SOFT });
  };
  const ring = (u: number, v: number, radius: number) => s.circle(...at(r.mirrored ? r.x + r.w - u : r.x + u, r.y + v), radius * k, w, WHITE, SOFT);
  if (r.furniture === "living") { box(r.w - 1.05, r.h / 2 - 1.1, 0.95, 2.2); box(r.w - 0.3, r.h / 2 - 1.1, 0.2, 2.2); box(r.w - 2, r.h / 2 - 0.55, 0.6, 1.1); if (r.name !== "Allrum") box(0.05, r.h / 2 - 0.8, 0.4, 1.6, "TV"); }
  if (r.furniture === "kitchenN" || r.furniture === "kitchenS") {
    const v = r.furniture === "kitchenN" ? r.h - 0.62 : 0.02;
    const items = ["K", "F", "", "DM", "", "U"];
    const size = Math.min(0.6, (r.w - 0.1) / items.length);
    items.forEach((label, n) => box(0.05 + n * size, v, size, 0.6, label));
    ring(0.05 + 4.5 * size, v + 0.3, 0.18);
    const [tw, tv] = [Math.min(1.8, r.w * 0.45), r.furniture === "kitchenN" ? r.h * 0.34 : r.h * 0.44];
    const tu = (r.w - tw) / 2;
    for (const f of [0.2, 0.5, 0.8]) { box(tu + tw * f - 0.2, tv - 0.32, 0.4, 0.4); box(tu + tw * f - 0.2, tv + 0.72, 0.4, 0.4); }
    box(tu, tv, tw, 0.8);
  }
  if (r.furniture === "double") { const u = r.w - 2.05; const v = r.h * 0.5 - 0.85; box(u, v, 2, 1.6); box(r.w - 0.55, v + 0.1, 0.45, 0.65); box(r.w - 0.55, v + 0.85, 0.45, 0.65); if (r.w > 3) for (const n of [0, 1]) box(0.05, r.h * 0.25 + n * 0.6, 0.6, 0.6, "G"); }
  if (r.furniture === "single") { box(r.w - 0.95, r.h - 2.1, 0.9, 2.05); box(r.w - 0.8, r.h - 0.5, 0.6, 0.35); box(0.05, r.h - 1.35, 0.55, 1.2); }
  if (r.furniture === "bath") { box(0.05, r.h - 0.95, 0.9, 0.9); ring(0.5, r.h - 0.5, 0.05); box(r.w - 0.5, r.h - 0.75, 0.45, 0.6); box(r.w - 0.25, r.h - 1.5, 0.2, 0.4); ring(r.w - 0.42, r.h - 1.3, 0.17); }
  if (r.furniture === "laundry") { box(0.03, r.h - 1.6, 0.6, 0.6, "TM/TT"); }
  if (r.furniture === "hall") { for (const n of [0, 1, 2]) if (r.h > 3) box(r.w - 0.62, 0.1 + n * 0.6, 0.6, 0.6, "G"); }
  if (r.furniture === "garage") for (const n of [0, 1]) { const x = r.x + r.w * (0.27 + n * 0.46) - 0.9; s.rect(...at(x, r.y + 0.6), 1.8 * k, 4.5 * k, 0.5, undefined, SOFT, [4, 3]); s.rect(...at(x + 0.2, r.y + 1.5), 1.4 * k, 2.4 * k, 0.4, undefined, FAINT); }
  if (r.furniture === "storage") box(r.w - 0.5, r.h * 0.2, 0.45, r.h * 0.6, "Hylla");
}

// Fasader och sektioner

function facades(s: Sheet, k: number, b: Building, property: string) {
  const site = siteFor(property, b);
  const views: [Side, string, number][] = [["S", "Fasad mot söder", 0], ["N", "Fasad mot norr", 0], ["E", "Fasad mot öster", 1], ["W", "Fasad mot väster", 1]];
  const column = Math.max(b.W * k + 110, 440);
  views.forEach(([side, name], n) => {
    const long = side === "S" || side === "N";
    const length = long ? b.W : b.D;
    const [ox, oy] = [84 + (n % 2) * column, n < 2 ? 566 : 312];
    const at = (u: number, z: number): Point => [ox + u * k, oy + z * k];
    /** Avstånd från fasadens vänstra kant, sett utifrån. */
    const across = (v: number) => (side === "S" || side === "E" ? v : length - v);
    const slope = Math.tan((b.pitch * Math.PI) / 180);
    const eave = b.wallHeight - OVERHANG * slope;
    const top = (u: number) => (long ? b.wallHeight : b.wallHeight + Math.min(u, length - u) * slope);
    const wall: Point[] = long ? [at(0, -0.2), at(length, -0.2), at(length, b.wallHeight), at(0, b.wallHeight)] : [at(0, -0.2), at(length, -0.2), at(length, b.wallHeight), at(length / 2, b.ridge - b.roof), at(0, b.wallHeight)];
    s.poly(wall, 0.9, WHITE);
    for (let u = 0.3; u < length; u += 0.3) s.line(...at(u, 0.05), ...at(u, top(u)), 0.2, FAINT);
    s.rect(...at(0, -0.2), length * k, 0.25 * k, 0.5, [0.8, 0.8, 0.8]);
    if (long) {
      const roof: Point[] = [at(-0.35, eave), at(length + 0.35, eave), at(length + 0.35, b.ridge), at(-0.35, b.ridge)];
      s.poly(roof, 1, [0.84, 0.85, 0.85]);
      if (b.roofStyle === "tile") for (let z = eave + 0.18; z < b.ridge; z += 0.18) s.line(...at(-0.35, z), ...at(length + 0.35, z), 0.25, SOFT);
      else for (let u = 0; u < length + 0.3; u += 0.55) s.line(...at(u, eave), ...at(u, b.ridge), 0.3, SOFT);
      s.rect(...at(-0.45, eave - 0.05), (length + 0.9) * k, 0.12 * k, 0.6, [0.5, 0.5, 0.5]);
      for (const u of [0.12, length - 0.12]) s.line(...at(u, eave), ...at(u, 0), 1.2, SOFT);
    } else s.poly([at(-OVERHANG, eave), at(length / 2, b.ridge - b.roof), at(length + OVERHANG, eave), at(length + OVERHANG, eave + b.roof), at(length / 2, b.ridge), at(-OVERHANG, eave + b.roof)], 1, [0.7, 0.72, 0.72]);
    for (const o of b.openings.filter((q) => q.side === side)) {
      const u = across(o.at) - o.w / 2;
      const stroke = o.isNew && b.kind === "facade_change" ? RED : INK;
      s.rect(...at(u - 0.08, o.sill - (o.sill ? 0.08 : 0)), (o.w + 0.16) * k, (o.h + (o.sill ? 0.16 : 0.08)) * k, 0.5, WHITE, stroke);
      if (o.kind === "gate") { s.rect(...at(u, o.sill), o.w * k, o.h * k, 0.7, [0.95, 0.95, 0.95]); for (let z = 0.44; z < o.h; z += 0.44) s.line(...at(u, z), ...at(u + o.w, z), 0.4, SOFT); continue; }
      s.rect(...at(u, o.sill), o.w * k, o.h * k, 0.7, o.kind === "door" ? [0.82, 0.84, 0.83] : GLASS, stroke);
      if (o.kind === "door") { s.rect(...at(u + o.w * 0.3, 1.2), o.w * 0.4 * k, 0.6 * k, 0.4, GLASS); s.circle(...at(u + o.w * 0.86, 1), 0.8, 0, INK); }
      else { const parts = o.w > 2 ? 3 : o.w > 1 ? 2 : 1; for (let q = 1; q < parts; q++) s.line(...at(u + (o.w / parts) * q, o.sill), ...at(u + (o.w / parts) * q, o.sill + o.h), 0.8, stroke); }
    }
    if (b.extensionAt !== null) {
      const westEnd = b.extensionAt < b.W / 2;
      if (long) { const e = across(b.extensionAt); s.line(...at(e, -0.6), ...at(e, b.ridge + 0.35), 1, RED, [8, 3, 2, 3]); const right = side === "S" ? !westEnd : westEnd; s.text("Tillbyggnad", ...at(right ? length : 0, b.ridge + 0.2), { size: 8, bold: true, color: RED, align: right ? "right" : "left" }); }
      else if ((side === "W") === westEnd) s.text("Tillbyggnad", ...at(length, b.ridge + 0.1), { size: 8, bold: true, color: RED, align: "right" });
    }
    // Ny mark heldragen, befintlig mark streckad.
    s.line(...at(-1.4, -0.2), ...at(length + 1.4, -0.2), 1.8);
    const ground = (u: number) => { const v = across(u); const [x, y] = side === "S" ? [v, 0] : side === "N" ? [v, b.D] : side === "E" ? [b.W, v] : [0, v]; return site.level(site.main.x + x, site.main.y + y) - b.floorLevel; };
    s.polyline(Array.from({ length: 12 }, (_, q) => { const u = -1.4 + ((length + 2.8) * q) / 11; return at(u, ground(u)); }), 0.9, GREEN, [5, 3]);
    s.text(name, ox, oy + b.ridge * k + 22, { size: 12, bold: true });
    const [mx] = at(length + (long ? 0.75 : 1), 0);
    for (const [z, label] of [[b.ridge, "Nock"], [0, "FG"]] as const) { s.line(mx - 8, oy + z * k, mx + 8, oy + z * k, 0.5); levelMark(s, mx, oy + z * k, `${label} ${level(b.floorLevel + z)}`); }
    s.text(`Ny marknivå ${level(b.groundLevel)}`, ox, oy - 26, { size: 7.5 });
    s.text(`Befintlig marknivå ${level(b.floorLevel + ground(0))} till ${level(b.floorLevel + ground(length))}`, ox + 104, oy - 26, { size: 7.5, color: GREEN });
  });
  table(s, 60, 232, "Material och kulör", [["Fasad", b.facade], ["Tak", b.roofing], ["Fönster och dörrar", "Trä och aluminium, NCS S 7500-N"], ["Sockel", "Puts, grå, NCS S 4500-N"], ["Takvinkel", `${b.pitch}°`]], 330);
  s.line(430, 214, 458, 214, 1.8); s.text("Ny marknivå", 468, 211, { size: 8 });
  s.line(430, 198, 458, 198, 0.9, GREEN, [5, 3]); s.text("Befintlig marknivå", 468, 195, { size: 8 });
  if (b.kind === "facade_change") { s.rect(430, 176, 28, 10, 0.8, GLASS, RED); s.text("Nytt fönster eller fönsterdörr", 468, 178, { size: 8 }); }
  scaleBar(s, k, 430, 140, 5);
}

/** Tvärsnitt genom huset. Används i både sektionen och marksektionen. */
function crossSection(s: Sheet, k: number, b: Building, at: (y: number, z: number) => Point, detailed: boolean) {
  const slope = Math.tan((b.pitch * Math.PI) / 180);
  const eave = b.wallHeight - OVERHANG * slope;
  const dark: Color = [0.25, 0.28, 0.27];
  const roof: Point[] = [at(-OVERHANG, eave), at(b.D / 2, b.ridge - b.roof), at(b.D + OVERHANG, eave), at(b.D + OVERHANG, eave + b.roof), at(b.D / 2, b.ridge), at(-OVERHANG, eave + b.roof)];
  s.poly([at(0, 0), at(b.D, 0), at(b.D, b.wallHeight), at(b.D / 2, b.ridge - b.roof), at(0, b.wallHeight)], 0.6, WHITE);
  s.poly([at(-0.05, -0.55), at(b.D + 0.05, -0.55), at(b.D + 0.05, -0.12), at(-0.05, -0.12)], 0.6, [0.93, 0.9, 0.78]);
  if (detailed) s.hatch([at(-0.05, -0.55), at(b.D + 0.05, -0.55), at(b.D + 0.05, -0.12), at(-0.05, -0.12)], 6, SOFT);
  s.rect(...at(0, -0.12), b.D * k, 0.12 * k, 0.6, [0.7, 0.7, 0.7]);
  for (const y of [0, b.D - b.wall]) { const [x, z] = at(y, 0); s.rect(x, z, b.wall * k, b.wallHeight * k, 0.9, detailed ? [0.93, 0.9, 0.78] : dark); if (detailed) s.hatch([[x, z], [x + b.wall * k, z], [x + b.wall * k, z + b.wallHeight * k], [x, z + b.wallHeight * k]], 5, SOFT); }
  s.poly(roof, 1.1, detailed ? WHITE : dark);
  if (!detailed) return;
  s.hatch(roof, 5, SOFT);
  s.poly(roof, 1.1);
  const ceiling = b.wallHeight - 0.25;
  s.rect(...at(b.wall, ceiling), (b.D - 2 * b.wall) * k, 0.12 * k, 0.6, [0.85, 0.85, 0.85]);
  const under = (y: number) => b.wallHeight + Math.min(y, b.D - y) * slope - 0.06;
  for (const [y1, z1, y2, z2] of [[b.D / 2, under(b.D / 2), b.D * 0.36, ceiling + 0.12], [b.D / 2, under(b.D / 2), b.D * 0.64, ceiling + 0.12], [b.D * 0.36, ceiling + 0.12, b.D * 0.25, under(b.D * 0.25)], [b.D * 0.64, ceiling + 0.12, b.D * 0.75, under(b.D * 0.75)]] as const) s.line(...at(y1, z1), ...at(y2, z2), 1, SOFT);
  const cut = b.rooms.filter((r) => b.cut >= r.x && b.cut <= r.x + r.w).sort((p, q) => p.y - q.y);
  cut.forEach((r, n) => {
    if (n > 0 && r.y - (cut[n - 1]!.y + cut[n - 1]!.h) > 0.01) s.rect(...at(r.y - PARTITION, 0), PARTITION * k, ceiling * k, 0.7, [0.8, 0.8, 0.8]);
    s.text(r.name, ...at(r.y + r.h / 2, 1.35), { size: 11, bold: true, align: "center" });
  });
  for (const o of b.openings.filter((q) => (q.side === "S" || q.side === "N") && Math.abs(q.at - b.cut) < q.w / 2)) { const y = o.side === "S" ? 0 : b.D - b.wall; s.rect(...at(y, o.sill), b.wall * k, o.h * k, 0.6, WHITE); s.line(...at(y + b.wall / 2, o.sill), ...at(y + b.wall / 2, o.sill + o.h), 1.2, BLUE); }
}

function section(s: Sheet, k: number, b: Building) {
  const [ox, oy] = [450 - (b.D * k) / 2, 330];
  const at = (y: number, z: number): Point => [ox + y * k, oy + z * k];
  const ground: Point[] = [at(-2.6, -0.24), at(0, -0.2), at(0, -0.55), at(b.D, -0.55), at(b.D, -0.2), at(b.D + 2.6, -0.14), at(b.D + 2.6, -1.3), at(-2.6, -1.3)];
  s.poly(ground, 0, GROUND); s.hatch(ground, 9, [0.75, 0.72, 0.64]);
  s.line(...at(-2.6, -0.24), ...at(0, -0.2), 1.8); s.line(...at(b.D, -0.2), ...at(b.D + 2.6, -0.14), 1.8);
  crossSection(s, k, b, at, true);
  s.dim(at(-1.5, -0.2), at(-1.5, b.wallHeight + b.roof), `Byggnadshöjd ${m(b.buildingHeight)}`, { size: 9 }); s.line(...at(-1.6, b.wallHeight + b.roof), ...at(0, b.wallHeight + b.roof), 0.4, SOFT, [3, 2]);
  s.dim(at(b.D + 1.5, -0.2), at(b.D + 1.5, b.ridge), `Nockhöjd ${m(b.ridgeHeight)}`, { size: 9 }); s.line(...at(b.D / 2, b.ridge), ...at(b.D + 1.6, b.ridge), 0.4, SOFT, [3, 2]);
  s.dim(at(b.wall + 0.5, 0), at(b.wall + 0.5, b.wallHeight - 0.25), `Rumshöjd ${sv(b.wallHeight - 0.25, 2)} m`, { size: 8 });
  s.dim(at(0, -1.6), at(b.D, -1.6), m(b.D), { size: 9 });
  levelMark(s, ...at(b.D * 0.6, 0), `Färdigt golv ${level(b.floorLevel)}`);
  levelMark(s, ...at(-2.2, -0.23), level(b.groundLevel)); levelMark(s, ...at(b.D + 1.95, -0.16), level(b.groundLevel + 0.04));
  s.text("Ny marknivå", ...at(-2.55, 0.12), { size: 7.5, color: SOFT });
  const [ax, ay] = at(b.D * 0.78 + 0.5, b.wallHeight + b.D * 0.22 * Math.tan((b.pitch * Math.PI) / 180) + b.roof + 0.35);
  s.text(`Takvinkel ${b.pitch}°`, ax, ay, { size: 10, bold: true });
  s.text("Sektion A-A", 60, 788, { size: 14, bold: true }); s.text("Snittets läge visas på planritningen", 60, 772, { size: 8, color: SOFT });
  const notes: [string, string[]][] = [
    ["Tak", [b.roofing, "Läkt och underlagstäckning", `Takstolar i trä, takvinkel ${b.pitch}°`, b.kind === "garage" ? "Oisolerat" : "Lösull på bjälklag, 450 mm"]],
    ["Yttervägg", [b.facade, "Luftspalt och vindskydd", b.kind === "garage" ? "Regelstomme" : "Regelstomme med mineralull", "Ångspärr och gips"].slice(0, b.kind === "garage" ? 3 : 4)],
    ["Grund", ["Betongplatta, 120 mm", b.kind === "garage" ? "Cellplast, 100 mm" : "Cellplast, 300 mm", "Dränerande makadam, 150 mm"]],
  ];
  let y = 700;
  for (const [title, lines] of notes) { s.text(title, 880, y, { size: 9.5, bold: true }); y -= 15; for (const l of lines) { s.text(l, 880, y, { size: 8.5 }); y -= 13; } y -= 12; }
  scaleBar(s, k, 884, 214, 4);
}

function landSection(s: Sheet, k: number, b: Building, i: DrawingInput) {
  const site = siteFor(i.property, b);
  const front = site.main.y;
  const x = site.main.x + b.W / 2;
  const [ox, oy] = [440 - (site.depth * k) / 2, 400];
  const at = (y: number, z: number): Point => [ox + y * k, oy + (z - b.floorLevel) * k];
  const old = Array.from({ length: 25 }, (_, n) => { const y = -6 + ((site.depth + 12) * n) / 24; return [y, site.level(x, y)] as const; });
  // Marken planas ut runt huset och möter den gamla marken fyra meter bort.
  const fresh = (y: number) => { const g = b.groundLevel; const d = Math.max(front - 2 - y, y - (front + b.D + 2), 0); return d >= 4 ? site.level(x, y) : g + (site.level(x, y) - g) * (d / 4); };
  const now = Array.from({ length: 61 }, (_, n) => { const y = -6 + ((site.depth + 12) * n) / 60; return at(y, fresh(y)); });
  const base = at(0, Math.min(site.level(x, -6), b.floorLevel) - 3)[1];
  const body: Point[] = [...now, [now.at(-1)![0], base], [now[0]![0], base]];
  s.poly(body, 0, GROUND); s.hatch(body, 9, [0.78, 0.75, 0.67]);
  crossSection(s, k, b, (y, z) => at(front + y, b.floorLevel + z), false);
  s.polyline(now, 1.8); s.polyline(old.map(([y, z]) => at(y, z)), 1, GREEN, [6, 3]);
  s.text(b.kind === "facade_change" ? "Befintligt hus" : b.name, ...at(front + b.D / 2, b.floorLevel + 1.2), { size: 8, bold: true, align: "center" });
  for (const [y, label] of [[0, "Fastighetsgräns mot gatan"], [site.depth, "Fastighetsgräns"]] as const) { s.line(at(y, 0)[0], base - 6, at(y, 0)[0], oy + 9 * k, 0.9, RED, [9, 3, 2, 3]); s.text(label, at(y, 0)[0] + 5, oy + 8.7 * k, { size: 8, color: RED }); }
  s.text("Exempelgatan", ...at(-4.6, b.floorLevel + 1.4), { size: 8, color: SOFT, align: "center" });
  for (const y of [1, front - 1.4, front + b.D + 1.4, site.depth - 2]) levelMark(s, ...at(y, fresh(y)), level(fresh(y)));
  const line = base - 20;
  s.dim([at(0, 0)[0], line], [at(front, 0)[0], line], m(front)); s.dim([at(front, 0)[0], line], [at(front + b.D, 0)[0], line], m(b.D)); s.dim([at(front + b.D, 0)[0], line], [at(site.depth, 0)[0], line], m(site.depth - front - b.D));
  s.text("Marksektion B-B", 60, 788, { size: 14, bold: true }); s.text("Snitt från gatan till bakre gränsen, genom husets mitt", 60, 772, { size: 8, color: SOFT });
  s.line(880, 700, 908, 700, 1.8); s.text("Ny marknivå", 918, 697, { size: 8.5 });
  s.line(880, 682, 908, 682, 1, GREEN, [6, 3]); s.text("Befintlig marknivå", 918, 679, { size: 8.5 });
  table(s, 880, 640, "Höjder", [["Färdigt golv", level(b.floorLevel)], ["Ny marknivå vid huset", level(b.groundLevel)], ["Befintlig mark vid gatan", level(site.level(x, 0))], ["Befintlig mark vid bakre gränsen", level(site.level(x, site.depth))]]);
  scaleBar(s, k, 884, 214, 10);
}

// Textdokument i A4

type Flow = { heading: (text: string) => void; paragraph: (text: string) => void; facts: (rows: [string, string][]) => void };
async function a4(title: string, i: DrawingInput, write: (s: Sheet, f: Flow, y: () => number) => void): Promise<Pdf> {
  const s = await Sheet.create(...A4);
  s.text(i.organization ?? "Exempelhus", 56, 792, { size: 9, bold: true });
  s.text("FIKTIV EXEMPELHANDLING", 539, 792, { size: 9, bold: true, color: RED, align: "right" });
  s.line(56, 784, 539, 784, 0.8);
  s.text(title, 56, 746, { size: 21, bold: true });
  s.text([i.property, i.project, i.date].filter(Boolean).join("  |  "), 56, 727, { size: 9.5, color: SOFT });
  let y = 698;
  write(s, {
    heading: (text) => { y -= 6; s.text(text, 56, y, { size: 11.5, bold: true }); y -= 17; },
    paragraph: (text) => { for (const line of s.wrap(text, 9.5, 483)) { s.text(line, 56, y, { size: 9.5 }); y -= 14; } y -= 5; },
    facts: (rows) => { for (const [k, v] of rows) { s.text(k, 56, y, { size: 9, color: SOFT }); const lines = s.wrap(v, 9.5, 320); for (const l of lines) { s.text(l, 219, y, { size: 9.5 }); y -= 13; } s.line(56, y + 8, 539, y + 8, 0.3, FAINT); y -= 5; } y -= 6; },
  }, () => y);
  s.line(56, 50, 539, 50, 0.5, FAINT);
  s.text("Skapad för demo. Får inte användas i ett verkligt ärende.", 56, 37, { size: 8, color: SOFT });
  return s.finish(`${title} ${i.property}`);
}

async function textDocument(i: DrawingInput, b: Building): Promise<Pdf> {
  const site = siteFor(i.property, b);
  const type = PROJECT_TYPES[typeOf(i)].label;
  const total = b.rooms.reduce((sum, r) => sum + roomArea(r), 0);
  const changed = b.kind === "facade_change";
  const measures: [string, string][] = [["Byggnadsarea", `${sv(b.W * b.D)} m²`], ["Byggnadshöjd", m(b.buildingHeight)], ["Nockhöjd", m(b.ridgeHeight)], ["Takvinkel", `${b.pitch}°`], ["Färdigt golv", level(b.floorLevel)]];
  switch (i.type) {
    case "application_form": return applicationForm(i, b, type);
    case "technical_description": return a4("Teknisk beskrivning", i, (_s, f) => {
      f.heading("Projektet"); f.facts([["Åtgärd", type], ["Byggnad", `${b.name}, ett plan`], ...measures]);
      f.heading("Konstruktion"); f.facts([
        ["Grund", b.kind === "garage" ? "Betongplatta 120 mm på 100 mm cellplast och 150 mm makadam" : "Betongplatta 120 mm på 300 mm cellplast och 150 mm makadam"],
        ["Yttervägg", `${b.facade}. Luftspalt, vindskydd${b.kind === "garage" ? " och regelstomme" : ", isolerad regelstomme, ångspärr och gips"}. Totalt ${Math.round(b.wall * 1000)} mm`],
        ["Tak", `${b.roofing}. Läkt, underlagstäckning och takstolar i trä${b.kind === "garage" ? "" : ". 450 mm lösull på bjälklaget"}`], ["Fönster och dörrar", "Trä och aluminium, NCS S 7500-N"]]);
      f.heading("Installationer"); f.facts(b.kind === "garage" || b.kind === "accessory" ? [["El", "Ansluts från bostadshuset"], ["Dagvatten", "Stuprör till stenkista på den egna fastigheten"]] : [["Uppvärmning", "Luftvattenvärmepump med vattenburen golvvärme"], ["Ventilation", "Från- och tilluft med värmeåtervinning"], ["Vatten och avlopp", "Ansluts till kommunens nät i anslutningspunkten"], ["Dagvatten", "Stuprör till stenkista på den egna fastigheten"]]);
      f.heading("Brand och tillgänglighet"); f.paragraph("Rum där någon vistas mer än tillfälligt har fönster eller dörr för utrymning. Entrén nås utan trappsteg. " + (b.rooms.some((r) => r.furniture === "double") ? "Brandvarnare placeras i anslutning till sovrum." : "Avståndet till andra byggnader framgår av situationsplanen."));
    });
    case "control_plan": return a4("Förslag till kontrollplan", i, (s, f, y) => {
      f.facts([["Åtgärd", type], ["Byggherre", i.customer ?? "Se ansökan"], ["Kontrollansvarig", "Utses före det tekniska samrådet"]]);
      const columns: [string, number][] = [["Kontrollpunkt", 56], ["Vem", 262], ["Metod", 322], ["Kontroll mot", 402], ["Datum, sign.", 482]];
      let row = y() - 4;
      s.rect(56, row - 6, 483, 18, 0, OLD);
      for (const [c, x] of columns) s.text(c, x + 3, row, { size: 8.5, bold: true });
      const points: [string, string, string, string][] = changed
        ? [["Lovet och startbeskedet finns på plats", "BH", "Granskning", "Beslutet"], ["Fönstrens storlek och placering", "E", "Mätning", "Fasadritning"], ["Bärande balk över ny öppning", "E", "Besiktning", "K-ritning"], ["Fukttätning runt fönster", "E", "Besiktning", "Anvisning"], ["Kulör och material", "BH", "Okulärt", "Fasadritning"]]
        : [["Lovet och startbeskedet finns på plats", "BH", "Granskning", "Beslutet"], ["Byggnadens läge är utsatt", "S", "Mätning", "Situationsplan"], ["Schaktbotten och dränering", "E", "Okulärt", "Markritning"], ["Isolering och armering före gjutning", "E", "Besiktning", "K-ritning"], ["Fuktmätning i betongplattan", "E", "Mätning", "Anvisning"], ["Stommens infästning och stabilitet", "E", "Besiktning", "K-ritning"], ["Ångspärr och lufttäthet", "E", "Provning", "Beskrivning"], ["Tätskikt i våtrum", "E", "Besiktning", "Branschregler"], ["Taksäkerhet och tätning av taket", "E", "Okulärt", "Anvisning"], ["Injustering av ventilation", "E", "Mätning", "Protokoll"], ["Brandvarnare och utrymning", "KA", "Besiktning", "Beskrivning"], ["Höjder och marknivåer", "S", "Mätning", "Marksektion"], ["Avfall är sorterat och bortfört", "BH", "Granskning", "Avfallsplan"]];
      for (const p of points) { row -= 21; p.forEach((v, n) => s.text(v, columns[n]![1] + 3, row, { size: 8.5 })); s.line(56, row - 6, 539, row - 6, 0.4, FAINT); }
      s.text("BH byggherre, E entreprenör, S mätningsteknisk sakkunnig, KA kontrollansvarig", 56, row - 26, { size: 8, color: SOFT });
      for (const [n, label] of ["Ort och datum", "Byggherrens underskrift"].entries()) { s.line(56 + n * 250, row - 84, 276 + n * 250 + (n ? 13 : 0), row - 84, 0.6); s.text(label, 56 + n * 250, row - 95, { size: 8, color: SOFT }); }
    });
    case "zoning_plan": return a4("Utdrag ur detaljplan", i, (_s, f) => {
      f.paragraph("Planen är påhittad och gäller inte för någon verklig fastighet. Kontrollera alltid gällande detaljplan hos kommunen.");
      f.heading("Planbestämmelser"); f.facts([["B", "Bostäder"], ["Prickad mark", "Marken får inte förses med byggnad, sex meter från gatan"], ["e1", "Största byggnadsarea är 25 procent av fastighetens area"], ["h1", "Högsta nockhöjd är 8,0 meter"], ["o1", "Takvinkeln får vara mellan 15 och 35 grader"], ["p1", "Huvudbyggnad placeras minst 4,5 meter från fastighetsgräns"]]);
      f.heading("Projektets mått"); f.facts([["Fastighetens area", `${square(site.area)} m²`], ["Byggnadsarea totalt", `${sv(site.builtArea)} m², ${sv((site.builtArea / site.area) * 100)} procent`], ["Nockhöjd", m(b.ridgeHeight)], ["Takvinkel", `${b.pitch}°`]]);
    });
    default: return a4(i.type === "other" ? "Areasammanställning" : DOCUMENT_LABEL[i.type], i, (_s, f) => {
      f.heading("Byggnaden"); f.facts([["Åtgärd", type], ...measures]);
      f.heading("Rum"); f.facts([...b.rooms.slice(0, 18).map((r): [string, string] => [r.name, `${sv(roomArea(r))} m²`]), ["Summa", `${sv(total)} m²`]]);
    });
  }
}

async function applicationForm(i: DrawingInput, b: Building, type: string): Promise<Pdf> {
  const s = await Sheet.create(...A4);
  s.text("Ansökan om bygglov", 48, 780, { size: 21, bold: true });
  s.text("FIKTIV EXEMPELHANDLING. Detta är inte en kommunal blankett.", 48, 763, { size: 9, bold: true, color: RED });
  let y = 742;
  const heading = (text: string) => { s.rect(48, y - 15, 499, 17, 0, [0.88, 0.92, 0.9]); s.text(text, 54, y - 10, { size: 9.5, bold: true }); y -= 15; };
  const row = (cells: [label: string, value: string, share: number][]) => { let x = 48; for (const [label, value, share] of cells) { const w = 499 * share; s.rect(x, y - 31, w, 31, 0.5, undefined, SOFT); s.text(label, x + 5, y - 10, { size: 6.5, color: SOFT }); s.text(value, x + 5, y - 24, { size: 10 }); x += w; } y -= 31; };
  const checks = (items: [string, boolean][], columns: number) => {
    const rows = Math.ceil(items.length / columns);
    s.rect(48, y - rows * 17 - 6, 499, rows * 17 + 6, 0.5, undefined, SOFT);
    items.forEach(([label, on], n) => { const [x, cy] = [56 + (n % columns) * (499 / columns), y - 15 - Math.floor(n / columns) * 17]; s.rect(x, cy - 1, 8, 8, 0.7); if (on) { s.line(x + 1.5, cy + 0.5, x + 6.5, cy + 5.5, 1.3); s.line(x + 1.5, cy + 5.5, x + 6.5, cy + 0.5, 1.3); } s.text(label, x + 13, cy, { size: 8.5 }); });
    y -= rows * 17 + 6;
  };
  heading("1. Fastighet"); row([["Fastighetsbeteckning", i.property, 0.5], ["Kommun", i.municipality ?? "-", 0.5]]); row([["Fastighetens adress", i.address || "-", 1]]); y -= 9;
  heading("2. Sökande"); row([["Byggherre", i.customer ?? "Se fullmakt", 0.5], ["Ombud", i.organization ?? "Se fullmakt", 0.5]]); row([["Telefon", "070-000 00 00", 0.5], ["Faktureringsreferens", i.project, 0.5]]); y -= 9;
  const kind = typeOf(i);
  heading("3. Ansökan gäller"); checks([["Nybyggnad", /^new_|garage|accessory/.test(kind)], ["Tillbyggnad", kind === "extension"], ["Fasadändring", kind === "facade_change"], ["Ändrad användning", kind === "change_of_use"], ["Rivning", kind === "demolition"], ["Markåtgärd", kind === "ground_works"]], 3);
  row([["Beskrivning av åtgärden", `${type}, ${b.name.toLowerCase()} i ett plan`, 1]]); y -= 9;
  heading("4. Mått och utförande"); row([["Byggnadsarea", `${sv(b.W * b.D)} m²`, 0.25], ["Byggnadshöjd", m(b.buildingHeight), 0.25], ["Nockhöjd", m(b.ridgeHeight), 0.25], ["Takvinkel", `${b.pitch}°`, 0.25]]);
  row([["Fasad, material och kulör", b.facade, 0.58], ["Tak, material och kulör", b.roofing, 0.42]]); y -= 9;
  const changed = b.kind === "facade_change";
  heading("5. Bifogade handlingar"); checks([["Situationsplan", !changed], ["Planritning", !changed], ["Fasadritning", true], ["Sektionsritning", !changed && b.kind !== "garage" && b.kind !== "accessory"], ["Nybyggnadskarta", b.kind === "villa" || b.kind === "rowhouse"], ["Fullmakt", true]], 3); y -= 9;
  heading("6. Tid och kontroll"); row([["Beräknad byggstart", "Efter startbesked", 0.5], ["Kontrollansvarig", "Anges före tekniskt samråd", 0.5]]); y -= 44;
  s.line(48, y, 280, y, 0.6); s.line(300, y, 547, y, 0.6);
  s.text("Ort och datum", 48, y - 11, { size: 7.5, color: SOFT }); s.text("Underskrift", 300, y - 11, { size: 7.5, color: SOFT });
  s.text(i.date ?? "", 48, y + 5, { size: 10 }); s.text("Undertecknas av ombud enligt fullmakt", 300, y + 5, { size: 9, color: SOFT });
  return s.finish(`Ansökan om bygglov ${i.property}`);
}

async function letter(title: string, stamp: string, body: string, facts: [string, string][]): Promise<Pdf> {
  const s = await Sheet.create(595, 842);
  s.rect(40, 772, 515, 34, 1.2, [0.99, 0.94, 0.93], RED);
  s.text(stamp, 297, 784, { size: 12, bold: true, color: RED, align: "center" });
  s.text(title, 56, 726, { size: 20, bold: true });
  let y = 690;
  for (const line of s.wrap(body, 11, 480)) { if (line) s.text(line, 56, y, { size: 11 }); y -= 17; }
  y -= 14;
  for (const [k, v] of facts) { s.text(k, 56, y, { size: 9, color: SOFT }); s.text(v, 200, y, { size: 11 }); y -= 22; }
  return s.finish(title);
}

export const authorizationPdf = (i: { text: string; customerName: string; organizationName: string; property: string; signedAt: string }) =>
  letter("Fullmakt", "SIMULERING - EJ JURIDISKT GILTIG", i.text, [["Fullmaktsgivare", i.customerName], ["Fullmaktshavare", i.organizationName], ["Fastighet", i.property], ["Simulerat signerad", i.signedAt], ["Metod", "Simulerad BankID"]]);

export const decisionPdf = (i: { approved: boolean; property: string; municipalNumber: string; caseNumber: string; date: string }) =>
  letter(i.approved ? "Beslut om bygglov" : "Beslut: ansökan avslås", "FIKTIVT EXEMPELBESLUT",
    i.approved
      ? "Byggnadsnämnden beviljar bygglov för åtgärden enligt ansökan.\n\nÅtgärden får inte påbörjas innan byggnadsnämnden har gett startbesked."
      : "Byggnadsnämnden avslår ansökan om bygglov.\n\nHur beslutet kan överklagas framgår av en bilaga till beslutet.",
    [["Fastighet", i.property], ["Diarienummer", i.municipalNumber], ["Er referens", i.caseNumber], ["Datum", i.date]]);

export const coverSheetPdf = (i: { property: string; caseNumber: string; organization: string; municipality: string; files: string[] }) =>
  letter("Försättsblad", "DEMO - SAMMANSTÄLLT AV BYGGFLÖDE", `Handlingar till ansökan för ${i.property}.\n\n${i.files.map((f, n) => `${n + 1}. ${f}`).join("\n")}`, [["Vår referens", i.caseNumber], ["Inlämnas av", i.organization], ["Kommun", i.municipality]]);
