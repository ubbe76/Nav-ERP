"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { articleFileHref, isDxfFile } from "../../lib/articleFiles";
import type { ArticleFile } from "../../lib/types";
import { DxfFileDialog } from "./DxfFileDialog";
import styles from "./ArticleFileLink.module.css";

// An article file's link: opens the file in a new tab — except a DXF, which
// no browser shows (it was only downloaded): that opens Nav's own drawing of
// it, DxfFileDialog, where it can also be downloaded.
export function ArticleFileLink({
  articleId,
  file,
  className,
  style,
  title,
  children,
}: {
  articleId: string;
  file: Pick<ArticleFile, "id" | "filename" | "contentType">;
  className?: string;
  style?: CSSProperties;
  title?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (!isDxfFile(file)) {
    return (
      <a href={articleFileHref(articleId, file.id)} target="_blank" rel="noopener noreferrer" className={className} style={style} title={title}>
        {children ?? file.filename}
      </a>
    );
  }
  return (
    <>
      <button
        type="button"
        className={[styles.linkButton, className].filter(Boolean).join(" ")}
        style={style}
        title={title ?? `Visa ${file.filename}`}
        onClick={() => setOpen(true)}
      >
        {children ?? file.filename}
      </button>
      {open && <DxfFileDialog articleId={articleId} file={file} open onClose={() => setOpen(false)} />}
    </>
  );
}
