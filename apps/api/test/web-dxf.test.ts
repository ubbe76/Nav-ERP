import { describe, expect, it } from "vitest";
import {
  DxfError,
  measureDxf,
  openLinesOutside,
  readDxf,
  svgPath,
  decodeDxf,
  type DxfDrawing,
} from "../../web/lib/dxf.js";

// Läs in DXF (Plåtdetalj, 2026-12-04): apps/web/lib/dxf.ts reads the flat
// pattern's outline in the browser. The files here are built group by group
// the way CAD programs write them — lines, arcs, bulged polylines, R12
// polylines, ellipses, splines and blocks — and every area is checked
// against the figure worked out by hand.

type G = [number, string | number];

const entity = (type: string, groups: G[], layer = "0"): G[] => [[0, type], [8, layer], ...groups];
const line = (x1: number, y1: number, x2: number, y2: number, layer = "0") =>
  entity("LINE", [[10, x1], [20, y1], [11, x2], [21, y2]], layer);
const circle = (cx: number, cy: number, r: number, layer = "0", extra: G[] = []) =>
  entity("CIRCLE", [[10, cx], [20, cy], [40, r], ...extra], layer);
const arc = (cx: number, cy: number, r: number, from: number, to: number, layer = "0") =>
  entity("ARC", [[10, cx], [20, cy], [40, r], [50, from], [51, to]], layer);
const lwpolyline = (vertices: [number, number, number?][], closed: boolean, layer = "0") =>
  entity(
    "LWPOLYLINE",
    [[90, vertices.length], [70, closed ? 1 : 0], ...vertices.flatMap(([x, y, bulge]): G[] => (bulge ? [[10, x], [20, y], [42, bulge]] : [[10, x], [20, y]]))],
    layer
  );
const rectangle = (x: number, y: number, w: number, h: number, layer = "0") => [
  line(x, y, x + w, y, layer),
  line(x + w, y, x + w, y + h, layer),
  line(x + w, y + h, x, y + h, layer),
  line(x, y + h, x, y, layer),
];

interface FileOptions {
  insunits?: number;
  layers?: { name: string; flags?: number; color?: number }[];
  blocks?: { name: string; base?: [number, number]; entities: G[][] }[];
  newline?: string;
}

function file(entities: G[][], options: FileOptions = {}): string {
  const all: G[] = [];
  if (options.insunits !== undefined) all.push([0, "SECTION"], [2, "HEADER"], [9, "$ACADVER"], [1, "AC1015"], [9, "$INSUNITS"], [70, options.insunits], [0, "ENDSEC"]);
  if (options.layers) {
    all.push([0, "SECTION"], [2, "TABLES"], [0, "TABLE"], [2, "LAYER"]);
    for (const layer of options.layers) all.push([0, "LAYER"], [2, layer.name], [70, layer.flags ?? 0], [62, layer.color ?? 7]);
    all.push([0, "ENDTAB"], [0, "ENDSEC"]);
  }
  if (options.blocks) {
    all.push([0, "SECTION"], [2, "BLOCKS"]);
    for (const block of options.blocks) {
      all.push([0, "BLOCK"], [8, "0"], [2, block.name], [70, 0], [10, block.base?.[0] ?? 0], [20, block.base?.[1] ?? 0], ...block.entities.flat(), [0, "ENDBLK"]);
    }
    all.push([0, "ENDSEC"]);
  }
  all.push([0, "SECTION"], [2, "ENTITIES"], ...entities.flat(), [0, "ENDSEC"], [0, "EOF"]);
  const nl = options.newline ?? "\n";
  return all.map(([code, value]) => `${String(code).padStart(3)}${nl}${value}`).join(nl) + nl;
}

function measure(source: string, layers?: string[]) {
  const drawing = readDxf(source);
  return { drawing, ...measureDxf(drawing, { toMm: drawing.units.toMm, layers: layers ? new Set(layers) : null }) };
}

describe("readDxf and measureDxf — the outline and its holes", () => {
  it("a rectangle of lines with a round hole", () => {
    const m = measure(file([...rectangle(0, 0, 100, 50), circle(30, 25, 10)], { insunits: 4 }));
    expect(m.parts).toHaveLength(1);
    const part = m.parts[0]!;
    expect(part.grossArea).toBeCloseTo(5000, 9);
    expect(part.area).toBeCloseTo(5000 - Math.PI * 100, 9);
    expect(part.holes).toHaveLength(1);
    expect(part.bounds).toEqual({ minX: 0, minY: 0, maxX: 100, maxY: 50 });
    expect(m.openLines).toHaveLength(0);
    expect(m.drawing.units).toMatchObject({ code: 4, name: "mm", assumed: false });
  });

  it("a slot as a closed LWPOLYLINE with bulges is exact", () => {
    // 100 × 20 with half circles at both ends: 2 000 + π·10².
    const m = measure(file([lwpolyline([[0, 0, 0], [100, 0, 1], [100, 20, 0], [0, 20, 1]], true)]));
    expect(m.parts[0]!.area).toBeCloseTo(2000 + Math.PI * 100, 9);
  });

  it("a negative bulge cuts in: a rectangle with a half-round notch", () => {
    // Bottom edge 0 → 40, a clockwise half circle of radius 10 up into the
    // part to 60, on to 100; the notch takes π·10²/2.
    const m = measure(file([lwpolyline([[0, 0], [40, 0, -1], [60, 0], [100, 0], [100, 50], [0, 50]], true)]));
    expect(m.parts[0]!.area).toBeCloseTo(5000 - (Math.PI * 100) / 2, 9);
  });

  it("a rounded rectangle of lines and arcs", () => {
    const r = 5;
    const m = measure(
      file([
        line(r, 0, 100 - r, 0),
        arc(100 - r, r, r, 270, 360),
        line(100, r, 100, 50 - r),
        arc(100 - r, 50 - r, r, 0, 90),
        line(100 - r, 50, r, 50),
        arc(r, 50 - r, r, 90, 180),
        line(0, 50 - r, 0, r),
        arc(r, r, r, 180, 270),
      ])
    );
    expect(m.parts[0]!.area).toBeCloseTo(5000 - (4 - Math.PI) * r * r, 9);
  });

  it("bend lines from vertex to vertex never split the outline; a line ending mid-edge is an open line", () => {
    const m = measure(
      file([
        line(0, 0, 40, 0),
        line(40, 0, 100, 0),
        line(100, 0, 100, 50),
        line(100, 50, 40, 50),
        line(40, 50, 0, 50),
        line(0, 50, 0, 0),
        // The bend line ends on the outline's vertices.
        line(40, 0, 40, 50),
        // This one ends on the edges, not on a vertex.
        line(70, 0, 70, 50),
      ])
    );
    expect(m.parts).toHaveLength(1);
    expect(m.parts[0]!.area).toBeCloseTo(5000, 9);
    expect(m.openLines).toHaveLength(1);
    expect(openLinesOutside(m, m.parts[0]!)).toBe(false);
  });

  it("a line dangling from the outline adds nothing", () => {
    const m = measure(file([...rectangle(0, 0, 100, 50), line(100, 50, 120, 70)]));
    expect(m.parts[0]!.area).toBeCloseTo(5000, 9);
  });

  it("a gap within the tolerance closes; a wider one leaves no outline", () => {
    const tight = measure(file([line(0, 0, 100, 0), line(100, 0, 100, 50), line(100, 50, 0, 50), line(0, 50, 0, 0.005)]));
    expect(tight.parts[0]!.area).toBeCloseTo(5000, 1);
    const gap = measure(file([line(0, 0, 100, 0), line(100, 0, 100, 50), line(100, 50, 0, 50), line(0, 50, 0, 1)]));
    expect(gap.parts).toHaveLength(0);
    expect(gap.openLines).toHaveLength(4);
  });

  it("an outline with a gap around a closed hole: the hole is not the part — the open lines say so", () => {
    const m = measure(file([line(0, 0, 100, 0), line(100, 0, 100, 50), line(100, 50, 0, 50), line(0, 50, 0, 1), circle(30, 25, 10)]));
    expect(m.parts).toHaveLength(1);
    expect(m.parts[0]!.area).toBeCloseTo(Math.PI * 100, 6);
    expect(openLinesOutside(m, m.parts[0]!)).toBe(true);
  });

  it("the same lines and circles twice count once", () => {
    const m = measure(file([...rectangle(0, 0, 100, 50), ...rectangle(0, 0, 100, 50), circle(30, 25, 10), circle(30, 25, 10), line(0, 0, 100, 0)]));
    expect(m.parts).toHaveLength(1);
    expect(m.parts[0]!.holes).toHaveLength(1);
    expect(m.parts[0]!.area).toBeCloseTo(5000 - Math.PI * 100, 9);
  });

  it("separate parts and a part inside another's hole are parts of their own, largest first", () => {
    const m = measure(
      file([
        ...rectangle(0, 0, 100, 100),
        ...rectangle(20, 20, 60, 60),
        // An island in the hole: a part of its own.
        ...rectangle(40, 40, 20, 20),
        ...rectangle(200, 0, 10, 10),
      ])
    );
    expect(m.parts.map((p) => Math.round(p.area))).toEqual([10000 - 3600, 400, 100]);
  });
});

describe("readDxf — entities, blocks and units", () => {
  it("an inch drawing is read in mm; a file without $INSUNITS is assumed mm", () => {
    const inch = measure(file(rectangle(0, 0, 1, 1), { insunits: 1 }));
    expect(inch.drawing.units).toMatchObject({ code: 1, name: "tum", toMm: 25.4, assumed: false });
    expect(inch.parts[0]!.area).toBeCloseTo(645.16, 9);
    const bare = measure(file(rectangle(0, 0, 10, 10)));
    expect(bare.drawing.units).toMatchObject({ code: null, name: "mm", assumed: true });
    // The user's choice of unit.
    expect(measureDxf(bare.drawing, { toMm: 10 }).parts[0]!.area).toBeCloseTo(10000, 9);
  });

  it("a block inserted rotated, scaled, mirrored and as an array", () => {
    const blocks = [{ name: "PART", base: [5, 5] as [number, number], entities: [...rectangle(0, 0, 10, 10), circle(5, 5, 2)] }];
    // 90°, × 2 about the base point (5, 5), placed at (100, 100).
    const rotated = measure(
      file([entity("INSERT", [[2, "PART"], [10, 100], [20, 100], [41, 2], [42, 2], [50, 90]], "LASER")], { blocks })
    );
    expect(rotated.parts[0]!.area).toBeCloseTo(4 * (100 - Math.PI * 4), 9);
    expect(rotated.parts[0]!.bounds.minX).toBeCloseTo(90, 9);
    expect(rotated.parts[0]!.bounds.maxY).toBeCloseTo(110, 9);
    // The block's layer-0 lines take the INSERT's layer.
    expect(rotated.drawing.layers.map((l) => l.name)).toEqual(["LASER"]);
    const mirrored = measure(file([entity("INSERT", [[2, "PART"], [10, 0], [20, 0], [41, -1]])], { blocks }));
    expect(mirrored.parts[0]!.area).toBeCloseTo(100 - Math.PI * 4, 9);
    const array = measure(file([entity("INSERT", [[2, "PART"], [70, 3], [71, 2], [44, 20], [45, 20]])], { blocks }));
    expect(array.parts).toHaveLength(6);
  });

  it("a circle drawn with the extrusion (0, 0, −1) is mirrored in x", () => {
    const m = measure(file([circle(10, 0, 5, "0", [[210, 0], [220, 0], [230, -1]])]));
    expect(m.parts[0]!.area).toBeCloseTo(Math.PI * 25, 9);
    expect((m.parts[0]!.bounds.minX + m.parts[0]!.bounds.maxX) / 2).toBeCloseTo(-10, 6);
  });

  it("an ellipse, whole and halved by a line", () => {
    const whole = measure(file([entity("ELLIPSE", [[10, 0], [20, 0], [11, 20], [21, 0], [40, 0.5], [41, 0], [42, 2 * Math.PI]])]));
    expect(whole.parts[0]!.area).toBeCloseTo(Math.PI * 200, 9);
    const half = measure(file([entity("ELLIPSE", [[10, 0], [20, 0], [11, 20], [21, 0], [40, 0.5], [41, 0], [42, Math.PI]]), line(-20, 0, 20, 0)]));
    expect(half.parts[0]!.area).toBeCloseTo(Math.PI * 100, 9);
  });

  it("a rational spline (a NURBS circle) is close to πr²", () => {
    const w = Math.SQRT1_2;
    const control: [number, number, number][] = [
      [10, 0, 1], [10, 10, w], [0, 10, 1], [-10, 10, w], [-10, 0, 1], [-10, -10, w], [0, -10, 1], [10, -10, w], [10, 0, 1],
    ];
    const knots = [0, 0, 0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 1, 1, 1];
    const spline = entity("SPLINE", [
      [70, 1 | 4],
      [71, 2],
      [72, knots.length],
      [73, control.length],
      ...knots.map((k): G => [40, k]),
      ...control.flatMap(([x, y, weight]): G[] => [[10, x], [20, y], [30, 0], [41, weight]]),
    ]);
    const m = measure(file([spline]));
    expect(Math.abs(m.parts[0]!.area - Math.PI * 100)).toBeLessThan(0.05);
  });

  it("an R12 POLYLINE with VERTEX and SEQEND, with a bulge", () => {
    const vertex = (x: number, y: number, bulge = 0) => entity("VERTEX", bulge ? [[10, x], [20, y], [42, bulge]] : [[10, x], [20, y]]);
    const m = measure(
      file([entity("POLYLINE", [[66, 1], [70, 1]]), vertex(0, 0), vertex(100, 0, 1), vertex(100, 20), vertex(0, 20), entity("SEQEND", [])], { newline: "\r\n" })
    );
    expect(m.parts[0]!.area).toBeCloseTo(2000 + (Math.PI * 100) / 2, 9);
  });

  it("layers named like marking are off by default; text, paper space and invisible entities are not geometry", () => {
    const source = file([
      ...rectangle(0, 0, 100, 50, "KONTUR"),
      // An engraved letter: closed, so it would be a hole.
      ...rectangle(10, 10, 5, 5, "MARKERING"),
      entity("TEXT", [[10, 0], [20, 0], [40, 5], [1, "A1"]]),
      [...rectangle(0, 0, 400, 400)[0]!, [67, 1]],
      [...line(0, 0, 400, 0), [60, 1]],
    ]);
    const m = measure(source);
    expect(m.drawing.layers).toEqual([
      { name: "KONTUR", pieces: 4, defaultOn: true },
      { name: "MARKERING", pieces: 4, defaultOn: false },
    ]);
    expect(m.parts[0]!.area).toBeCloseTo(5000, 9);
    expect(m.drawing.skipped).toEqual([{ type: "TEXT", count: 1 }]);
    const withMarking = measure(source, ["KONTUR", "MARKERING"]);
    expect(withMarking.parts[0]!.area).toBeCloseTo(4975, 9);
  });

  it("a frozen or switched-off layer is off by default", () => {
    const m = measure(file([...rectangle(0, 0, 100, 50, "A"), ...rectangle(200, 0, 10, 10, "B")], { layers: [{ name: "A" }, { name: "B", color: -7 }] }));
    expect(m.drawing.layers.find((l) => l.name === "B")!.defaultOn).toBe(false);
    expect(m.parts).toHaveLength(1);
  });

  it("refuses a binary DXF and a file that is not a DXF", () => {
    const binary = new TextEncoder().encode("AutoCAD Binary DXF\r\n\u001a\u0000rest");
    expect(() => decodeDxf(binary)).toThrow(DxfError);
    expect(() => readDxf("%PDF-1.7\nhello")).toThrow(DxfError);
  });

  it("reads a Windows-1252 file", () => {
    const source = file(rectangle(0, 0, 10, 10, "Böjlinjer").concat(rectangle(20, 0, 10, 10, "Kontur")));
    const bytes = Uint8Array.from(source, (c) => c.charCodeAt(0));
    const drawing: DxfDrawing = readDxf(bytes);
    expect(drawing.layers.map((l) => [l.name, l.defaultOn])).toEqual([
      ["Böjlinjer", false],
      ["Kontur", true],
    ]);
  });

  it("svgPath turns y down for the screen", () => {
    expect(svgPath([{ x: 0, y: 0 }, { x: 10, y: 5 }], true)).toBe("M0 0L10 -5Z");
  });
});
