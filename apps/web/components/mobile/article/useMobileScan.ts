"use client";

import { useRef, useState } from "react";
import { apiFetch } from "../../../lib/api";
import { apiErrorMessage } from "../../../lib/errorMessages";
import type { ScanMatch, ScanResult } from "../../../lib/types";

// GET /scan (the lookup Lager → Skanna and the mobile start use) for a screen
// that takes only some kinds of match. `onMatches` gets the matches of the
// wanted kinds; a code with none of them, or a failed read, becomes
// `message`. A slow answer for an earlier scan never overrides a newer one.
export function useMobileScan(kinds: readonly ScanMatch["kind"][], onMatches: (matches: ScanMatch[], code: string) => void) {
  const [message, setMessage] = useState<{ tone: "warn" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);

  async function scan(code: string) {
    const mine = ++sequence.current;
    setBusy(true);
    setMessage(null);
    try {
      const found = await apiFetch<ScanResult>(`/api/v1/scan?code=${encodeURIComponent(code)}`);
      if (mine !== sequence.current) return;
      const wanted = found.matches.filter((m) => kinds.includes(m.kind));
      if (wanted.length === 0) {
        setMessage({
          tone: "warn",
          text: found.matches.length === 0 ? `Hittade inget för ${code}.` : `${code} är inget som går att använda här.`,
        });
        return;
      }
      onMatches(wanted, code);
    } catch (err) {
      if (mine === sequence.current) setMessage({ tone: "error", text: apiErrorMessage(err, "Kunde inte slå upp koden") });
    } finally {
      if (mine === sequence.current) setBusy(false);
    }
  }

  return { scan, message, setMessage, busy };
}
