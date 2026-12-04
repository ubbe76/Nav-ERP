import { API_URL, ApiError, apiErrorFromBody } from "./api";

// Artikelfiler (fliken Filer, ritningsrevisionernas filer): PDF, JPEG, PNG,
// max 20 MB, and as a loose file also a DXF (a plåtdetalj's flat pattern —
// the server stores it as application/dxf; never a drawing revision's file).
// Multipart upload — apiFetch sets a JSON content type, so this goes through
// fetch directly (same as the company logo upload).
export const ARTICLE_FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png,.dxf";
export const DRAWING_FILE_ACCEPT = ".pdf,.jpg,.jpeg,.png";
export const DXF_CONTENT_TYPE = "application/dxf";

export const isDxfFile = (file: { contentType: string }): boolean => file.contentType === DXF_CONTENT_TYPE;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// drawingRevisionId: the file becomes that drawing revision's (replacing a
// file it had); without it the file is loose.
export async function uploadArticleFile(articleId: string, file: File, drawingRevisionId?: string): Promise<void> {
  const body = new FormData();
  body.append("file", file);
  const query = drawingRevisionId ? `?drawingRevisionId=${encodeURIComponent(drawingRevisionId)}` : "";
  const res = await fetch(`${API_URL}/api/v1/articles/${articleId}/files${query}`, {
    method: "POST",
    credentials: "include",
    body,
  });
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new ApiError(payload.error ?? "Uppladdningen misslyckades", res.status, payload.code, payload);
  }
}

export const articleFileHref = (articleId: string, fileId: string) => `${API_URL}/api/v1/articles/${articleId}/files/${fileId}`;

// A file's bytes for reading in the browser (a DXF in Läs in DXF and the
// viewer under Filer).
export async function fetchArticleFileBytes(articleId: string, fileId: string): Promise<ArrayBuffer> {
  const res = await fetch(articleFileHref(articleId, fileId), { credentials: "include" });
  if (!res.ok) throw apiErrorFromBody(res.status, await res.json().catch(() => ({})), "Kunde inte hämta filen");
  return res.arrayBuffer();
}
