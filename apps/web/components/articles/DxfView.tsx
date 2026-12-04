"use client";

import { useMemo, useState } from "react";
import { Select } from "../ui/Field";
import { FormHint } from "../ui/Form";
import { DXF_UNIT_CHOICES, measureDxf, openLinesOutside, svgPath, type DxfDrawing, type DxfMeasurement, type DxfPart } from "../../lib/dxf";
import styles from "./DxfView.module.css";

// A read DXF drawn with its figures — shared by Läs in DXF (the Material
// form's area) and the viewer that opens a DXF under Filer, so both show the
// same outline, the same area and the same notes.

// The choices on a drawing: unit (when the file names none), layers and
// which part. They start over for every new drawing.
interface ViewSettings {
  drawing: DxfDrawing | null;
  toMm: number;
  layersOn: Set<string>;
  partIndex: number;
}

const initialSettings = (drawing: DxfDrawing | null): ViewSettings => ({
  drawing,
  toMm: drawing?.units.toMm ?? 1,
  layersOn: new Set(drawing?.layers.filter((l) => l.defaultOn).map((l) => l.name) ?? []),
  partIndex: 0,
});

export interface DxfViewState {
  drawing: DxfDrawing;
  measurement: DxfMeasurement;
  part: DxfPart | null;
  toMm: number;
  layersOn: Set<string>;
  partIndex: number;
  update: (patch: Partial<Omit<ViewSettings, "drawing">>) => void;
}

// null until a drawing is read.
export function useDxfView(drawing: DxfDrawing | null): DxfViewState | null {
  const fresh = useMemo(() => initialSettings(drawing), [drawing]);
  const [stored, setStored] = useState<ViewSettings>(fresh);
  // Settings made on an earlier drawing never carry over.
  const settings = stored.drawing === drawing ? stored : fresh;
  const measurement = useMemo(
    () => (settings.drawing ? measureDxf(settings.drawing, { toMm: settings.toMm, layers: settings.layersOn }) : null),
    [settings.drawing, settings.toMm, settings.layersOn]
  );
  if (!drawing || !measurement) return null;
  const parts = measurement.parts;
  return {
    drawing,
    measurement,
    part: parts[settings.partIndex] ?? parts[0] ?? null,
    toMm: settings.toMm,
    layersOn: settings.layersOn,
    partIndex: settings.partIndex,
    update: (patch) => setStored({ ...settings, ...patch }),
  };
}

export const formatDxfNumber = (value: number, decimals = 2) => value.toLocaleString("sv-SE", { maximumFractionDigits: decimals });
const size = (part: DxfPart) =>
  `${formatDxfNumber(part.bounds.maxX - part.bounds.minX, 1)} × ${formatDxfNumber(part.bounds.maxY - part.bounds.minY, 1)} mm`;

export function DxfView({ view }: { view: DxfViewState }) {
  const { drawing, measurement, part, toMm, layersOn, partIndex, update } = view;
  const parts = measurement.parts;

  const notes: string[] = [];
  if (parts.length === 0) {
    notes.push(
      measurement.openLines.length > 0
        ? "Ingen sluten kontur hittades — konturen har en öppning. Kontrollera ritningen i CAD-programmet."
        : "Ingen kontur hittades i de valda skikten."
    );
    if (drawing.skipped.length > 0) notes.push(`Lästes inte: ${drawing.skipped.map((s) => `${s.type} (${s.count})`).join(", ")}.`);
  }
  if (part && openLinesOutside(measurement, part)) {
    notes.push("Öppna linjer går utanför detaljen — är ytterkonturen sluten? Det som räknas är det markerade.");
  } else if (measurement.openLines.length > 0) {
    const n = measurement.openLines.length;
    notes.push(`${n} ${n === 1 ? "öppen linje räknas" : "öppna linjer räknas"} inte (bockningslinjer, märkning).`);
  }
  if (parts.length > 1) notes.push(`Filen har ${parts.length} detaljer. Den största är vald — välj en annan i listan eller i bilden.`);

  return (
    <>
      <DxfPreview measurement={measurement} part={part} onPick={(i) => update({ partIndex: i })} />
      <dl className={styles.facts}>
        {part && (
          <>
            <dt>Area utan hål</dt>
            <dd>
              <strong>{formatDxfNumber(part.area)} mm²</strong>{" "}
              <span className={styles.muted}>({formatDxfNumber(part.area / 1e6, 4)} m²)</span>
            </dd>
            <dt>Yttermått</dt>
            <dd>{size(part)}</dd>
            <dt>Hål</dt>
            <dd>{part.holes.length}</dd>
          </>
        )}
        <dt>Enhet</dt>
        <dd>
          {drawing.units.assumed ? (
            <span className={styles.inline}>
              <Select size="xs" aria-label="Ritningens enhet" value={String(toMm)} onChange={(e) => update({ toMm: Number(e.target.value) })}>
                {DXF_UNIT_CHOICES.map((u) => (
                  <option key={u.code} value={String(u.toMm)}>
                    {u.name}
                  </option>
                ))}
              </Select>
              <span className={styles.muted}>Filen anger ingen enhet — kontrollera yttermåtten.</span>
            </span>
          ) : (
            `${drawing.units.name} (enligt filen)`
          )}
        </dd>
        {parts.length > 1 && (
          <>
            <dt>Detalj</dt>
            <dd>
              <Select aria-label="Detalj" value={String(partIndex)} onChange={(e) => update({ partIndex: Number(e.target.value) })}>
                {parts.map((p, i) => (
                  <option key={i} value={String(i)}>
                    {`${i + 1}: ${formatDxfNumber(p.area, 0)} mm², ${size(p)}`}
                  </option>
                ))}
              </Select>
            </dd>
          </>
        )}
        {drawing.layers.length > 1 && (
          <>
            <dt>Skikt</dt>
            <dd className={styles.layers}>
              {drawing.layers.map((layer) => (
                <label key={layer.name} className={styles.layer}>
                  <input
                    type="checkbox"
                    checked={layersOn.has(layer.name)}
                    onChange={(e) => {
                      const next = new Set(layersOn);
                      if (e.target.checked) next.add(layer.name);
                      else next.delete(layer.name);
                      update({ layersOn: next, partIndex: 0 });
                    }}
                  />
                  {layer.name}
                </label>
              ))}
            </dd>
          </>
        )}
      </dl>
      {notes.map((note) => (
        <FormHint key={note}>{note}</FormHint>
      ))}
    </>
  );
}

// The drawing: every measured line thin, the chosen part filled (holes cut
// out by even-odd), the other parts faint and clickable, open lines dashed.
function DxfPreview({
  measurement,
  part,
  onPick,
}: {
  measurement: DxfMeasurement;
  part: DxfPart | null;
  onPick: (index: number) => void;
}) {
  const b = measurement.bounds;
  if (!b) return null;
  const w = Math.max(b.maxX - b.minX, 1e-6);
  const h = Math.max(b.maxY - b.minY, 1e-6);
  const margin = Math.max(w, h) * 0.04;
  const viewBox = `${b.minX - margin} ${-(b.maxY + margin)} ${w + 2 * margin} ${h + 2 * margin}`;
  const partPath = (p: DxfPart) => [svgPath(p.outline, true), ...p.holes.map((hole) => svgPath(hole, true))].join("");
  return (
    <svg className={styles.preview} viewBox={viewBox} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Konturen Nav räknade">
      {measurement.parts.map((p, i) =>
        p === part ? null : (
          <path key={i} d={partPath(p)} fillRule="evenodd" className={styles.otherPart} onClick={() => onPick(i)}>
            <title>{`Detalj ${i + 1}`}</title>
          </path>
        )
      )}
      {part && <path d={partPath(part)} fillRule="evenodd" className={styles.part} />}
      {measurement.lines.map((line, i) => (
        <path key={i} d={svgPath(line, false)} className={styles.line} />
      ))}
      {measurement.openLines.map((line, i) => (
        <path key={`o${i}`} d={svgPath(line, false)} className={styles.openLine} />
      ))}
    </svg>
  );
}
