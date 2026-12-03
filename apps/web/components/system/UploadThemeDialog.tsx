"use client";

import { useMemo, useState } from "react";
import { apiFetch } from "../../lib/api";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatContrastFailure, themeControlContrastFailures, themeModuleContrastFailures, validateTheme } from "../../lib/themeCore";
import type { ThemeIssue, ThemeValidationResult } from "../../lib/types";
import { Button } from "../ui/Button";
import { Field, Input } from "../ui/Field";
import { FormActions, FormError, FormNotice } from "../ui/Form";
import { Modal } from "../ui/Modal";
import { ThemePreview } from "./ThemePreview";
import styles from "./ThemesPageClient.module.css";

interface UploadThemeDialogProps {
  // result: the server's check of the parsed file (input).
  upload: { result: ThemeValidationResult; input: unknown; fileName: string } | null;
  onClose: () => void;
  onInstalled: () => void | Promise<void>;
}

export function UploadThemeDialog({ upload, onClose, onInstalled }: UploadThemeDialogProps) {
  return (
    <Modal open={upload !== null} onClose={onClose} title="Ladda upp tema" wide>
      {upload && <UploadBody result={upload.result} input={upload.input} onClose={onClose} onInstalled={onInstalled} />}
    </Modal>
  );
}

function UploadBody({
  result: fileResult,
  input,
  onClose,
  onInstalled,
}: {
  result: ThemeValidationResult;
  input: unknown;
  onClose: () => void;
  onInstalled: () => void | Promise<void>;
}) {
  const [name, setName] = useState(fileResult.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverIssues, setServerIssues] = useState<string[]>([]);

  // A file without a usable name (missing, too long, odd characters) is
  // fixed in the Namn field: the file is checked again with the typed name —
  // validateTheme is the server's own check (lib/themeCore.ts is a copy),
  // and POST /themes runs it once more on Installera.
  const result = useMemo(() => {
    if (name === fileResult.name || typeof input !== "object" || input === null || Array.isArray(input)) return fileResult;
    return validateTheme({ ...input, name });
  }, [name, fileResult, input]);

  const scheme = result.scheme ?? "light";
  // Advice only: a theme made before the 3:1 rule for field edges installs as it is.
  const weakEdges = useMemo(() => (result.errors.length === 0 ? themeControlContrastFailures(result.tokens) : []), [result]);
  const weakModules = useMemo(() => (result.errors.length === 0 ? themeModuleContrastFailures(result.tokens) : []), [result]);
  const canInstall = result.ok && !pending;

  async function install() {
    setPending(true);
    setError(null);
    setServerIssues([]);
    try {
      await apiFetch("/api/v1/themes", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), scheme, tokens: result.tokens, source: result.source }),
      });
      await onInstalled();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte installera temat"));
      const body = (err as { body?: { errors?: ThemeIssue[] } }).body;
      setServerIssues((body?.errors ?? []).map((e) => e.message));
      setPending(false);
    }
  }

  return (
    <div className={styles.dialogBody}>
      <Field label="Namn" htmlFor="upload-theme-name">
        <Input id="upload-theme-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div>
        <strong>Typ:</strong> {scheme === "dark" ? "Mörkt" : "Ljust"}
      </div>

      {result.errors.length > 0 && (
        <FormError>
          <ul className={styles.issues}>
            {result.errors.map((e, i) => (
              <li key={i}>{e.message}</li>
            ))}
          </ul>
        </FormError>
      )}
      {result.contrastFailures.length > 0 && (
        <FormError>
          Temat klarar inte kontrastkravet (4,5:1) och kan inte installeras:
          <ul className={styles.issues}>
            {result.contrastFailures.map((f, i) => (
              <li key={i}>{formatContrastFailure(f)}</li>
            ))}
          </ul>
        </FormError>
      )}
      {weakEdges.length > 0 && (
        <FormNotice>
          Fältens kanter syns svagt. Temat går att installera, och kanterna kan justeras i redigeraren:
          <ul className={styles.issues}>
            {weakEdges.map((f, i) => (
              <li key={i}>{formatContrastFailure(f)}</li>
            ))}
          </ul>
        </FormNotice>
      )}
      {weakModules.length > 0 && (
        <FormNotice>
          Modulfärgerna syns svagt. Temat går att installera, och färgerna kan justeras i redigeraren:
          <ul className={styles.issues}>
            {weakModules.map((f, i) => (
              <li key={i}>{formatContrastFailure(f)}</li>
            ))}
          </ul>
        </FormNotice>
      )}
      {result.warnings.length > 0 && (
        <FormNotice>
          <ul className={styles.issues}>
            {result.warnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
        </FormNotice>
      )}

      <ThemePreview scheme={scheme} tokens={result.tokens} />

      {error && <FormError>{error}</FormError>}
      {serverIssues.length > 0 && (
        <FormError>
          <ul className={styles.issues}>
            {serverIssues.map((m, i) => (
              <li key={i}>{m}</li>
            ))}
          </ul>
        </FormError>
      )}
      <FormActions>
        <Button type="button" onClick={install} disabled={!canInstall}>
          Installera
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Avbryt
        </Button>
      </FormActions>
    </div>
  );
}
