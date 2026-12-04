"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Field, Select } from "../ui/Field";
import { FormError } from "../ui/Form";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { fetchArticleFileBytes, isDxfFile, uploadArticleFile } from "../../lib/articleFiles";
import { round2 } from "../../lib/format";
import { DxfError, readDxf, type DxfDrawing } from "../../lib/dxf";
import type { ArticleFile } from "../../lib/types";
import { DxfView, useDxfView } from "./DxfView";
import styles from "./DxfAreaDialog.module.css";

// Läs in DXF (Plåtdetalj): the flat pattern's DXF is read here in the
// browser (lib/dxf.ts) — from the computer or one of the article's files —
// drawn so the user sees which outline was measured (DxfView), and its area
// (holes left out) goes to the form's Area field. A file from the computer
// is also saved under Filer when the box is ticked (the user's choice
// 2026-12-04); the area itself is saved with Allmänt's Spara.

interface Source {
  name: string;
  // From the computer (may be saved under Filer); null = an article file.
  file: File | null;
}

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
  const [saveFile, setSaveFile] = useState(true);
  const [reading, setReading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const view = useDxfView(drawing);
  const part = view?.part ?? null;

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
    if (file) void read(file.filename, fetchArticleFileBytes(articleId, file.id), null);
  }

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

      {view && (
        <>
          <DxfView view={view} />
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
