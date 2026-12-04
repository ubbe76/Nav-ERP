// Läs in DXF (Plåtdetalj, 2026-12-04): the area of a flat sheet part from
// the flat pattern's DXF, read in the browser. Pure — no DOM, no network —
// so the API suite tests it (web-dxf.test.ts).
//
// readDxf turns the file into pieces: every LINE, ARC, CIRCLE, ELLIPSE,
// LWPOLYLINE/POLYLINE segment and SPLINE in model space, blocks (INSERT)
// expanded, in the file's units. measureDxf then scales them to mm, joins
// the pieces end to end into a planar graph and takes each connected
// group's OUTER boundary (the face traversal below) — so bend lines that run
// from contour vertex to contour vertex, and lines that dangle, never split
// or shrink the outline. Open lines that close nothing (bend lines, marking)
// are left out and reported. Closed outlines nest: an outline inside an odd
// number of others is a hole, at an even depth it is a part of its own.
//
// Areas are exact for lines, arcs, bulges and ellipses (Green's theorem on
// the curve itself, ∫ x dy − y dx); a spline's is its polygon at 96 points
// per knot span. The drawing and the nesting test use the polygons.

import { roundToDecimals } from "./format";

export class DxfError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DxfError";
  }
}

export interface Pt {
  x: number;
  y: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

// One curve of the drawing: its polygon (first point = start, last = end)
// and twice its signed area term ∫ x dy − y dx along that direction.
interface Piece {
  layer: string;
  points: Pt[];
  area2: number;
}

export interface DxfLayer {
  name: string;
  pieces: number;
  // On by default: shown in the file and not named like bend lines,
  // marking or dimensions (DEFAULT_OFF_LAYER).
  defaultOn: boolean;
}

export interface DxfUnits {
  // $INSUNITS, null when the file has none.
  code: number | null;
  // mm per drawing unit; 1 when the file gives no unit we know.
  toMm: number;
  name: string;
  assumed: boolean;
}

export interface DxfDrawing {
  pieces: Piece[];
  layers: DxfLayer[];
  units: DxfUnits;
  // Entities read but not geometry (TEXT, DIMENSION, HATCH …) or that could
  // not be read, per type.
  skipped: { type: string; count: number }[];
}

// The unit choices on the dialog: what $INSUNITS says, or what the user
// picks when the file says nothing.
export const DXF_UNIT_CHOICES = [
  { code: 4, name: "mm", toMm: 1 },
  { code: 5, name: "cm", toMm: 10 },
  { code: 6, name: "m", toMm: 1000 },
  { code: 1, name: "tum", toMm: 25.4 },
] as const;

const INSUNITS: Record<number, { name: string; toMm: number }> = {
  1: { name: "tum", toMm: 25.4 },
  2: { name: "fot", toMm: 304.8 },
  4: { name: "mm", toMm: 1 },
  5: { name: "cm", toMm: 10 },
  6: { name: "m", toMm: 1000 },
  9: { name: "mil", toMm: 0.0254 },
  13: { name: "µm", toMm: 0.001 },
  14: { name: "dm", toMm: 100 },
};

// Layers a CAD program puts bend lines, marking and dimensions on: off
// until the user turns them on (an engraved letter is a closed outline and
// would be a hole).
export const DEFAULT_OFF_LAYER = /bend|bock|böj|etch|mark|engrav|grav|text|dim|mått/i;

// Ends closer than this (mm) are the same point.
export const JOIN_TOLERANCE_MM = 0.01;

const MAX_PIECES = 200_000;
const MAX_INSERT_DEPTH = 16;
const ARC_SEGMENTS_PER_TURN = 128;
const SPLINE_SAMPLES_PER_SPAN = 96;

// --- Reading the file -----------------------------------------------------------

// The file's text: binary DXF is refused, UTF-8 (AutoCAD 2007 and later)
// first, otherwise Windows-1252 (older files).
export function decodeDxf(bytes: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 22));
  if (head.startsWith("AutoCAD Binary DXF")) {
    throw new DxfError("Filen är en binär DXF. Spara den som DXF i textformat (ASCII) och läs in den igen.");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

interface Group {
  code: number;
  value: string;
}

interface DxfRecord {
  type: string;
  groups: Group[];
}

function readGroups(text: string): Group[] {
  const lines = text.split(/\r\n|\r|\n/);
  // A trailing empty line after EOF.
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === "") lines.pop();
  const groups: Group[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    if (!Number.isInteger(code)) throw new DxfError("Filen är inte en DXF i textformat.");
    groups.push({ code, value: lines[i + 1]!.trim() });
  }
  return groups;
}

// The records of each section (every record starts with group 0).
function sections(groups: Group[]): Map<string, DxfRecord[]> {
  const result = new Map<string, DxfRecord[]>();
  let current: DxfRecord[] | null = null;
  let record: DxfRecord | null = null;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]!;
    if (group.code === 0) {
      if (group.value === "SECTION") {
        const name = groups[i + 1]?.code === 2 ? groups[i + 1]!.value : "";
        // The groups before the section's first group 0 (the HEADER's
        // variables) are a record without a type.
        record = { type: "", groups: [] };
        current = [record];
        result.set(name, current);
        i++;
        continue;
      }
      if (group.value === "ENDSEC") {
        current = null;
        record = null;
        continue;
      }
      if (group.value === "EOF") break;
      if (current) {
        record = { type: group.value, groups: [] };
        current.push(record);
      }
      continue;
    }
    record?.groups.push(group);
  }
  if (result.size === 0) throw new DxfError("Filen är inte en DXF i textformat.");
  return result;
}

function text(record: DxfRecord, code: number): string | undefined {
  return record.groups.find((g) => g.code === code)?.value;
}

function num(record: DxfRecord, code: number, fallback: number): number {
  const value = text(record, code);
  if (value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function nums(record: DxfRecord, code: number): number[] {
  return record.groups.filter((g) => g.code === code).map((g) => Number(g.value));
}

// The HEADER's $INSUNITS.
function headerUnits(header: DxfRecord[] | undefined): number | null {
  // The header is one record of 9/value pairs (no group 0 inside).
  for (const record of header ?? []) {
    const groups = record.groups;
    for (let i = 0; i < groups.length; i++) {
      if (groups[i]!.code === 9 && groups[i]!.value === "$INSUNITS") {
        const value = Number(groups[i + 1]?.value);
        return Number.isInteger(value) ? value : null;
      }
    }
  }
  return null;
}

// The LAYER table: frozen (70 bit 1) or off (negative colour) layers.
function hiddenLayers(tables: DxfRecord[] | undefined): Set<string> {
  const hidden = new Set<string>();
  for (const record of tables ?? []) {
    if (record.type !== "LAYER") continue;
    const name = text(record, 2);
    if (name === undefined) continue;
    if ((num(record, 70, 0) & 1) === 1 || num(record, 62, 7) < 0) hidden.add(name);
  }
  return hidden;
}

// --- Geometry --------------------------------------------------------------------

// x' = a·x + c·y + e, y' = b·x + d·y + f.
interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

const IDENTITY: Affine = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

function apply(m: Affine, p: Pt): Pt {
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}

// outer ∘ inner.
function compose(outer: Affine, inner: Affine): Affine {
  return {
    a: outer.a * inner.a + outer.c * inner.b,
    b: outer.b * inner.a + outer.d * inner.b,
    c: outer.a * inner.c + outer.c * inner.d,
    d: outer.b * inner.c + outer.d * inner.d,
    e: outer.a * inner.e + outer.c * inner.f + outer.e,
    f: outer.b * inner.e + outer.d * inner.f + outer.f,
  };
}

const cross = (u: Pt, v: Pt) => u.x * v.y - u.y * v.x;

// p' = Lp + t ⇒ ∫ p' × dp' = det(L)·∫ p × dp + t × (end' − start').
function transformPiece(piece: Piece, m: Affine): Piece {
  const points = piece.points.map((p) => apply(m, p));
  const start = points[0]!;
  const end = points[points.length - 1]!;
  const det = m.a * m.d - m.b * m.c;
  const area2 = det * piece.area2 + cross({ x: m.e, y: m.f }, { x: end.x - start.x, y: end.y - start.y });
  return { layer: piece.layer, points, area2 };
}

function polygonArea2(points: Pt[]): number {
  let sum = 0;
  for (let i = 0; i + 1 < points.length; i++) sum += cross(points[i]!, points[i + 1]!);
  return sum;
}

function segmentsFor(sweep: number): number {
  return Math.max(4, Math.ceil((Math.abs(sweep) / (2 * Math.PI)) * ARC_SEGMENTS_PER_TURN));
}

// An arc around c with radius r from angle t1 sweeping by s (signed, CCW
// positive).
function arcPiece(layer: string, c: Pt, r: number, t1: number, s: number): Piece {
  const n = segmentsFor(s);
  const points: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = t1 + (s * i) / n;
    points.push({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) });
  }
  const t2 = t1 + s;
  const area2 = r * r * s + c.x * r * (Math.sin(t2) - Math.sin(t1)) - c.y * r * (Math.cos(t2) - Math.cos(t1));
  return { layer, points, area2 };
}

// A polyline segment from p1 to p2 with the start vertex's bulge (tan of a
// quarter of the included angle, positive = counter-clockwise).
function bulgePiece(layer: string, p1: Pt, p2: Pt, bulge: number): Piece | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-12) return null;
  if (Math.abs(bulge) < 1e-12) return { layer, points: [p1, p2], area2: cross(p1, p2) };
  const theta = 4 * Math.atan(bulge);
  const r = chord / (2 * Math.abs(Math.sin(theta / 2)));
  const offset = (chord / 2) / Math.tan(theta / 2);
  const c = { x: (p1.x + p2.x) / 2 - (dy / chord) * offset, y: (p1.y + p2.y) / 2 + (dx / chord) * offset };
  const t1 = Math.atan2(p1.y - c.y, p1.x - c.x);
  const piece = arcPiece(layer, c, r, t1, theta);
  piece.points[0] = p1;
  piece.points[piece.points.length - 1] = p2;
  // Chord term plus the circular segment between chord and arc.
  piece.area2 = cross(p1, p2) + r * r * (theta - Math.sin(theta));
  return piece;
}

function vertexPieces(layer: string, vertices: { p: Pt; bulge: number }[], closed: boolean): Piece[] {
  const pieces: Piece[] = [];
  const count = closed ? vertices.length : vertices.length - 1;
  for (let i = 0; i < count; i++) {
    const from = vertices[i]!;
    const to = vertices[(i + 1) % vertices.length]!;
    const piece = bulgePiece(layer, from.p, to.p, from.bulge);
    if (piece) pieces.push(piece);
  }
  return pieces;
}

// A rational B-spline evaluated by de Boor at u (homogeneous coordinates).
function deBoor(degree: number, knots: number[], control: { x: number; y: number; w: number }[], u: number): Pt {
  const n = control.length;
  let span = degree;
  while (span < n - 1 && u >= knots[span + 1]!) span++;
  const d: { x: number; y: number; w: number }[] = [];
  for (let j = 0; j <= degree; j++) {
    const c = control[span - degree + j]!;
    d.push({ x: c.x * c.w, y: c.y * c.w, w: c.w });
  }
  for (let r = 1; r <= degree; r++) {
    for (let j = degree; j >= r; j--) {
      const i = span - degree + j;
      const denom = knots[i + degree - r + 1]! - knots[i]!;
      const alpha = denom === 0 ? 0 : (u - knots[i]!) / denom;
      const a = d[j - 1]!;
      const b = d[j]!;
      d[j] = { x: (1 - alpha) * a.x + alpha * b.x, y: (1 - alpha) * a.y + alpha * b.y, w: (1 - alpha) * a.w + alpha * b.w };
    }
  }
  const p = d[degree]!;
  return { x: p.x / p.w, y: p.y / p.w };
}

function splinePoints(record: DxfRecord): Pt[] | null {
  const degree = num(record, 71, 3);
  const knots = nums(record, 40);
  const xs = nums(record, 10);
  const ys = nums(record, 20);
  const weights = nums(record, 41);
  const control = xs.map((x, i) => ({ x, y: ys[i] ?? 0, w: weights.length === xs.length ? weights[i]! : 1 }));
  const valid =
    degree >= 1 &&
    control.length > degree &&
    knots.length === control.length + degree + 1 &&
    control.every((c) => Number.isFinite(c.x) && Number.isFinite(c.y) && c.w > 0) &&
    knots.every((k, i) => Number.isFinite(k) && (i === 0 || k >= knots[i - 1]!));
  if (valid) {
    const points: Pt[] = [];
    const first = knots[degree]!;
    const last = knots[control.length]!;
    for (let span = degree; span < control.length; span++) {
      const u0 = knots[span]!;
      const u1 = knots[span + 1]!;
      if (u1 <= u0) continue;
      for (let i = 0; i < SPLINE_SAMPLES_PER_SPAN; i++) points.push(deBoor(degree, knots, control, u0 + ((u1 - u0) * i) / SPLINE_SAMPLES_PER_SPAN));
    }
    if (points.length === 0 || last <= first) return null;
    // The end exactly: u = last sits outside the half-open spans.
    points.push(deBoor(degree, knots, control, last - (last - first) * 1e-12));
    return points;
  }
  // No usable control polygon: the fit points the curve passes through.
  const fx = nums(record, 11);
  const fy = nums(record, 21);
  const fit = fx.map((x, i) => ({ x, y: fy[i] ?? 0 }));
  return fit.length >= 2 && fit.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? fit : null;
}

// The entity's object coordinate system: a 2D entity drawn with the
// extrusion (0, 0, −1) is mirrored in x (the arbitrary axis algorithm).
// null = not in the XY plane.
function ocs(record: DxfRecord): Affine | null {
  const nx = num(record, 210, 0);
  const ny = num(record, 220, 0);
  const nz = num(record, 230, 1);
  const length = Math.hypot(nx, ny, nz);
  if (length === 0) return IDENTITY;
  if (Math.abs(nx / length) >= 1 / 64 || Math.abs(ny / length) >= 1 / 64) return null;
  return nz < 0 ? { a: -1, b: 0, c: 0, d: 1, e: 0, f: 0 } : IDENTITY;
}

// --- Entities to pieces ----------------------------------------------------------

interface Block {
  base: Pt;
  records: DxfRecord[];
}

interface Reader {
  blocks: Map<string, Block>;
  pieces: Piece[];
  skipped: Map<string, number>;
}

const NOT_GEOMETRY = new Set([
  "TEXT",
  "MTEXT",
  "ATTRIB",
  "ATTDEF",
  "DIMENSION",
  "LEADER",
  "MLEADER",
  "MULTILEADER",
  "HATCH",
  "SOLID",
  "TRACE",
  "POINT",
  "VIEWPORT",
  "IMAGE",
  "WIPEOUT",
  "XLINE",
  "RAY",
  "TOLERANCE",
  "3DFACE",
]);

function skip(reader: Reader, type: string) {
  reader.skipped.set(type, (reader.skipped.get(type) ?? 0) + 1);
}

function push(reader: Reader, piece: Piece, m: Affine) {
  if (reader.pieces.length >= MAX_PIECES) throw new DxfError("Filen har för många linjer för att läsas in.");
  reader.pieces.push(transformPiece(piece, m));
}

// POLYLINE … VERTEX … SEQEND become one record with the vertices after it.
function joinPolylines(records: DxfRecord[]): (DxfRecord & { vertices?: DxfRecord[] })[] {
  const result: (DxfRecord & { vertices?: DxfRecord[] })[] = [];
  let polyline: (DxfRecord & { vertices?: DxfRecord[] }) | null = null;
  for (const record of records) {
    if (record.type === "VERTEX" && polyline) {
      polyline.vertices!.push(record);
      continue;
    }
    if (record.type === "SEQEND") {
      polyline = null;
      continue;
    }
    polyline = null;
    if (record.type === "POLYLINE") {
      polyline = { ...record, vertices: [] };
      result.push(polyline);
      continue;
    }
    result.push(record);
  }
  return result;
}

function readEntities(reader: Reader, records: DxfRecord[], m: Affine, inheritedLayer: string | null, depth: number) {
  for (const record of joinPolylines(records)) {
    if (record.type === "") continue;
    if (num(record, 67, 0) === 1 || num(record, 60, 0) === 1) continue; // paper space, invisible
    const own = text(record, 8) ?? "0";
    // An entity on layer 0 inside a block takes the INSERT's layer.
    const layer = own === "0" && inheritedLayer !== null ? inheritedLayer : own;
    readEntity(reader, record, m, layer, depth);
  }
}

function readEntity(reader: Reader, record: DxfRecord & { vertices?: DxfRecord[] }, m: Affine, layer: string, depth: number) {
  const type = record.type;
  const at = (xCode: number, yCode: number): Pt => ({ x: num(record, xCode, 0), y: num(record, yCode, 0) });
  switch (type) {
    case "LINE": {
      const p1 = at(10, 20);
      const p2 = at(11, 21);
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 0) push(reader, { layer, points: [p1, p2], area2: cross(p1, p2) }, m);
      return;
    }
    case "ARC":
    case "CIRCLE": {
      const o = ocs(record);
      const r = num(record, 40, 0);
      if (!o || !(r > 0)) return skip(reader, type);
      const c = at(10, 20);
      const toRad = Math.PI / 180;
      const t1 = type === "CIRCLE" ? 0 : num(record, 50, 0) * toRad;
      let sweep = type === "CIRCLE" ? 2 * Math.PI : num(record, 51, 360) * toRad - t1;
      if (type === "ARC") {
        sweep %= 2 * Math.PI;
        if (sweep <= 1e-12) sweep += 2 * Math.PI;
      }
      push(reader, arcPiece(layer, c, r, t1, sweep), compose(m, o));
      return;
    }
    case "ELLIPSE": {
      const c = at(10, 20);
      const major = at(11, 21);
      const ratio = num(record, 40, 1);
      const nz = num(record, 230, 1);
      if (Math.abs(num(record, 210, 0)) >= 1 / 64 || Math.abs(num(record, 220, 0)) >= 1 / 64) return skip(reader, type);
      if (!(Math.hypot(major.x, major.y) > 0) || !(ratio > 0)) return skip(reader, type);
      // The minor axis is extrusion × major × ratio.
      const minor = nz < 0 ? { x: ratio * major.y, y: -ratio * major.x } : { x: -ratio * major.y, y: ratio * major.x };
      const t1 = num(record, 41, 0);
      let sweep = (num(record, 42, 2 * Math.PI) - t1) % (2 * Math.PI);
      if (sweep <= 1e-9) sweep += 2 * Math.PI;
      const n = segmentsFor(sweep);
      const points: Pt[] = [];
      for (let i = 0; i <= n; i++) {
        const t = t1 + (sweep * i) / n;
        points.push({ x: c.x + Math.cos(t) * major.x + Math.sin(t) * minor.x, y: c.y + Math.cos(t) * major.y + Math.sin(t) * minor.y });
      }
      const t2 = t1 + sweep;
      const area2 =
        cross(major, minor) * sweep +
        cross(c, {
          x: major.x * (Math.cos(t2) - Math.cos(t1)) + minor.x * (Math.sin(t2) - Math.sin(t1)),
          y: major.y * (Math.cos(t2) - Math.cos(t1)) + minor.y * (Math.sin(t2) - Math.sin(t1)),
        });
      push(reader, { layer, points, area2 }, m);
      return;
    }
    case "LWPOLYLINE": {
      const o = ocs(record);
      if (!o) return skip(reader, type);
      const vertices: { p: Pt; bulge: number }[] = [];
      for (const g of record.groups) {
        if (g.code === 10) vertices.push({ p: { x: Number(g.value), y: 0 }, bulge: 0 });
        else if (g.code === 20 && vertices.length > 0) vertices[vertices.length - 1]!.p.y = Number(g.value);
        else if (g.code === 42 && vertices.length > 0) vertices[vertices.length - 1]!.bulge = Number(g.value);
      }
      if (vertices.length < 2 || vertices.some((v) => !Number.isFinite(v.p.x) || !Number.isFinite(v.p.y))) return skip(reader, type);
      const closed = (num(record, 70, 0) & 1) === 1;
      for (const piece of vertexPieces(layer, vertices, closed)) push(reader, piece, compose(m, o));
      return;
    }
    case "POLYLINE": {
      const flags = num(record, 70, 0);
      // Meshes and polyface meshes are surfaces, not outlines.
      if (flags & (16 | 64)) return skip(reader, type);
      const threeD = (flags & 8) === 8;
      const o = threeD ? IDENTITY : ocs(record);
      if (!o) return skip(reader, type);
      const vertices = (record.vertices ?? [])
        // Spline frame control points are not on the curve.
        .filter((v) => (num(v, 70, 0) & 16) === 0)
        .map((v) => ({ p: { x: num(v, 10, 0), y: num(v, 20, 0) }, bulge: threeD ? 0 : num(v, 42, 0) }));
      if (vertices.length < 2) return skip(reader, type);
      for (const piece of vertexPieces(layer, vertices, (flags & 1) === 1)) push(reader, piece, compose(m, o));
      return;
    }
    case "SPLINE": {
      const points = splinePoints(record);
      if (!points) return skip(reader, type);
      const closed = (num(record, 70, 0) & 1) === 1;
      if (closed && Math.hypot(points[0]!.x - points[points.length - 1]!.x, points[0]!.y - points[points.length - 1]!.y) > 0) {
        points.push(points[0]!);
      }
      push(reader, { layer, points, area2: polygonArea2(points) }, m);
      return;
    }
    case "INSERT": {
      const block = reader.blocks.get(text(record, 2) ?? "");
      const o = ocs(record);
      if (!block || !o || depth >= MAX_INSERT_DEPTH) return skip(reader, type);
      const sx = num(record, 41, 1);
      const sy = num(record, 42, 1);
      const rot = (num(record, 50, 0) * Math.PI) / 180;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const columns = Math.max(1, Math.min(100, Math.trunc(num(record, 70, 1))));
      const rows = Math.max(1, Math.min(100, Math.trunc(num(record, 71, 1))));
      const columnSpacing = num(record, 44, 0);
      const rowSpacing = num(record, 45, 0);
      const ins = at(10, 20);
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          // An array's copies step along the rotated axes.
          const ox = ins.x + cos * column * columnSpacing - sin * row * rowSpacing;
          const oy = ins.y + sin * column * columnSpacing + cos * row * rowSpacing;
          // ins + R·S·(p − base)
          const local: Affine = {
            a: cos * sx,
            b: sin * sx,
            c: -sin * sy,
            d: cos * sy,
            e: ox - (cos * sx * block.base.x - sin * sy * block.base.y),
            f: oy - (sin * sx * block.base.x + cos * sy * block.base.y),
          };
          readEntities(reader, block.records, compose(m, compose(o, local)), layer, depth + 1);
        }
      }
      return;
    }
    default:
      skip(reader, NOT_GEOMETRY.has(type) ? type : type || "okänt");
  }
}

export function readDxf(source: string | Uint8Array): DxfDrawing {
  const content = typeof source === "string" ? source : decodeDxf(source);
  if (content.startsWith("AutoCAD Binary DXF")) {
    throw new DxfError("Filen är en binär DXF. Spara den som DXF i textformat (ASCII) och läs in den igen.");
  }
  const all = sections(readGroups(content));
  const blocks = new Map<string, Block>();
  let current: Block | null = null;
  for (const record of all.get("BLOCKS") ?? []) {
    if (record.type === "BLOCK") {
      current = { base: { x: num(record, 10, 0), y: num(record, 20, 0) }, records: [] };
      blocks.set(text(record, 2) ?? "", current);
    } else if (record.type === "ENDBLK") current = null;
    else current?.records.push(record);
  }
  const reader: Reader = { blocks, pieces: [], skipped: new Map() };
  readEntities(reader, all.get("ENTITIES") ?? [], IDENTITY, null, 0);

  const code = headerUnits(all.get("HEADER"));
  const known = code === null ? undefined : INSUNITS[code];
  const units: DxfUnits = known
    ? { code, toMm: known.toMm, name: known.name, assumed: false }
    : { code, toMm: 1, name: "mm", assumed: true };

  const hidden = hiddenLayers(all.get("TABLES"));
  const counts = new Map<string, number>();
  for (const piece of reader.pieces) counts.set(piece.layer, (counts.get(piece.layer) ?? 0) + 1);
  const layers = [...counts]
    .map(([name, pieces]) => ({ name, pieces, defaultOn: !hidden.has(name) && !DEFAULT_OFF_LAYER.test(name) }))
    .sort((a, b) => a.name.localeCompare(b.name, "sv"));
  // Everything on a hidden-by-name layer: show it rather than nothing.
  if (layers.length > 0 && layers.every((l) => !l.defaultOn)) for (const l of layers) l.defaultOn = true;

  const skipped = [...reader.skipped].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count);
  return { pieces: reader.pieces, layers, units, skipped };
}

// --- Outlines --------------------------------------------------------------------

export interface DxfPart {
  // The outline and its holes as polygons (mm), for the drawing.
  outline: Pt[];
  holes: Pt[][];
  // mm²: the outline's area, and with the holes taken away.
  grossArea: number;
  area: number;
  bounds: Bounds;
}

export interface DxfMeasurement {
  // Largest area first.
  parts: DxfPart[];
  // Every piece that was measured (mm), for the drawing.
  lines: Pt[][];
  // Pieces that close nothing (bend lines, marking, an outline with a gap).
  openLines: Pt[][];
  bounds: Bounds | null;
}

interface Loop {
  points: Pt[];
  area: number;
  bounds: Bounds;
}

function boundsOf(points: Pt[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function unionBounds(list: Bounds[]): Bounds | null {
  if (list.length === 0) return null;
  return {
    minX: Math.min(...list.map((b) => b.minX)),
    minY: Math.min(...list.map((b) => b.minY)),
    maxX: Math.max(...list.map((b) => b.maxX)),
    maxY: Math.max(...list.map((b) => b.maxY)),
  };
}

function insideBounds(inner: Bounds, outer: Bounds, tol: number): boolean {
  return inner.minX >= outer.minX - tol && inner.minY >= outer.minY - tol && inner.maxX <= outer.maxX + tol && inner.maxY <= outer.maxY + tol;
}

function pointInPolygon(p: Pt, polygon: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// Whether loop `inner` lies inside `outer`: two of three points along it.
function contains(outer: Loop, inner: Loop, tol: number): boolean {
  if (!insideBounds(inner.bounds, outer.bounds, tol)) return false;
  const n = inner.points.length;
  const samples = [0, Math.floor(n / 3), Math.floor((2 * n) / 3)].map((i) => inner.points[i]!);
  return samples.filter((p) => pointInPolygon(p, outer.points)).length >= 2;
}

class Vertices {
  private readonly cells = new Map<string, number[]>();
  readonly points: Pt[] = [];
  constructor(private readonly tol: number) {}

  id(p: Pt): number {
    const cx = Math.floor(p.x / this.tol);
    const cy = Math.floor(p.y / this.tol);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const id of this.cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          const q = this.points[id]!;
          if (Math.hypot(q.x - p.x, q.y - p.y) <= this.tol) return id;
        }
      }
    }
    const id = this.points.length;
    this.points.push(p);
    const key = `${cx},${cy}`;
    const cell = this.cells.get(key);
    if (cell) cell.push(id);
    else this.cells.set(key, [id]);
    return id;
  }
}

function find(parent: number[], i: number): number {
  while (parent[i] !== i) {
    parent[i] = parent[parent[i]!]!;
    i = parent[i]!;
  }
  return i;
}

export interface MeasureOptions {
  // mm per drawing unit (the file's, or the user's choice).
  toMm: number;
  // The layers to measure; null = the layers that are on by default.
  layers?: ReadonlySet<string> | null;
}

export function measureDxf(drawing: DxfDrawing, options: MeasureOptions): DxfMeasurement {
  const tol = JOIN_TOLERANCE_MM;
  const s = options.toMm;
  const on = options.layers ?? new Set(drawing.layers.filter((l) => l.defaultOn).map((l) => l.name));
  const pieces = drawing.pieces
    .filter((piece) => on.has(piece.layer))
    .map((piece) => ({ points: piece.points.map((p) => ({ x: p.x * s, y: p.y * s })), area2: piece.area2 * s * s }));

  const loops: Loop[] = [];
  const addLoop = (points: Pt[], area2: number) => {
    const area = Math.abs(area2) / 2;
    if (area > 1e-6) loops.push({ points, area, bounds: boundsOf(points) });
  };

  // Closed pieces (a circle, a closed spline) are outlines of their own; the
  // others are edges between snapped end points.
  const vertices = new Vertices(tol);
  const edges: { u: number; v: number; points: Pt[]; area2: number }[] = [];
  const seen = new Set<string>();
  for (const piece of pieces) {
    const start = piece.points[0]!;
    const end = piece.points[piece.points.length - 1]!;
    if (Math.hypot(end.x - start.x, end.y - start.y) <= tol) {
      if (piece.points.length > 2) addLoop(piece.points, piece.area2);
      continue;
    }
    const u = vertices.id(start);
    const v = vertices.id(end);
    if (u === v) continue;
    // The same curve twice (a CAD export's duplicate) is one edge.
    let mx = 0;
    let my = 0;
    for (const p of piece.points) {
      mx += p.x;
      my += p.y;
    }
    const grid = tol * 10;
    const key = `${Math.min(u, v)},${Math.max(u, v)},${Math.round(mx / piece.points.length / grid)},${Math.round(my / piece.points.length / grid)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push({ u, v, points: piece.points, area2: piece.area2 });
  }

  // Half-edges 2k (u → v) and 2k + 1 (v → u); at each vertex the outgoing
  // ones sorted counter-clockwise by the direction they leave in.
  const outgoing: number[][] = vertices.points.map(() => []);
  const angle: number[] = [];
  for (let k = 0; k < edges.length; k++) {
    const { u, v, points } = edges[k]!;
    const n = points.length;
    angle[2 * k] = Math.atan2(points[1]!.y - points[0]!.y, points[1]!.x - points[0]!.x);
    angle[2 * k + 1] = Math.atan2(points[n - 2]!.y - points[n - 1]!.y, points[n - 2]!.x - points[n - 1]!.x);
    outgoing[u]!.push(2 * k);
    outgoing[v]!.push(2 * k + 1);
  }
  const position: number[] = [];
  for (const list of outgoing) {
    list.sort((a, b) => angle[a]! - angle[b]!);
    list.forEach((h, i) => (position[h] = i));
  }
  const origin = (h: number) => (h % 2 === 0 ? edges[h >> 1]!.u : edges[h >> 1]!.v);
  // Face on the left: from the twin, the next half-edge clockwise. Bounded
  // faces come out counter-clockwise (positive area), the outer one
  // clockwise (negative). A dead end turns back along itself.
  const next = (h: number) => {
    const twin = h ^ 1;
    const list = outgoing[origin(twin)]!;
    return list[(position[twin]! - 1 + list.length) % list.length]!;
  };

  const parent = vertices.points.map((_, i) => i);
  for (const { u, v } of edges) parent[find(parent, u)] = find(parent, v);

  // Per connected group: the face with the most negative area is its outer
  // boundary.
  const outer = new Map<number, { area2: number; halfEdges: number[] }>();
  const visited = new Uint8Array(edges.length * 2);
  for (let h0 = 0; h0 < edges.length * 2; h0++) {
    if (visited[h0]) continue;
    const halfEdges: number[] = [];
    let area2 = 0;
    let h = h0;
    while (!visited[h]) {
      visited[h] = 1;
      halfEdges.push(h);
      const edge = edges[h >> 1]!;
      area2 += h % 2 === 0 ? edge.area2 : -edge.area2;
      h = next(h);
    }
    const group = find(parent, origin(h0));
    const best = outer.get(group);
    if (!best || area2 < best.area2) outer.set(group, { area2, halfEdges });
  }
  const closedGroups = new Set<number>();
  for (const [group, face] of outer) {
    if (face.area2 >= -2e-6) continue;
    closedGroups.add(group);
    const points: Pt[] = [];
    for (const h of face.halfEdges) {
      const edgePoints = edges[h >> 1]!.points;
      const ordered = h % 2 === 0 ? edgePoints : [...edgePoints].reverse();
      points.push(...(points.length === 0 ? ordered : ordered.slice(1)));
    }
    addLoop(points, face.area2);
  }
  const openLines = edges.filter((edge) => !closedGroups.has(find(parent, edge.u))).map((edge) => edge.points);

  // The same outline twice (a circle and two arcs on top of it) counts once.
  loops.sort((a, b) => b.area - a.area);
  const unique: Loop[] = [];
  for (const loop of loops) {
    const twin = unique.find(
      (other) =>
        Math.abs(other.area - loop.area) <= Math.max(1e-6, other.area * 1e-6) &&
        Math.abs(other.bounds.minX - loop.bounds.minX) <= tol &&
        Math.abs(other.bounds.minY - loop.bounds.minY) <= tol &&
        Math.abs(other.bounds.maxX - loop.bounds.maxX) <= tol &&
        Math.abs(other.bounds.maxY - loop.bounds.maxY) <= tol
    );
    if (!twin) unique.push(loop);
  }

  // Nesting: each outline's parent is the smallest larger one around it.
  // Even depth = material (a part), odd = a hole in its parent.
  const depth: number[] = [];
  const parentOf: (number | null)[] = [];
  for (let i = 0; i < unique.length; i++) {
    let found: number | null = null;
    for (let j = i - 1; j >= 0; j--) {
      if (unique[j]!.area > unique[i]!.area && contains(unique[j]!, unique[i]!, tol)) {
        found = j;
        break;
      }
    }
    parentOf.push(found);
    depth.push(found === null ? 0 : depth[found]! + 1);
  }
  const parts: DxfPart[] = [];
  for (let i = 0; i < unique.length; i++) {
    if (depth[i]! % 2 !== 0) continue;
    const holes = unique.filter((_, j) => parentOf[j] === i);
    const loop = unique[i]!;
    parts.push({
      outline: loop.points,
      holes: holes.map((h) => h.points),
      grossArea: loop.area,
      area: loop.area - holes.reduce((sum, h) => sum + h.area, 0),
      bounds: loop.bounds,
    });
  }
  parts.sort((a, b) => b.area - a.area);

  const lines = pieces.map((p) => p.points);
  return { parts, lines, openLines, bounds: unionBounds(lines.map(boundsOf)) };
}

// Open lines that reach outside the part: the outline probably has a gap
// (it was not closed, so it is not the outline that was measured).
export function openLinesOutside(measurement: DxfMeasurement, part: DxfPart): boolean {
  const tol = JOIN_TOLERANCE_MM;
  return measurement.openLines.some((line) => line.some((p) => p.x < part.bounds.minX - tol || p.x > part.bounds.maxX + tol || p.y < part.bounds.minY - tol || p.y > part.bounds.maxY + tol));
}

// An SVG path (y up in the drawing, down on screen: y is negated).
export function svgPath(points: Pt[], close: boolean): string {
  if (points.length === 0) return "";
  const f = (n: number) => roundToDecimals(n, 3).toString();
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${f(p.x)} ${f(-p.y)}`).join("");
  return close ? `${d}Z` : d;
}
