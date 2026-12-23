import type { ProjectType } from "@/domain/labels";
import type { Point } from "./pdf";

/**
 * Ett påhittat hus och en påhittad tomt, i meter. Alla ritningar i ett ärende läser samma modell,
 * så att mått, fönster och höjder stämmer mellan plan, fasad, sektion och situationsplan.
 * x går från väster till öster och y från söder till norr. Husets sydvästra hörn är origo.
 */
export type Side = "S" | "N" | "E" | "W";
export type Furniture = "living" | "kitchenN" | "kitchenS" | "double" | "single" | "bath" | "laundry" | "hall" | "garage" | "storage" | "none";
export type Room = { name: string; x: number; y: number; w: number; h: number; furniture: Furniture; mirrored: boolean };
export type Opening = { side: Side; at: number; w: number; sill: number; h: number; kind: "window" | "door" | "glass" | "gate"; isNew: boolean };
export type Door = { room: Room; side: Side; f: number; w: number; open: boolean };
export type Building = {
  kind: "villa" | "extension" | "rowhouse" | "garage" | "accessory" | "facade_change";
  name: string; W: number; D: number; wall: number; wallHeight: number; roof: number; pitch: number; rooms: Room[]; openings: Opening[]; doors: Door[];
  /** Snittets läge i x-led. */
  cut: number;
  /** x där en befintlig byggnad slutar och tillbyggnaden börjar. */
  extensionAt: number | null;
  floorLevel: number; groundLevel: number; ridge: number; buildingHeight: number; ridgeHeight: number;
  facade: string; roofing: string; roofStyle: "tile" | "seam";
};
export type SiteObject = { x: number; y: number; w: number; h: number; label: string; isNew: boolean };
export type Site = { boundary: Point[]; objects: SiteObject[]; main: SiteObject; drive: Point[]; area: number; builtArea: number; level: (x: number, y: number) => number; depth: number; width: number };

export const PARTITION = 0.12;
export const OVERHANG = 0.5;

/** Samma fastighet ger alltid samma hus, oavsett varifrån ritningen skapas. */
export function hash(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return h;
}
const pick = <T,>(list: readonly T[], h: number, salt: number): T => list[(h >>> (salt * 3)) % list.length]!;

type Node = { name: string; f: Furniture } | { dir: "x" | "y"; at: number[]; gap?: number; kids: Node[] };
const room = (name: string, f: Furniture): Node => ({ name, f });

function layout(node: Node, x: number, y: number, w: number, h: number, out: Room[]): void {
  if ("name" in node) { out.push({ name: node.name, x, y, w, h, furniture: node.f, mirrored: false }); return; }
  const gap = node.gap ?? PARTITION;
  const total = (node.dir === "x" ? w : h) - gap * (node.kids.length - 1);
  let at = 0;
  node.kids.forEach((kid, i) => {
    const size = total * node.at[i]!;
    if (node.dir === "x") layout(kid, x + at, y, size, h, out); else layout(kid, x, y + at, w, size, out);
    at += size + gap;
  });
}

const VILLA: Node = { dir: "x", at: [0.38, 0.26, 0.36], kids: [
  { dir: "y", at: [0.56, 0.44], gap: 0, kids: [room("Vardagsrum", "living"), room("Kök", "kitchenN")] },
  { dir: "y", at: [0.62, 0.38], kids: [room("Hall", "hall"), { dir: "x", at: [0.56, 0.44], kids: [room("Bad", "bath"), room("Tvätt", "laundry")] }] },
  { dir: "y", at: [0.43, 0.14, 0.43], kids: [
    { dir: "x", at: [0.72, 0.28], kids: [room("Sovrum 1", "double"), room("Klk", "none")] }, room("Passage", "none"),
    { dir: "x", at: [0.5, 0.5], kids: [room("Sovrum 2", "single"), room("Sovrum 3", "single")] }] },
] };
const UNIT: Node = { dir: "y", at: [0.5, 0.5], kids: [
  { dir: "x", at: [0.24, 0.28, 0.48], kids: [room("Bad", "bath"), room("Hall", "hall"), room("Kök", "kitchenS")] },
  { dir: "x", at: [0.44, 0.56], kids: [room("Sovrum", "double"), room("Vardagsrum", "living")] },
] };

type O = [room: string, side: Side, f: number, w: number, sill: number, h: number, kind: Opening["kind"], isNew?: boolean];
type I = [room: string, side: Side, f: number, w: number, open?: boolean];
const VILLA_OPENINGS: O[] = [
  ["Vardagsrum", "S", 0.5, 3, 0, 2.1, "glass"], ["Hall", "S", 0.5, 1, 0, 2.1, "door"], ["Hall", "S", 0.86, 0.4, 0.3, 1.8, "window"], ["Sovrum 1", "S", 0.5, 1.6, 0.8, 1.3, "window"],
  ["Vardagsrum", "W", 0.5, 1.4, 0.6, 1.5, "window"], ["Kök", "W", 0.35, 1.2, 0.8, 1.3, "window"],
  ["Kök", "N", 0.5, 1.8, 1.1, 1, "window"], ["Bad", "N", 0.5, 0.6, 1.5, 0.6, "window"], ["Tvätt", "N", 0.5, 0.9, 0, 2.1, "door"], ["Sovrum 2", "N", 0.5, 1.2, 0.8, 1.3, "window"], ["Sovrum 3", "N", 0.5, 1.2, 0.8, 1.3, "window"],
  ["Klk", "E", 0.5, 0.6, 1.5, 0.6, "window"], ["Passage", "E", 0.5, 0.6, 0.8, 1.3, "window"],
];
const VILLA_DOORS: I[] = [
  ["Hall", "W", 0.55, 1.4, true], ["Passage", "W", 0.5, 0.9, true], ["Bad", "S", 0.6, 0.8], ["Tvätt", "S", 0.5, 0.8],
  ["Sovrum 1", "N", 0.2, 0.8], ["Klk", "W", 0.8, 0.8], ["Sovrum 2", "S", 0.3, 0.8], ["Sovrum 3", "S", 0.5, 0.8],
];

const round = (v: number, step = 0.1) => Math.round(v / step) * step;

export function buildingFor(property: string, projectType: ProjectType): Building {
  const h = hash(property);
  const kind: Building["kind"] = projectType === "extension" ? "extension" : projectType === "new_multi_family_house" ? "rowhouse" : projectType === "garage" ? "garage"
    : projectType === "accessory_building" ? "accessory" : projectType === "facade_change" ? "facade_change" : "villa";
  const wall = kind === "garage" ? 0.2 : kind === "accessory" ? 0.25 : 0.35;
  const D = kind === "garage" ? 6.4 : kind === "accessory" ? 5 : kind === "rowhouse" ? 9.6 : kind === "extension" ? pick([8, 8.4], h, 1) : pick([8.4, 8.6, 8.8], h, 1);
  const unit = 7.2;
  const extension = 4.2;
  const W = kind === "garage" ? pick([7.6, 8.2], h, 2) : kind === "accessory" ? pick([7.2, 7.8], h, 2) : kind === "rowhouse" ? unit * 3 : kind === "extension" ? 11.4 + extension : pick([13.2, 14, 14.8], h, 2);
  const rooms: Room[] = [];
  const openings: Opening[] = [];
  const doors: Door[] = [];
  const add = (found: Room[], os: O[], is: I[]) => {
    const by = (name: string) => found.find((r) => r.name === name)!;
    for (const [name, side, f, w, sill, height, k, isNew] of os) {
      const r = by(name);
      openings.push({ side, at: side === "S" || side === "N" ? r.x + r.w * f : r.y + r.h * f, w, sill, h: height, kind: k, isNew: isNew ?? false });
    }
    for (const [name, side, f, w, open] of is) doors.push({ room: by(name), side, f, w, open: open ?? false });
    rooms.push(...found);
  };
  const inner = D - 2 * wall;
  if (kind === "rowhouse") {
    for (let i = 0; i < 3; i++) {
      const found: Room[] = [];
      layout(UNIT, i * unit + (i === 0 ? wall : wall / 2), wall, unit - (i === 1 ? wall : wall * 1.5), inner, found);
      add(found, [["Bad", "S", 0.5, 0.6, 1.5, 0.6, "window"], ["Hall", "S", 0.5, 1, 0, 2.1, "door"], ["Kök", "S", 0.5, 1.8, 1.1, 1, "window"], ["Sovrum", "N", 0.5, 1.4, 0.8, 1.3, "window"], ["Vardagsrum", "N", 0.5, 2.4, 0, 2.1, "glass"]],
        [["Bad", "E", 0.6, 0.8], ["Kök", "W", 0.6, 0.9, true], ["Kök", "N", 0.6, 1.8, true], ["Sovrum", "S", 0.75, 0.8]]);
    }
  } else if (kind === "garage" || kind === "accessory") {
    const found: Room[] = [];
    const car = kind === "garage";
    layout({ dir: "x", at: [0.72, 0.28], kids: [room(car ? "Garage" : "Hobbyrum", car ? "garage" : "none"), room("Förråd", "storage")] }, wall, wall, W - 2 * wall, inner, found);
    add(found, car
      ? [["Garage", "S", 0.5, 4.8, 0, 2.2, "gate"], ["Förråd", "S", 0.5, 1, 0, 2.1, "door"], ["Garage", "W", 0.5, 1, 1.2, 0.8, "window"], ["Garage", "N", 0.5, 1, 1.2, 0.8, "window"]]
      : [["Hobbyrum", "S", 0.35, 2.4, 0, 2.1, "glass"], ["Förråd", "S", 0.5, 1, 0, 2.1, "door"], ["Hobbyrum", "W", 0.5, 1.2, 0.8, 1.2, "window"], ["Hobbyrum", "N", 0.5, 1.4, 1, 1, "window"]],
    [["Förråd", "W", 0.7, 0.8]]);
  } else {
    const found: Room[] = [];
    const own = kind === "extension" ? W - extension : W;
    layout(VILLA, wall, wall, own - 2 * wall, inner, found);
    const changed = kind === "facade_change" ? VILLA_OPENINGS.map((o): O => (o[0] === "Vardagsrum" || o[0] === "Kök" ? [...o.slice(0, 7), true] as unknown as O : o)) : VILLA_OPENINGS;
    if (kind === "extension") {
      layout(room("Allrum", "living"), own, wall, extension - wall, inner, found);
      // Öppningarna i den gamla gaveln försvinner, och passagen leder in i tillbyggnaden.
      add(found, [...changed.filter((o) => o[1] !== "E"), ["Allrum", "S", 0.5, 2.4, 0, 2.1, "glass", true], ["Allrum", "E", 0.5, 2, 0.6, 1.5, "window", true], ["Allrum", "N", 0.5, 1.4, 0.8, 1.3, "window", true]],
        [...VILLA_DOORS, ["Passage", "E", 0.5, 0.9, true]]);
    } else add(found, changed, VILLA_DOORS);
  }

  let cut = kind === "rowhouse" ? unit * 0.38 : kind === "garage" || kind === "accessory" ? W * 0.36 : wall + ((kind === "extension" ? W - extension : W) - 2 * wall) * 0.47;
  let extensionAt = kind === "extension" ? W - extension : null;
  if (h % 2 === 1 && kind !== "rowhouse") {
    const flip: Record<Side, Side> = { S: "S", N: "N", E: "W", W: "E" };
    for (const r of rooms) { r.x = W - r.x - r.w; r.mirrored = true; }
    for (const o of openings) { if (o.side === "S" || o.side === "N") o.at = W - o.at; o.side = flip[o.side]; }
    for (const d of doors) { if (d.side === "S" || d.side === "N") d.f = 1 - d.f; d.side = flip[d.side]; }
    cut = W - cut;
    if (extensionAt !== null) extensionAt = W - extensionAt;
  }

  const wallHeight = kind === "garage" || kind === "accessory" ? 2.45 : 2.75;
  const roof = kind === "garage" || kind === "accessory" ? 0.25 : 0.4;
  const pitch = kind === "garage" || kind === "accessory" ? pick([18, 22], h, 3) : pick([22, 27, 30], h, 3);
  const floorLevel = 14 + (h % 480) / 10;
  const ridge = wallHeight + roof + (D / 2) * Math.tan((pitch * Math.PI) / 180);
  const [facade, roofing, roofStyle] = pick([
    ["Stående träpanel, vit, NCS S 0502-Y", "Betongpannor, svarta", "tile"], ["Stående träpanel, svart, NCS S 8500-N", "Falsad plåt, svart", "seam"],
    ["Stående träpanel, grå, NCS S 3000-N", "Betongpannor, grafitgrå", "tile"], ["Stående träpanel, röd, NCS S 5040-Y80R", "Lertegel, rött", "tile"],
  ] as const, h, 4);
  return {
    kind, W, D, wall, wallHeight, roof, pitch, rooms, openings, doors, cut, extensionAt, floorLevel, groundLevel: floorLevel - 0.2, ridge,
    buildingHeight: wallHeight + roof + 0.2, ridgeHeight: ridge + 0.2, facade, roofing, roofStyle,
    name: { villa: "Nytt enbostadshus", extension: "Tillbyggnad", rowhouse: "Nya radhus", garage: "Nytt garage", accessory: "Ny komplementbyggnad", facade_change: "Befintligt bostadshus" }[kind],
  };
}

export function siteFor(property: string, b: Building): Site {
  const h = hash(property);
  const small = b.kind === "garage" || b.kind === "accessory";
  const old = { w: 12.6, h: 8.6 };
  const left = pick([6.2, 7, 7.8], h, 5);
  const right = pick([5.4, 6, 6.8], h, 6);
  const front = b.kind === "rowhouse" ? 9 : pick([8.4, 9.2, 10], h, 7);
  const width = small ? Math.max(left + old.w + 3 + b.W + right, 30) : b.W + left + right + 4;
  const depth = small ? 36 : pick([34, 36, 37], h, 8);
  const boundary: Point[] = [[0, 0], [width, -0.9], [width + 1.1, depth - 0.6], [-0.7, depth]];
  const main: SiteObject = small
    ? { x: left + old.w + 3, y: b.kind === "garage" ? 6.6 : 20, w: b.W, h: b.D, label: b.name, isNew: true }
    : { x: left, y: front, w: b.W, h: b.D, label: b.name, isNew: b.kind !== "facade_change" };
  const objects: SiteObject[] = [];
  if (small) objects.push({ x: left, y: front, w: old.w, h: old.h, label: "Befintligt bostadshus", isNew: false }, main);
  else if (b.extensionAt !== null) {
    const west = b.extensionAt < b.W / 2;
    const e = west ? b.extensionAt : b.W - b.extensionAt;
    objects.push({ x: west ? main.x + e : main.x, y: main.y, w: b.W - e, h: b.D, label: "Befintligt bostadshus", isNew: false }, { x: west ? main.x : main.x + b.extensionAt, y: main.y, w: e, h: b.D, label: "Tillbyggnad", isNew: true });
  } else objects.push(main);
  // Infarten går till garageporten, eller till entrén för övriga hus.
  const entrance = b.kind === "garage" ? main.x + b.openings.find((o) => o.kind === "gate")!.at : small ? left + 9 : main.x + b.W - 3.2;
  const half = b.kind === "rowhouse" ? 4.2 : 2.6;
  const drive: Point[] = [[entrance - half, -2.1], [entrance + half, -2.1], [entrance + half, (b.kind === "garage" ? main.y : front)], [entrance - half, (b.kind === "garage" ? main.y : front)]];
  const slope = 0.03 + (h % 3) * 0.008;
  const [cx, cy] = [main.x + main.w / 2, main.y + main.h / 2];
  // Marken stiger svagt från gatan. Vid husets mitt ligger den strax under den nya marknivån.
  const level = (x: number, y: number) => b.groundLevel - 0.1 + (y - cy) * slope + (x - cx) * 0.008 + Math.sin(x / 9) * 0.05;
  return { boundary, objects, main, drive, width, depth, level, area: polygonArea(boundary), builtArea: objects.reduce((sum, o) => sum + o.w * o.h, 0) };
}

export function polygonArea(p: readonly Point[]): number {
  return Math.abs(p.reduce((sum, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]!; return sum + x * v - u * y; }, 0)) / 2;
}
/** Kortaste avståndet från en byggnad till en tomtgräns, med ändpunkterna för måttlinjen. */
export function boundaryDistance(o: SiteObject, a: Point, b: Point): { from: Point; to: Point; distance: number } {
  const corners: Point[] = [[o.x, o.y], [o.x + o.w, o.y], [o.x + o.w, o.y + o.h], [o.x, o.y + o.h]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  return corners.map((from) => {
    const t = ((from[0] - a[0]) * dx + (from[1] - a[1]) * dy) / (dx * dx + dy * dy);
    const to: Point = [a[0] + dx * t, a[1] + dy * t];
    return { from, to, distance: Math.hypot(to[0] - from[0], to[1] - from[1]) };
  }).sort((p, q) => p.distance - q.distance)[0]!;
}
export const roomArea = (r: Room) => round(r.w * r.h);
