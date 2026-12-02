"use client";

import { StatusPill } from "../ui/StatusPill";
import { MATERIAL_LATE_LABEL, MATERIAL_MISSING_LABEL } from "../../lib/deliveryOutlook";

// Material sent / Material saknas (KO → TO → inköp etapp 4) beside
// Halvfabrikat sent: the TO's own material against what covers it, decided
// by the API (the same pegging as the card's Täcks av). Signals only — the
// plan does not wait for material. TO list, Beläggning and the TO card.
export function MaterialMarks({
  materialLate,
  materialMissing,
  compact = true,
}: {
  materialLate?: boolean;
  materialMissing?: boolean;
  compact?: boolean;
}) {
  return (
    <>
      {materialMissing && (
        <span title="Ett material som ordern behöver täcks varken av lager eller av någon order">
          <StatusPill status="delayed" label={MATERIAL_MISSING_LABEL} compact={compact} />
        </span>
      )}
      {materialLate && (
        <span title="Ett inköp som ordern behöver kommer efter att ordern ska starta">
          <StatusPill status="delayed" label={MATERIAL_LATE_LABEL} compact={compact} />
        </span>
      )}
    </>
  );
}
