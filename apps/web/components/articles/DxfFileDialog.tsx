"use client";

import { useEffect, useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { FormError } from "../ui/Form";
import buttonStyles from "../ui/Button.module.css";
import { apiErrorMessage } from "../../lib/errorMessages";
import { articleFileHref, fetchArticleFileBytes } from "../../lib/articleFiles";
import { DxfError, readDxf, type DxfDrawing } from "../../lib/dxf";
import type { ArticleFile } from "../../lib/types";
import { DxfView, useDxfView } from "./DxfView";
import styles from "./DxfAreaDialog.module.css";

// A DXF under Filer, drawn by Nav (no browser shows a DXF): the same reading
// and figures as Läs in DXF (DxfView), with the download beside Stäng.
export function DxfFileDialog({
  articleId,
  file,
  open,
  onClose,
}: {
  articleId: string;
  file: Pick<ArticleFile, "id" | "filename">;
  open: boolean;
  onClose: () => void;
}) {
  const [drawing, setDrawing] = useState<DxfDrawing | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const view = useDxfView(drawing);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setDrawing(null);
    setError(null);
    setReading(true);
    fetchArticleFileBytes(articleId, file.id)
      .then((bytes) => {
        if (!cancelled) setDrawing(readDxf(new Uint8Array(bytes)));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof DxfError ? err.message : apiErrorMessage(err, "Kunde inte läsa filen"));
      })
      .finally(() => {
        if (!cancelled) setReading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, articleId, file.id]);

  return (
    <Modal open={open} onClose={onClose} title={file.filename} wide portal>
      {reading && <p className={styles.muted}>Läser…</p>}
      {view && <DxfView view={view} />}
      <FormError margin="above">{error}</FormError>
      <div className={styles.actions}>
        <a href={articleFileHref(articleId, file.id)} download={file.filename} className={`${buttonStyles.button} ${buttonStyles.secondary}`}>
          Ladda ner
        </a>
        <Button type="button" variant="primary" onClick={onClose}>
          Stäng
        </Button>
      </div>
    </Modal>
  );
}
