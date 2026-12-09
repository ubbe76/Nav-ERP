"use client";

import { DateInput } from "./DateInput";
import { Field } from "./Field";
import { useListNavigation } from "./ListControls";

// Date-range filter for a URL-driven list — two DateInputs bound to the
// ?from=&to= query params (the same useListNavigation the list pages use for
// search/filter/page), rather than ListFilterSelect (that's a dropdown, not a
// range). live={false}: the list navigates when the field is left or Enter
// pressed, not at every keystroke. The fields show their own value — no
// filter chip (system.md, Brickorna). Händelseloggen and the
// Rapporteringslogg.
export function ListDateRange({ idPrefix }: { idPrefix: string }) {
  const { params, setFilter } = useListNavigation();
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
      <Field label="Från" htmlFor={`${idPrefix}From`}>
        <DateInput
          id={`${idPrefix}From`}
          size="sm"
          live={false}
          value={params.get("from") ?? ""}
          onValueChange={(value) => setFilter("from", value || null)}
        />
      </Field>
      <Field label="Till" htmlFor={`${idPrefix}To`}>
        <DateInput
          id={`${idPrefix}To`}
          size="sm"
          live={false}
          value={params.get("to") ?? ""}
          onValueChange={(value) => setFilter("to", value || null)}
        />
      </Field>
    </div>
  );
}
