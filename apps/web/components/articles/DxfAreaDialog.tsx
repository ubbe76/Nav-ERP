"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Field, Select } from "../ui/Field";
import { FormError, FormHint } from "../ui/Form";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { articleFileHref, isDxfFile, uploadArticleFile } from "../../lib/articleFiles";
import { round2 } from "../../lib/format";
import {
  DXF_UNIT_CHOICES,
  DxfError,
  measureDxf,
  openLinesOutside,
  readDxf,
  svgPath,
  type DxfDrawing,
  type DxfPart,
} from "../../lib/dxf";
import type { ArticleFile } from "../../lib/types";
import styles from "./DxfAreaDialog.module.css";

// Läs in DXF (Plåtdetalj): the flat pattern's DXF is read here in the
// browser (lib/dxf.ts) — from the computer or one of the article's files —
// drawn so the user sees which outline was measured, and its area (holes
// left out) goes to the form's Area field. A file from the computer is also
// saved under Filer when the box is ticked (the user's choice 2026-12-04);
// the area itself is saved with Allmänt's Spara.

interface Source {
  name: string;
  // From the computer (may be saved under Filer); null = an article file.
  file: File | null;
}

const number = (value: number, decimals = 2) => value.toLocaleString("sv-SE", { maximumFractionDigits: decimals });
const size = (part: DxfPart) => `${number(part.bounds.maxX - part.bounds.minX, 1)} × ${number(part.bounds.maxY - part.bounds.minY, 1)} mm`;

export function DxfAreaDialog({
  articleId,
  open,
  onClose,
  onUse,
  canSaveFile,
}: {
  articleId: string;
  open: boolean;
  onClose: () => void;
  onUse: (areaMm2: number) => void;
  canSaveFile: boolean;
}) {
  const [articleDxfs, setArticleDxfs] = useState<ArticleFile[]>([]);
  const [source, setSource] = useState<Source | null>(null);
  const [drawing, setDrawing] = useState<DxfDrawing | null>(null);
  const [toMm, setToMm] = useState(1);
  const [layersOn, setLayersOn] = useState<Set<string>>(new Set());
  const [partIndex, setPartIndex] = useState(0);
  const [saveFile, setSaveFile] = useState(true);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // A fresh dialog every time it opens.
  useEffect(() => {
    if (!open) return;
    setSource(null);
    setDrawing(null);
    setError(null);
    setPending(false);
    apiFetch<ArticleFile[]>(`/api/v1/articles/${articleId}/files`)
      .then((files) => setArticleDxfs(files.filter(isDxfFile)))
      .catch(() => setArticleDxfs([]));
  }, [open, articleId]);

  async function read(name: string, bytes: Promise<ArrayBuffer>, file: File | null) {
    setError(null);
    setReading(true);
    setDrawing(null);
    try {
      const next = readDxf(new Uint8Array(await bytes));
      setSource({ name, file });
      setDrawing(next);
      setToMm(next.units.toMm);
      setLayersOn(new Set(next.layers.filter((l) => l.defaultOn).map((l) => l.name)));
      setPartIndex(0);
      // A file already under Filer (same name and size) is not saved again.
      setSaveFile(file !== null && !articleDxfs.some((f) => f.filename === file.name && f.sizeBytes === file.size));
    } catch (err) {
      setSource(null);
      setError(err instanceof DxfError ? err.message : apiErrorMessage(err, "Kunde inte läsa filen"));
    } finally {
      setReading(false);
    }
  }

  function readArticleFile(fileId: string) {
    const file = articleDxfs.find((f) => f.id === fileId);
    if (!file) return;
    const bytes = fetch(articleFileHref(articleId, file.id), { credentials: "include" }).then((res) => {
      if (!res.ok) throw new Error("Kunde inte hämta filen");
      return res.arrayBuffer();
    });
    void read(file.filename, bytes, null);
  }

  const measurement = useMemo(() => (drawing ? measureDxf(drawing, { toMm, layers: layersOn }) : null), [drawing, toMm, layersOn]);
  const parts = measurement?.parts ?? [];
  const part = parts[partIndex] ?? parts[0] ?? null;

  async function use() {
    if (!part) return;
    setError(null);
    setPending(true);
    try {
      if (saveFile && canSaveFile && source?.file) await uploadArticleFile(articleId, source.file);
      onUse(round2(part.area));
      onClose();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte spara filen under Filer"));
    } finally {
      setPending(false);
    }
  }

  const notes: string[] = [];
  if (measurement && drawing) {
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
  }

  return (
    <Modal open={open} onClose={onClose} title="Läs in DXF" wide portal>
      <p className={styles.intro}>
        DXF-filen med den utbredda plåten. Nav räknar arean utan hål — bockningslinjer och annat som inte är en sluten kontur
        räknas inte.
      </p>
      <div className={styles.sources}>
        <Button type="button" variant="secondary" disabled={reading || pending} onClick={() => inputRef.current?.click()}>
          Välj DXF-fil…
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".dxf"
          hidden
          aria-label="Välj DXF-fil"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void read(file.name, file.arrayBuffer(), file);
          }}
        />
        {articleDxfs.length > 0 && (
          <Field label="eller en av artikelns filer" htmlFor="dxfArticleFile">
            <Select id="dxfArticleFile" value="" disabled={reading || pending} onChange={(e) => readArticleFile(e.target.value)}>
              <option value="">Välj fil…</option>
              {articleDxfs.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.filename}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {reading && <span className={styles.muted}>Läser…</span>}
        {source && !reading && <span className={styles.muted}>{source.name}</span>}
      </div>

      {measurement && drawing && (
        <>
          <DxfPreview measurement={measurement} part={part} onPick={setPartIndex} />
          <dl className={styles.facts}>
            {part && (
              <>
                <dt>Area utan hål</dt>
                <dd>
                  <strong>{number(part.area)} mm²</strong> <span className={styles.muted}>({number(part.area / 1e6, 4)} m²)</span>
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
                  <Select size="xs" aria-label="Ritningens enhet" value={String(toMm)} onChange={(e) => setToMm(Number(e.target.value))}>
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
                  <Select aria-label="Detalj" value={String(partIndex)} onChange={(e) => setPartIndex(Number(e.target.value))}>
                    {parts.map((p, i) => (
                      <option key={i} value={String(i)}>
                        {`${i + 1}: ${number(p.area, 0)} mm², ${size(p)}`}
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
                          setLayersOn(next);
                          setPartIndex(0);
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
          {source?.file && canSaveFile && (
            <label className={styles.save}>
              <input type="checkbox" checked={saveFile} onChange={(e) => setSaveFile(e.target.checked)} />
              Spara filen under Filer
            </label>
          )}
        </>
      )}

      <FormError margin="above">{error}</FormError>
      <div className={styles.actions}>
        <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
          Avbryt
        </Button>
        <Button type="button" variant="primary" onClick={() => void use()} disabled={!part || pending || reading}>
          {pending ? "Sparar…" : "Använd arean"}
        </Button>
      </div>
    </Modal>
  );
}

// The drawing: every measured line thin, the chosen part filled (holes cut
// out by even-odd), the other parts faint and clickable, open lines dashed.
function DxfPreview({
  measurement,
  part,
  onPick,
}: {
  measurement: NonNullable<ReturnType<typeof measureDxf>>;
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
