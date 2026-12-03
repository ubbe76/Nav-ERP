"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Table } from "../ui/Table";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Checkbox, Field, Input, Select } from "../ui/Field";
import { Form, FormActions, FormError, FormHint } from "../ui/Form";
import { HelpLink } from "../ui/HelpLink";
import { SectionHeading } from "../ui/SectionHeading";
import { ListFilterSelect, ListToggleFilter, ListToolbar } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { TopbarLink } from "../ui/TopbarLink";
import { useCan } from "../PermissionsProvider";
import { ApiError, apiFetch } from "../../lib/api";
import { confirmDelete, confirmDialog } from "../../lib/confirm";
import { apiErrorMessage } from "../../lib/errorMessages";
import { formatDensity } from "../../lib/format";
import {
  DESIGNATION_STANDARD_MAX,
  DESIGNATION_TEXT_MAX,
  designationsFromRows,
  MATERIAL_DESIGNATION_STANDARDS,
  MATERIAL_DESIGNATIONS_MAX,
  materialDesignationsText,
} from "../../lib/materialDesignations";
import { notify } from "../../lib/notice";
import type {
  FreecadImportResult,
  Material,
  MaterialDesignation,
  MaterialDetail,
  MaterialEditableField,
  Paged,
  Supplier,
} from "../../lib/types";
import shellStyles from "../AppShell.module.css";

// Every FreeCAD card's author and license, and what Nav changes.
const FREECAD_CREDIT_URL = "https://github.com/ubbe76/Nav-ERP/blob/main/licenses/FreeCAD-materials.md";

// Artiklar → Material: the material register with fysisk densitet and
// handelsdensitet, imported from FreeCAD or added by hand. A FreeCAD field the
// user has changed is kept by later imports (editedFields — shown as "Ändrad").

const density = (value: string | null) => (value === null ? "—" : formatDensity(value));

interface DialogProps {
  // null = a new material.
  material: MaterialDetail | null;
  // Artiklar writes the register; Inköp only the suppliers' densities.
  canEdit: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const DENSITY_FIELDS: readonly MaterialEditableField[] = ["physicalDensity", "tradeDensity"];

// A field's value as the input holds it (densities without the column's
// trailing zeros).
function inputValue(field: MaterialEditableField, value: string | null): string {
  if (value === null) return "";
  return DENSITY_FIELDS.includes(field) ? String(Number(value)) : value;
}

// The card's value as the mark shows it.
function cardValueText(card: NonNullable<MaterialDetail["freecadValues"]>, field: MaterialEditableField): string {
  if (field === "designations") return card.designations.length > 0 ? materialDesignationsText(card.designations) : "inga";
  const value = card[field];
  if (value === null) return "tomt";
  return DENSITY_FIELDS.includes(field) ? formatDensity(value) : value;
}

// The dialog's rows: the saved list plus one empty row to type in.
const designationRows = (designations: readonly MaterialDesignation[]): MaterialDesignation[] => designations.map((d) => ({ ...d }));

// Andra beteckningar: one row per designation — the standard (suggestions
// with their country) and the designation — in the order they are shown.
function DesignationsEditor({
  rows,
  onChange,
  canEdit,
}: {
  rows: MaterialDesignation[];
  onChange: (rows: MaterialDesignation[]) => void;
  canEdit: boolean;
}) {
  const update = (index: number, patch: Partial<MaterialDesignation>) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <datalist id="materialDesignationStandards">
        {MATERIAL_DESIGNATION_STANDARDS.map((standard) => (
          <option key={standard.code} value={standard.code}>
            {standard.country}
          </option>
        ))}
      </datalist>
      {rows.map((row, index) => (
        // One line also on a phone: the standard is short, the designation takes the rest.
        <div key={index} style={{ display: "grid", gridTemplateColumns: "minmax(0, 6.5rem) minmax(0, 14rem) auto", gap: 8, alignItems: "center" }}>
          <Input
            id={index === 0 ? "materialDesignations" : undefined}
            aria-label={`Standard ${index + 1}`}
            list="materialDesignationStandards"
            placeholder="Standard"
            maxLength={DESIGNATION_STANDARD_MAX}
            value={row.standard}
            onChange={(e) => update(index, { standard: e.target.value })}
          />
          <Input
            aria-label={`Beteckning ${index + 1}`}
            placeholder="Beteckning"
            maxLength={DESIGNATION_TEXT_MAX}
            value={row.designation}
            onChange={(e) => update(index, { designation: e.target.value })}
          />
          {canEdit && (
            <Button type="button" size="small" variant="ghost" onClick={() => onChange(rows.filter((_, i) => i !== index))}>
              Ta bort
            </Button>
          )}
        </div>
      ))}
      {canEdit && rows.length < MATERIAL_DESIGNATIONS_MAX && (
        <div>
          <Button type="button" size="small" variant="secondary" onClick={() => onChange([...rows, { standard: "", designation: "" }])}>
            + Lägg till beteckning
          </Button>
        </div>
      )}
    </div>
  );
}

// Ändrad: a FreeCAD field the user has changed (the import keeps it), with
// the card's own value and Återställ — which writes it back and lets the
// next import keep the field in step again.
function EditedMark({
  material,
  field,
  canReset,
  busy,
  onReset,
}: {
  material: MaterialDetail | null;
  field: MaterialEditableField;
  canReset: boolean;
  busy: boolean;
  onReset: (field: MaterialEditableField) => void;
}) {
  if (!material || !material.editedFields.includes(field)) return null;
  const card = material.freecadValues;
  // The designations come from Nav's starting set, not from the card.
  const source = field === "designations" ? "Navs startlista" : "FreeCAD";
  return (
    <span style={{ display: "inline-flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 4, fontSize: 12, color: "var(--color-text-muted)" }}>
      <span title="Ändrad för hand — Hämta från FreeCAD skriver inte över den">Ändrad</span>
      {card && (
        <span>
          {source}: {cardValueText(card, field)}
        </span>
      )}
      {card && canReset && (
        <Button type="button" size="small" variant="ghost" disabled={busy} onClick={() => onReset(field)}>
          Återställ
        </Button>
      )}
    </span>
  );
}

function MaterialForm({ material: initial, canEdit, isAdmin, onClose, onSaved }: DialogProps) {
  const can = useCan();
  const [material, setMaterial] = useState<MaterialDetail | null>(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [materialNumber, setMaterialNumber] = useState(initial?.materialNumber ?? "");
  const [standardCode, setStandardCode] = useState(initial?.standardCode ?? "");
  const [designations, setDesignations] = useState<MaterialDesignation[]>(designationRows(initial?.designations ?? []));
  const [category, setCategory] = useState(initial?.category ?? "");
  const [physicalDensity, setPhysicalDensity] = useState(initial?.physicalDensity ? String(Number(initial.physicalDensity)) : "");
  const [tradeDensity, setTradeDensity] = useState(initial?.tradeDensity ? String(Number(initial.tradeDensity)) : "");
  const [active, setActive] = useState(initial?.active ?? true);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Supplier densities.
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierId, setSupplierId] = useState("");
  const [supplierDensity, setSupplierDensity] = useState("");
  const [supplierError, setSupplierError] = useState<string | null>(null);
  const canSuppliers = can(["artiklar", "inkop"]);

  useEffect(() => {
    if (!initial || !canSuppliers) return;
    apiFetch<Paged<Supplier>>("/api/v1/suppliers?limit=1000")
      .then((result) => setSuppliers(result.rows))
      .catch(() => setSuppliers([]));
  }, [initial, canSuppliers]);

  const densityValue = (text: string) => (text.trim() === "" ? null : Number(text));
  const textValue = (text: string) => (text.trim() === "" ? null : text.trim());

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const designationList = designationsFromRows(designations);
    if ("error" in designationList) {
      setError(designationList.error);
      return;
    }
    const values = {
      name: name.trim(),
      materialNumber: textValue(materialNumber),
      standardCode: textValue(standardCode),
      designations: designationList.designations,
      category: textValue(category),
      physicalDensity: densityValue(physicalDensity),
      tradeDensity: densityValue(tradeDensity),
      active,
    };
    let body: Record<string, unknown> = values;
    if (initial && material) {
      // Only what the user changed — the server marks each changed FreeCAD
      // field as edited. Compared with the material as it stands now (an
      // Återställ in the dialog has changed it since it opened), or the
      // restored field would be sent back and marked again.
      const before: Record<string, unknown> = {
        name: material.name,
        materialNumber: material.materialNumber,
        standardCode: material.standardCode,
        designations: material.designations,
        category: material.category,
        physicalDensity: material.physicalDensity === null ? null : Number(material.physicalDensity),
        tradeDensity: material.tradeDensity === null ? null : Number(material.tradeDensity),
        active: material.active,
      };
      body = Object.fromEntries(Object.entries(values).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])));
      if (Object.keys(body).length === 0) {
        onClose();
        return;
      }
    }
    setPending(true);
    try {
      await apiFetch(initial ? `/api/v1/materials/${initial.id}` : "/api/v1/materials", {
        method: initial ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte spara materialet"));
      setPending(false);
    }
  }

  // Ta bort: an unused material goes directly; one that articles are made of
  // (articleCount, or a 409 when articles got it after the dialog opened)
  // needs a material to move them to — the server moves and deletes in one
  // transaction.
  const [moveTo, setMoveTo] = useState<{ articleCount: number; others: Material[] } | null>(null);
  const [replacementId, setReplacementId] = useState("");

  async function startMove(articleCount: number) {
    const page = await apiFetch<Paged<Material>>("/api/v1/materials?limit=1000&sort=name");
    setMoveTo({ articleCount, others: page.rows.filter((m) => m.id !== initial?.id) });
  }

  async function remove() {
    if (!initial) return;
    setError(null);
    if (initial.articleCount > 0) {
      try {
        await startMove(initial.articleCount);
      } catch (err) {
        setError(apiErrorMessage(err, "Kunde inte läsa materialen"));
      }
      return;
    }
    if (!(await confirmDelete(`Ta bort materialet ${initial.name}?`))) return;
    setPending(true);
    try {
      await apiFetch(`/api/v1/materials/${initial.id}`, { method: "DELETE" });
      onSaved();
    } catch (err) {
      const inUse = err instanceof ApiError && err.code === "material-in-use" ? Number((err.body as { articleCount?: unknown })?.articleCount) : 0;
      if (inUse > 0) await startMove(inUse).catch(() => undefined);
      setError(apiErrorMessage(err, "Kunde inte ta bort materialet"));
      setPending(false);
    }
  }

  async function moveAndRemove(e: FormEvent) {
    e.preventDefault();
    if (!initial || !replacementId) return;
    setError(null);
    setPending(true);
    try {
      await apiFetch(`/api/v1/materials/${initial.id}`, { method: "DELETE", body: JSON.stringify({ replacementId }) });
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte flytta artiklarna och ta bort materialet"));
      setPending(false);
    }
  }

  // Återställ till FreeCAD for one field: the card's value in the field
  // (what the user typed there is replaced), the mark gone.
  const [resetting, setResetting] = useState(false);
  const setters: Record<Exclude<MaterialEditableField, "designations">, (value: string) => void> = {
    name: setName,
    materialNumber: setMaterialNumber,
    standardCode: setStandardCode,
    category: setCategory,
    physicalDensity: setPhysicalDensity,
    tradeDensity: setTradeDensity,
  };

  async function resetField(field: MaterialEditableField) {
    if (!material) return;
    setError(null);
    setResetting(true);
    try {
      const updated = await apiFetch<MaterialDetail>(`/api/v1/materials/${material.id}/freecad-reset`, {
        method: "POST",
        body: JSON.stringify({ fields: [field] }),
      });
      setMaterial(updated);
      if (field === "designations") setDesignations(designationRows(updated.designations));
      else setters[field](inputValue(field, updated[field]));
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte återställa fältet till FreeCAD"));
    } finally {
      setResetting(false);
    }
  }

  async function addSupplierDensity() {
    if (!material || !supplierId || supplierDensity.trim() === "") return;
    setSupplierError(null);
    try {
      const updated = await apiFetch<MaterialDetail>(`/api/v1/materials/${material.id}/suppliers/${supplierId}`, {
        method: "PUT",
        body: JSON.stringify({ tradeDensity: Number(supplierDensity) }),
      });
      setMaterial(updated);
      setSupplierId("");
      setSupplierDensity("");
    } catch (err) {
      setSupplierError(apiErrorMessage(err, "Kunde inte spara leverantörens handelsdensitet"));
    }
  }

  async function removeSupplierDensity(id: string) {
    if (!material) return;
    setSupplierError(null);
    try {
      setMaterial(await apiFetch<MaterialDetail>(`/api/v1/materials/${material.id}/suppliers/${id}`, { method: "DELETE" }));
    } catch (err) {
      setSupplierError(apiErrorMessage(err, "Kunde inte ta bort leverantörens handelsdensitet"));
    }
  }

  const freecad = material?.source === "freecad";
  const free = suppliers.filter((s) => !material?.supplierDensities.some((d) => d.supplierId === s.id));

  const supplierRows = (material?.supplierDensities ?? []).map((d) => ({ ...d, id: d.supplierId }));

  if (moveTo && initial) {
    return (
      <Form onSubmit={moveAndRemove}>
        <FormError>{error}</FormError>
        <p style={{ margin: 0 }}>
          {initial.name} används på {moveTo.articleCount} {moveTo.articleCount === 1 ? "artikel" : "artiklar"}. Välj det material
          artiklarna ska flyttas till; därefter tas {initial.name} bort.
        </p>
        {moveTo.others.length > 0 ? (
          <Field label="Flytta artiklarna till" htmlFor="materialReplacement">
            <Select id="materialReplacement" required value={replacementId} onChange={(e) => setReplacementId(e.target.value)}>
              <option value="">— Välj —</option>
              {moveTo.others.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                  {m.materialNumber ? ` · ${m.materialNumber}` : ""}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <FormHint>Det finns inget annat aktivt material att flytta artiklarna till.</FormHint>
        )}
        <FormHint>Vill du behålla kopplingarna kan du i stället avmarkera Aktivt — materialet kan då inte väljas på nya artiklar.</FormHint>
        <FormActions>
          <Button type="button" variant="secondary" disabled={pending} onClick={() => setMoveTo(null)}>
            Tillbaka
          </Button>
          <Button type="submit" variant="danger" disabled={pending || !replacementId}>
            {pending ? "Flyttar…" : "Flytta och ta bort"}
          </Button>
        </FormActions>
      </Form>
    );
  }

  return (
    <>
    <Form onSubmit={submit}>
      <fieldset disabled={!canEdit} style={{ border: "none", margin: 0, padding: 0, display: "contents" }}>
      <FormError>{error}</FormError>
      <Field label="Benämning" htmlFor="materialName">
        <Input id="materialName" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        <EditedMark material={material} field="name" canReset={canEdit} busy={resetting || pending} onReset={(f) => void resetField(f)} />
      </Field>
      <Field label="Materialnummer" htmlFor="materialNumber">
        <Input id="materialNumber" size="md" maxLength={20} value={materialNumber} onChange={(e) => setMaterialNumber(e.target.value)} />
        <EditedMark material={material} field="materialNumber" canReset={canEdit} busy={resetting || pending} onReset={(f) => void resetField(f)} />
      </Field>
      <Field label="Standard" htmlFor="materialStandard">
        <Input id="materialStandard" maxLength={50} value={standardCode} onChange={(e) => setStandardCode(e.target.value)} />
        <EditedMark material={material} field="standardCode" canReset={canEdit} busy={resetting || pending} onReset={(f) => void resetField(f)} />
      </Field>
      <Field label="Andra beteckningar" htmlFor="materialDesignations">
        {designations.length === 0 && !canEdit ? (
          <span style={{ color: "var(--color-text-muted)" }}>—</span>
        ) : (
          <DesignationsEditor rows={designations} onChange={setDesignations} canEdit={canEdit} />
        )}
        <EditedMark material={material} field="designations" canReset={canEdit} busy={resetting || pending} onReset={(f) => void resetField(f)} />
      </Field>
      <FormHint>
        Samma material i andra länders standarder, till exempel AISI 304 och SS 2333 för X5CrNi18-10. Beteckningarna är ofta bara
        jämförbara, inte identiska — materialintyget avgör. Sökningen och artikelns materialval hittar materialet på alla.
      </FormHint>
      <Field label="Kategori" htmlFor="materialCategory">
        <Input id="materialCategory" maxLength={50} value={category} onChange={(e) => setCategory(e.target.value)} />
        <EditedMark material={material} field="category" canReset={canEdit} busy={resetting || pending} onReset={(f) => void resetField(f)} />
      </Field>
      <Field label="Fysisk densitet (kg/dm³)" htmlFor="physicalDensity">
        <Input id="physicalDensity" type="number" size="sm" min="0" step="any" value={physicalDensity} onChange={(e) => setPhysicalDensity(e.target.value)} />
        <EditedMark material={material} field="physicalDensity" canReset={canEdit} busy={resetting || pending} onReset={(f) => void resetField(f)} />
      </Field>
      <Field label="Handelsdensitet (kg/dm³)" htmlFor="tradeDensity">
        <Input id="tradeDensity" type="number" size="sm" min="0" step="any" value={tradeDensity} onChange={(e) => setTradeDensity(e.target.value)} />
        <EditedMark material={material} field="tradeDensity" canReset={canEdit} busy={resetting || pending} onReset={(f) => void resetField(f)} />
      </Field>
      <FormHint>
        Fysisk densitet är materialets verkliga densitet (artikelvikt ur CAD-volym, frakt, lyft). Handelsdensitet är stålhandelns
        konvention för teoretisk vikt vid prissättning och fakturering per kg (7,85 för kolstål, 8,00 för austenitiskt rostfritt).
        Handelsdensiteten hämtas i ordningen leverantörens, materialets, fysisk densitet.
      </FormHint>
      {material && (
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Checkbox checked={active} onChange={(e) => setActive(e.target.checked)} />
          Aktivt
        </label>
      )}
      {material && material.articleCount > 0 && (
        <FormHint>
          Används på {material.articleCount} {material.articleCount === 1 ? "artikel" : "artiklar"}.
        </FormHint>
      )}
      {freecad && (
        <FormHint>
          Källa: FreeCAD{material?.kindOfMaterial ? ` · Typ: ${material.kindOfMaterial}` : ""}. Fält du ändrar behålls vid nästa
          Hämta från FreeCAD. Återställ bredvid ett ändrat fält hämtar kortets värde igen.
        </FormHint>
      )}
      {/* The card's credit (licenses/FreeCAD-materials.md): the data is used
          under each card's own license, not Nav's. */}
      {material?.freecadCard && (
        <FormHint>
          FreeCAD-kortet {material.freecadCard.file}
          {material.freecadCard.author ? ` av ${material.freecadCard.author}` : ""}, licens {material.freecadCard.license ?? "ej angiven"}{" "}
          —{" "}
          <a href={FREECAD_CREDIT_URL} target="_blank" rel="noopener noreferrer">
            upphovspersoner och licenser
          </a>
          .
        </FormHint>
      )}
      </fieldset>
      <FormActions style={{ justifyContent: material && isAdmin ? "space-between" : "flex-end" }}>
        {material && isAdmin && (
          <Button type="button" variant="danger" disabled={pending} onClick={() => void remove()}>
            Ta bort
          </Button>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>
            {canEdit ? "Avbryt" : "Stäng"}
          </Button>
          {canEdit && (
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Sparar…" : "Spara"}
            </Button>
          )}
        </div>
      </FormActions>

    </Form>
      {material && canSuppliers && (
        <section style={{ marginTop: 16 }}>
          <SectionHeading>Leverantörernas handelsdensitet</SectionHeading>
          <FormError>{supplierError}</FormError>
          {supplierRows.length === 0 ? (
            <FormHint>Ingen leverantör har en egen handelsdensitet för materialet.</FormHint>
          ) : (
            <Table
              columns={[
                { key: "supplier", label: "Leverantör", width: "2fr" },
                { key: "tradeDensity", label: "Handelsdensitet (kg/dm³)", width: "1fr", align: "right" },
                { key: "actions", label: "", width: "auto" },
              ]}
              rows={supplierRows}
              renderCell={(d, key) => {
                if (key === "supplier") return `${d.supplierNumber} · ${d.supplierName}`;
                if (key === "tradeDensity") return formatDensity(d.tradeDensity);
                return (
                  <Button type="button" variant="secondary" onClick={() => void removeSupplierDensity(d.supplierId)}>
                    Ta bort
                  </Button>
                );
              }}
            />
          )}
          <form
            style={{ display: "flex", gap: 8, alignItems: "flex-end", marginTop: 8, flexWrap: "wrap" }}
            onSubmit={(e) => {
              e.preventDefault();
              void addSupplierDensity();
            }}
          >
            <Field label="Leverantör" htmlFor="supplierDensitySupplier">
              <Select id="supplierDensitySupplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">— Välj —</option>
                {free.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.supplierNumber} · {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Handelsdensitet (kg/dm³)" htmlFor="supplierDensityValue">
              <Input
                id="supplierDensityValue"
                type="number"
                size="sm"
                min="0"
                step="any"
                value={supplierDensity}
                onChange={(e) => setSupplierDensity(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="secondary" disabled={!supplierId || supplierDensity.trim() === ""}>
              Lägg till
            </Button>
          </form>
        </section>
      )}
    </>
  );
}

export function MaterialsPageClient({ materials, source, pageSize }: { materials: Paged<Material>; source: string; pageSize: number }) {
  const router = useRouter();
  const list = useListRows(materials, source);
  const sort = useListSort();
  const can = useCan();
  const canEdit = can(["artiklar"]);
  const isAdmin = can(["admin"]);
  const [dialog, setDialog] = useState<{ material: MaterialDetail | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open(row: Material) {
    setError(null);
    try {
      setDialog({ material: await apiFetch<MaterialDetail>(`/api/v1/materials/${row.id}`) });
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte öppna materialet"));
    }
  }

  async function importFreecad() {
    const ok = await confirmDialog(
      "Hämta materialen ur FreeCADs materialbibliotek? Nya material läggs till och befintliga uppdateras, men fält du har ändrat för hand skrivs aldrig över. Datan används under materialkortens egna licenser (LGPL, CC BY och CC BY-SA).",
      { confirmLabel: "Hämta" }
    );
    if (!ok) return;
    setError(null);
    setImporting(true);
    try {
      const result = await apiFetch<FreecadImportResult>("/api/v1/materials/freecad-import", { method: "POST" });
      const kept = result.keptEdited > 0 ? ` ${result.keptEdited} material har ändringar som behölls.` : "";
      notify({
        message: `Hämtat från FreeCAD: ${result.created} nya, ${result.updated} uppdaterade, ${result.unchanged} oförändrade.${kept}`,
        tone: "success",
      });
      router.refresh();
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte hämta från FreeCAD"));
    } finally {
      setImporting(false);
    }
  }

  function done() {
    setDialog(null);
    router.refresh();
  }

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Material</div>
          <div className={shellStyles.meta}>{materials.total.toLocaleString("sv-SE")} material</div>
        </div>
        <div className={shellStyles.topbarActions}>
          <TopbarLink href="/artiklar/register">Artiklar</TopbarLink>
          {canEdit && (
            <Button type="button" variant="secondary" disabled={importing} onClick={() => void importFreecad()}>
              {importing ? "Hämtar…" : "Hämta från FreeCAD"}
            </Button>
          )}
          {canEdit && (
            <Button type="button" variant="primary" onClick={() => setDialog({ material: null })}>
              + Nytt material
            </Button>
          )}
          <HelpLink chapter="artiklar" anchor="material-och-densitet" label="Hjälp om material och densitet" />
        </div>
      </div>

      <ListToolbar placeholder="Sök benämning, materialnummer, beteckning, standard eller kategori…">
        <ListFilterSelect
          param="source"
          allLabel="Alla källor"
          ariaLabel="Filtrera på källa"
          options={[
            { value: "freecad", label: "FreeCAD" },
            { value: "own", label: "Egna" },
          ]}
        />
        <ListToggleFilter param="includeInactive" label="Visa inaktiva" />
      </ListToolbar>

      <FormError>{error}</FormError>

      <Table<Material>
        columns={[
          { key: "name", label: "Benämning", width: "1.6fr", sortKey: "name" },
          { key: "materialNumber", label: "Materialnummer", width: "0.8fr", sortKey: "materialNumber" },
          { key: "standardCode", label: "Standard", width: "0.8fr" },
          { key: "category", label: "Kategori", width: "1fr", sortKey: "category" },
          { key: "physicalDensity", label: "Fysisk densitet (kg/dm³)", width: "0.9fr", align: "right", sortKey: "physicalDensity" },
          { key: "tradeDensity", label: "Handelsdensitet (kg/dm³)", width: "0.9fr", align: "right", sortKey: "tradeDensity" },
          { key: "source", label: "Källa", width: "0.6fr" },
          { key: "suppliers", label: "Leverantörer", width: "0.6fr", align: "right" },
          { key: "articles", label: "Artiklar", width: "0.5fr", align: "right" },
        ]}
        rows={list.rows}
        sort={sort}
        emptyText="Inga material. Använd Hämta från FreeCAD eller lägg till ett eget."
        renderCell={(row, key) => {
          switch (key) {
            case "name":
              return (
                <button
                  type="button"
                  onClick={() => void open(row)}
                  style={{ background: "none", border: "none", padding: 0, font: "inherit", cursor: "pointer", color: "inherit", textAlign: "left" }}
                >
                  <strong>{row.name}</strong>
                  {!row.active && <span style={{ marginLeft: 6, color: "var(--color-text-muted)" }}>(inaktivt)</span>}
                  {row.designations.length > 0 && (
                    <span style={{ display: "block", fontSize: 12, color: "var(--color-text-muted)" }}>{materialDesignationsText(row.designations)}</span>
                  )}
                </button>
              );
            case "materialNumber":
              return row.materialNumber ?? "—";
            case "standardCode":
              return row.standardCode ?? "—";
            case "category":
              return row.category ?? "—";
            case "physicalDensity":
              return density(row.physicalDensity);
            case "tradeDensity":
              return density(row.tradeDensity);
            case "source":
              return row.source === "freecad" ? "FreeCAD" : "Egen";
            case "suppliers":
              return row.supplierCount > 0 ? row.supplierCount : "";
            case "articles":
              return row.articleCount > 0 ? row.articleCount : "";
            default:
              return null;
          }
        }}
      />
      <ListMore list={list} pageSize={pageSize} />

      <Modal open={dialog !== null} onClose={() => setDialog(null)} title={dialog?.material ? "Ändra material" : "Nytt material"}>
        {dialog && <MaterialForm key={dialog.material?.id ?? "new"} material={dialog.material} canEdit={canEdit} isAdmin={isAdmin} onClose={() => setDialog(null)} onSaved={done} />}
      </Modal>
    </>
  );
}
