import type { StampSession } from "./types";

// Worked time excludes pauses (gone home): accumulated pausedSeconds plus
// any ongoing pause up to "now".
export function formatElapsed(session: Pick<StampSession, "startedAt" | "pausedAt" | "pausedSeconds">, now: number) {
  const ongoingPauseMs = session.pausedAt ? Math.max(0, now - Date.parse(session.pausedAt)) : 0;
  const pausedMs = Number(session.pausedSeconds) * 1000 + ongoingPauseMs;
  const totalSeconds = Math.max(0, Math.floor((now - Date.parse(session.startedAt) - pausedMs) / 1000));
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// The terminal's quantities use the app-wide formatter.
export { formatQuantity } from "./format";

// Planned vs. reported on one operation. Kvar is planned − OK only: scrapped
// units have to be made again, so they don't shrink what remains.
export function operationProgress(orderQuantity: string, completed: string | null, scrapped: string) {
  const planned = Number(orderQuantity);
  const ok = Number(completed ?? 0);
  return { planned, ok, scrapped: Number(scrapped), remaining: Math.max(planned - ok, 0) };
}

export type OperationProgress = ReturnType<typeof operationProgress>;

// Stämpla ut — the terminal's and the phone's: what is checked before the
// request and the body sent (POST /stamp-sessions/:id/stop). A scrapped
// quantity needs its reason: the Avvikelseorsak when the register has scrap
// reasons, else the free text. `allowMaterialShortage` is the answer to the
// shortage question (Rapportera ändå).
export interface StampOutFields {
  quantityOk: string;
  quantityScrapped: string;
  scrapReasonId: string;
  scrapReason: string;
  note: string;
  markDone: boolean;
}

export interface StampOutBody {
  note?: string;
  quantityOk: number;
  quantityScrapped: number;
  scrapReasonId?: string;
  scrapReason?: string;
  markOperationDone: boolean;
  allowMaterialShortage: boolean;
}

export function stampOutRequest(
  fields: StampOutFields,
  opts: { scrapReasonRegister: boolean; allowMaterialShortage?: boolean }
): { error: string } | { body: StampOutBody } {
  const scrapped = Number(fields.quantityScrapped) || 0;
  if (scrapped > 0 && opts.scrapReasonRegister && fields.scrapReasonId === "") {
    return { error: "Välj en orsak när kasserat antal är större än 0." };
  }
  if (scrapped > 0 && !opts.scrapReasonRegister && fields.scrapReason.trim() === "") {
    return { error: "Ange en kassationsorsak när kasserat antal är större än 0." };
  }
  return {
    body: {
      note: fields.note.trim() || undefined,
      quantityOk: Number(fields.quantityOk) || 0,
      quantityScrapped: scrapped,
      ...(scrapped > 0 && opts.scrapReasonRegister ? { scrapReasonId: fields.scrapReasonId } : {}),
      scrapReason: fields.scrapReason.trim() || undefined,
      markOperationDone: fields.markDone,
      allowMaterialShortage: opts.allowMaterialShortage === true,
    },
  };
}
