import { describe, expect, it } from "vitest";
import { formatMaterialDesignation, MATERIAL_DESIGNATIONS_MAX, materialDesignationsSchema } from "@navet/shared";
import {
  DESIGNATION_STANDARD_MAX,
  DESIGNATION_TEXT_MAX,
  designationsFromRows,
  formatMaterialDesignation as webFormat,
  MATERIAL_DESIGNATIONS_MAX as WEB_MAX,
  materialDesignationsText,
} from "../../web/lib/materialDesignations.js";

// Andra beteckningar (0243): the material dialog's rules (apps/web/lib/
// materialDesignations.ts) must say what the API's schema says — the web
// cannot import @navet/shared.

describe("the dialog's designations against the API's schema", () => {
  it("formats a designation the same way and joins a list on one line", () => {
    const designation = { standard: "SS", designation: "2333" };
    expect(webFormat(designation)).toBe(formatMaterialDesignation(designation));
    expect(materialDesignationsText([{ standard: "AISI", designation: "304" }, designation])).toBe("AISI 304 · SS 2333");
    expect(materialDesignationsText([])).toBe("");
  });

  it("has the schema's limits", () => {
    expect(WEB_MAX).toBe(MATERIAL_DESIGNATIONS_MAX);
    const at = (standard: string, designation: string) => materialDesignationsSchema.safeParse([{ standard, designation }]).success;
    expect(at("S".repeat(DESIGNATION_STANDARD_MAX), "1")).toBe(true);
    expect(at("S".repeat(DESIGNATION_STANDARD_MAX + 1), "1")).toBe(false);
    expect(at("SS", "1".repeat(DESIGNATION_TEXT_MAX))).toBe(true);
    expect(at("SS", "1".repeat(DESIGNATION_TEXT_MAX + 1))).toBe(false);
  });

  it("drops blank rows, trims, and refuses what the schema refuses — in its words", () => {
    expect(
      designationsFromRows([
        { standard: " AISI ", designation: " 304 " },
        { standard: "", designation: "  " },
        { standard: "SS", designation: "2333" },
      ])
    ).toEqual({ designations: [{ standard: "AISI", designation: "304" }, { standard: "SS", designation: "2333" }] });
    expect(designationsFromRows([])).toEqual({ designations: [] });
    expect(designationsFromRows([{ standard: "", designation: "2333" }])).toEqual({ error: "Fyll i standarden för 2333." });
    expect(designationsFromRows([{ standard: "SS", designation: "" }])).toEqual({ error: "Fyll i beteckningen för SS." });

    const twice = [
      { standard: "SS", designation: "2333" },
      { standard: "ss", designation: " 2333" },
    ];
    const schemaError = materialDesignationsSchema.safeParse(twice);
    expect(schemaError.success).toBe(false);
    expect(designationsFromRows(twice)).toEqual({ error: schemaError.error!.issues[0]!.message });

    const many = Array.from({ length: MATERIAL_DESIGNATIONS_MAX + 1 }, (_, i) => ({ standard: "SS", designation: String(1000 + i) }));
    const tooMany = materialDesignationsSchema.safeParse(many);
    expect(tooMany.success).toBe(false);
    expect(designationsFromRows(many)).toEqual({ error: tooMany.error!.issues[0]!.message });
    // Every list the dialog lets through, the schema takes as it is.
    const ok = designationsFromRows([{ standard: "UNS", designation: "S30400" }, { standard: "DIN", designation: "St 37-2" }]);
    expect("designations" in ok && materialDesignationsSchema.parse(ok.designations)).toEqual("designations" in ok && ok.designations);
  });
});
