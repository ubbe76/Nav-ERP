"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArticleOverviewButton } from "./ArticleOverviewButton";
import { Table } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Input, Select } from "../ui/Field";
import { FormError, FormNotice } from "../ui/Form";
import { ListExportLink, ListFilterSelect, ListToolbar, useListNavigation, ListMultiFilter } from "../ui/ListControls";
import { ListMore, useListRows, useListSort } from "../ui/ListRows";
import { ARTICLE_TYPE_FILTER } from "../../lib/statusFilters";
import { useListColumns } from "../ui/ListColumns";
import buttonStyles from "../ui/Button.module.css";
import { NewArticleForm } from "./NewArticleForm";
import { useCan } from "../PermissionsProvider";
import { apiFetch } from "../../lib/api";
import { formatUnitPrice } from "../../lib/format";
import { navigateTo } from "../../lib/tabNavigation";
import { apiErrorMessage } from "../../lib/errorMessages";
import { confirmLeave, useUnsavedGuard } from "../../lib/unsavedGuard";
import { confirmDialog } from "../../lib/confirm";
import { copiedNotice, copyArticles, fetchCopiedCount } from "../../lib/copiedArticles";
import { moveRowHighlight } from "../../lib/listKeyboard";
import { ARTICLE_TYPE_LABELS, type Article, type ArticleGroup, type ArticleType, type Paged, type RegisterEntry } from "../../lib/types";
import shellStyles from "../../components/AppShell.module.css";
import styles from "../../app/artiklar/page.module.css";
import editStyles from "./ArticleRegister.module.css";
import { articleSearchMatchText } from "../../lib/articleSearchMatch";
import { GatedLink } from "../ui/GatedLink";
import { HelpLink } from "../ui/HelpLink";
import { Checkbox } from "../ui/Field";
import { SelectAllCheckbox } from "../ui/SelectAllCheckbox";
import { LabelPrintDialog } from "../stock/LabelPrintDialog";
import { useNewFromQuery } from "../../lib/useNewFromQuery";
import { TopbarLink } from "../ui/TopbarLink";

// The four columns that can be edited in the list; "" stands for "no group".
type EditField = "name" | "type" | "groupId" | "unitId";
type Draft = Partial<Record<EditField, string>>;

type BatchResult =
  | { id: string; ok: true; article: Article }
  | { id: string; ok: false; error: { code: string; message: string } };

function serverValue(article: Article, field: EditField): string {
  return field === "groupId" ? (article.groupId ?? "") : article[field];
}

export function ArticlesPageClient({
  articles,
  groups,
  articleCodes,
  source,
  pageSize,
}: {
  articles: Paged<Article>;
  source: string;
  groups: ArticleGroup[];
  articleCodes: RegisterEntry[];
  pageSize: number;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const canEdit = useCan()(["artiklar"]);
  // + Ny … from a favourite or a hub link (?ny=1).
  useNewFromQuery(() => setModalOpen(true), canEdit);
  const canImport = useCan()(["admin"]);
  // The list is read-only until Redigera is pressed; the mode survives
  // paging and search, and ends with Avsluta redigering or a clean save.
  const [editing, setEditing] = useState(false);
  const editable = canEdit && editing;

  const list = useListRows(articles, source);
  const listRowsRef = useRef(list.rows);
  listRowsRef.current = list.rows;
  const sort = useListSort();
  // Saved inline edits laid over the fetched rows until the server's next
  // page of results (which already has them) replaces them.
  const [patches, setPatches] = useState<Record<string, Partial<Article>>>({});
  const rows = useMemo(() => list.rows.map((r) => (patches[r.id] ? { ...r, ...patches[r.id] } : r)), [list.rows, patches]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [units, setUnits] = useState<RegisterEntry[]>([]);
  const [unitsFailed, setUnitsFailed] = useState(false);
  const tableRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  const { setFilter } = useListNavigation();
  // Kopierat (#28): the user's own list. `copiedView` = ?copied=true (the API's own param, so the CSV export follows it) shows only
  // those articles; the count is fetched on mount and after every action.
  const copiedView = searchParams.get("copied") === "true";
  const [copiedCount, setCopiedCount] = useState<number | null>(null);
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  // Row marked with the arrow keys from the search field (index into rows);
  // Enter opens it. null = none marked, Enter then just searches.
  const [highlighted, setHighlighted] = useState<number | null>(null);
  // Rows ticked for Skriv ut etiketter; cleared with every new page of results.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [labelsOpen, setLabelsOpen] = useState(false);
  const selectedIds = rows.filter((r) => selected.has(r.id)).map((r) => r.id);
  const allSelected = rows.length > 0 && selectedIds.length === rows.length;

  // A new page of results (paging, search, filter — all guarded when drafts
  // exist) replaces the rows and starts clean.
  useEffect(() => {
    setPatches({});
    // A refresh (router.refresh after a Kopierat action, say) keeps unsaved
    // drafts for rows still shown — the scrolled-to rows too (useListRows
    // fetches them again); the rest start clean.
    const ids = new Set(listRowsRef.current.map((r) => r.id));
    setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id))));
    setRowErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => ids.has(id))));
    setSaveError(null);
    setHighlighted(null);
    setSelected(new Set());
  }, [articles]);

  // Redigera hands the keys to the cells — drop any marked row.
  useEffect(() => {
    if (editable) setHighlighted(null);
  }, [editable]);

  // Keep the marked row in view while walking a long list.
  useEffect(() => {
    if (highlighted === null) return;
    tableRef.current
      ?.querySelector<HTMLElement>('[data-highlighted] > *')
      ?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);

  // Search field keys (read-only mode only — in Redigera, Enter/Esc belong
  // to the cells): the arrows walk the result rows, Enter on a marked row
  // opens the article card, Esc unmarks, anything typed starts over.
  function onSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (editable) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setHighlighted((current) => moveRowHighlight(current, e.key as "ArrowDown" | "ArrowUp", rows.length));
    } else if (e.key === "Enter") {
      const article = highlighted === null ? undefined : rows[highlighted];
      if (!article) return;
      e.preventDefault();
      // A tab leaves the list (and anything unsaved on it) open; only a real
      // navigation asks first.
      navigateTo(`/artiklar/${article.id}`, article.articleNumber, (href) => {
        void confirmLeave().then((leave) => leave && router.push(href));
      });
    } else if (e.key === "Escape") {
      if (highlighted === null) return;
      // Unmark only — the browser would otherwise also clear the search.
      e.preventDefault();
      setHighlighted(null);
    } else if (e.key.length === 1 || e.key === "Backspace" || e.key === "Delete") {
      setHighlighted(null);
    }
  }

  useEffect(() => {
    if (!editable) return;
    apiFetch<RegisterEntry[]>("/api/v1/units")
      .then((u) => {
        setUnits(u);
        setUnitsFailed(false);
      })
      .catch(() => {
        setUnits([]);
        setUnitsFailed(true);
      });
  }, [editable]);

  useEffect(() => {
    fetchCopiedCount()
      .then(setCopiedCount)
      .catch(() => setCopiedCount(null));
  }, []);

  // The register's current search and filters, as the list sends them to the
  // API (the same keys listApiQuery passes) — "Kopiera alla träffar" resolves
  // them on the server.
  function currentQuery() {
    const query: Record<string, string> = {};
    for (const key of ["search", "type", "groupId", "articleCodeId", "abcClass", "stockControl"]) {
      const value = searchParams.get(key);
      if (value) query[key] = value;
    }
    return query;
  }

  async function copyFrom(source: Parameters<typeof copyArticles>[0]) {
    setCopyBusy(true);
    setCopyNotice(null);
    setCopyError(null);
    try {
      const result = await copyArticles(source);
      if (result) {
        setCopiedCount(result.count);
        setCopyNotice(copiedNotice(result.count));
        // In the Kopierat view the list itself changed (Ersätt) — refresh the
        // rows, as Ta bort ur Kopierat and Töm Kopierat do.
        if (copiedView) {
          setSelected(new Set());
          router.refresh();
        }
      }
    } catch (err) {
      setCopyError(apiErrorMessage(err, "Kunde inte kopiera artiklarna"));
    } finally {
      setCopyBusy(false);
    }
  }

  async function removeFromCopied() {
    setCopyBusy(true);
    setCopyNotice(null);
    setCopyError(null);
    try {
      const { count } = await apiFetch<{ count: number }>("/api/v1/articles/copied/remove", {
        method: "POST",
        body: JSON.stringify({ articleIds: selectedIds }),
      });
      setCopiedCount(count);
      setCopyNotice(copiedNotice(count));
      router.refresh();
    } catch (err) {
      setCopyError(apiErrorMessage(err, "Kunde inte ta bort artiklarna ur Kopierat"));
    } finally {
      setCopyBusy(false);
    }
  }

  async function clearCopied() {
    if (!(await confirmDialog("Töm Kopierat? Alla kopierade artiklar tas bort ur listan.", { confirmLabel: "Töm Kopierat", danger: true }))) return;
    setCopyBusy(true);
    setCopyNotice(null);
    setCopyError(null);
    try {
      await apiFetch("/api/v1/articles/copied", { method: "DELETE" });
      setCopiedCount(0);
      setCopyNotice("Kopierat är tömt.");
      router.refresh();
    } catch (err) {
      setCopyError(apiErrorMessage(err, "Kunde inte tömma Kopierat"));
    } finally {
      setCopyBusy(false);
    }
  }

  const draftCount = Object.keys(drafts).length;

  // List navigation, in-app links and tab close all ask before dropping drafts.
  useUnsavedGuard(draftCount > 0);

  function setField(article: Article, field: EditField, value: string) {
    setRowErrors((prev) => {
      if (!(article.id in prev)) return prev;
      const { [article.id]: _gone, ...rest } = prev;
      return rest;
    });
    setDrafts((prev) => {
      const next = { ...prev };
      const draft = { ...(next[article.id] ?? {}) };
      if (value === serverValue(article, field)) delete draft[field];
      else draft[field] = value;
      if (Object.keys(draft).length === 0) delete next[article.id];
      else next[article.id] = draft;
      return next;
    });
  }

  function current(article: Article, field: EditField): string {
    return drafts[article.id]?.[field] ?? serverValue(article, field);
  }

  function discardAll() {
    setDrafts({});
    setRowErrors({});
    setSaveError(null);
  }

  async function stopEditing() {
    if (!(await confirmLeave())) return;
    discardAll();
    setEditing(false);
  }

  async function save() {
    setSaving(true);
    setSaveError(null);
    // An emptied Benämning is refused here, row by row, instead of letting
    // the server reject the whole request.
    const emptyNames: Record<string, string> = {};
    const sendable = Object.entries(drafts).filter(([id, draft]) => {
      if (draft.name !== undefined && draft.name.trim() === "") {
        emptyNames[id] = "Benämning måste anges";
        return false;
      }
      return true;
    });
    if (sendable.length === 0) {
      setRowErrors(emptyNames);
      setSaving(false);
      return;
    }
    const payload = {
      rows: sendable.map(([id, draft]) => ({
        id,
        ...(draft.name !== undefined && { name: draft.name }),
        ...(draft.type !== undefined && { type: draft.type }),
        ...(draft.groupId !== undefined && { groupId: draft.groupId === "" ? null : draft.groupId }),
        ...(draft.unitId !== undefined && { unitId: draft.unitId }),
      })),
    };
    try {
      const { results } = await apiFetch<{ results: BatchResult[] }>("/api/v1/articles/batch", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      const saved = new Map<string, Article>();
      const errors: Record<string, string> = {};
      for (const r of results) {
        if (r.ok) saved.set(r.id, r.article);
        else errors[r.id] = apiErrorMessage(r.error, r.error.message);
      }
      setPatches((prev) => {
        const next = { ...prev };
        for (const [id, a] of saved) {
          next[id] = { name: a.name, type: a.type, groupId: a.groupId, groupName: a.groupName, unit: a.unit, unitId: a.unitId, updatedAt: a.updatedAt };
        }
        return next;
      });
      setDrafts((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !saved.has(id))));
      setRowErrors({ ...emptyNames, ...errors });
      // Everything saved: back to the read-only list. A refused row keeps
      // the mode so it can be corrected.
      if (Object.keys(errors).length === 0 && Object.keys(emptyNames).length === 0) setEditing(false);
    } catch (err) {
      setSaveError(apiErrorMessage(err, "Kunde inte spara ändringarna"));
    } finally {
      setSaving(false);
    }
  }

  // Enter jumps to the same column on the next row, Esc reverts the cell.
  function onCellKeyDown(e: KeyboardEvent<HTMLElement>, article: Article, field: EditField, index: number) {
    if (e.key === "Escape") {
      e.preventDefault();
      setField(article, field, serverValue(article, field));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const next = tableRef.current?.querySelector<HTMLElement>(`[data-inline="${field}-${index + 1}"]`);
      next?.focus();
    }
  }

  const unitOptions = useMemo(() => units.slice().sort((a, b) => a.code.localeCompare(b.code, "sv")), [units]);

  const view = useListColumns([
    {
      key: "select",
      label: "Välj",
      width: "24px",
      header: (
        <SelectAllCheckbox
          checked={allSelected}
          indeterminate={selectedIds.length > 0 && !allSelected}
          ariaLabel="Markera alla artiklar på sidan"
          onChange={(on) => setSelected(on ? new Set(rows.map((r) => r.id)) : new Set())}
        />
      ),
    },
    { key: "articleNumber", label: "Artikelnummer", width: "160px", sortKey: "articleNumber" },
    { key: "name", label: "Benämning", width: "minmax(200px, 1fr)", sortKey: "name" },
    { key: "type", label: "Typ", width: editable ? "170px" : "160px", sortKey: "type" },
    { key: "abcClass", label: "ABC", width: "60px" },
    { key: "groupName", label: "Varugrupp", width: editable ? "190px" : "140px", sortKey: "groupName" },
    { key: "articleCodeName", label: "Artikelkod", width: "140px", sortKey: "articleCodeName" },
    { key: "unit", label: "Standardenhet", width: editable ? "140px" : "130px", sortKey: "unit" },
    { key: "standardCost", label: "Standardkostnad", width: "160px", align: "right" as const },
    { key: "active", label: "Status", width: "120px", sortKey: "active" },
  ]);

  return (
    <>
      <div className={shellStyles.topbar}>
        <div>
          <div className={shellStyles.title}>Artiklar</div>
          <div className={shellStyles.meta}>{articles.total.toLocaleString("sv-SE")} artiklar</div>
        </div>
        <div className={shellStyles.topbarActions}>
          <TopbarLink href="/varugrupper">Varugrupper</TopbarLink>
          {selectedIds.length > 0 && (
            <Button type="button" variant="secondary" onClick={() => setLabelsOpen(true)}>
              Skriv ut etiketter ({selectedIds.length})
            </Button>
          )}
          {selectedIds.length > 0 && (
            <Button type="button" variant="secondary" disabled={copyBusy} onClick={() => void copyFrom({ articleIds: selectedIds })}>
              Kopiera ({selectedIds.length})
            </Button>
          )}
          {!copiedView && articles.total > 0 && (
            <Button type="button" variant="secondary" disabled={copyBusy} onClick={() => void copyFrom({ query: currentQuery() })}>
              Kopiera alla träffar ({articles.total.toLocaleString("sv-SE")})
            </Button>
          )}
          {copiedView && selectedIds.length > 0 && (
            <Button type="button" variant="secondary" disabled={copyBusy} onClick={() => void removeFromCopied()}>
              Ta bort ur Kopierat ({selectedIds.length})
            </Button>
          )}
          {copiedView && articles.total > 0 && (
            <GatedLink href="/artiklar/forkalkylera?urval=kopierat" className={`${buttonStyles.button} ${buttonStyles.secondary}`}>
              Förkalkylera Kopierat
            </GatedLink>
          )}
          {copiedView && (
            <GatedLink href="/artiklar/kopierat" className={`${buttonStyles.button} ${buttonStyles.ghost}`}>
              Visa Kopierat
            </GatedLink>
          )}
          {copiedView && articles.total > 0 && (
            <Button type="button" variant="ghost" disabled={copyBusy} onClick={() => void clearCopied()}>
              Töm Kopierat
            </Button>
          )}
          {canImport && (
            <Link href="/artiklar/import" className={`${buttonStyles.button} ${buttonStyles.ghost}`}>
              Importera
            </Link>
          )}
          {canEdit &&
            (editing ? (
              <Button type="button" variant="secondary" onClick={stopEditing} disabled={saving}>
                Avsluta redigering
              </Button>
            ) : (
              <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
                Redigera
              </Button>
            ))}
          <Button type="button" variant="primary" onClick={() => void confirmLeave().then((leave) => leave && setModalOpen(true))}>
            + Ny artikel
          </Button>
          <HelpLink chapter="artiklar" anchor="artikelregistret" label="Hjälp om artikelregistret" />
        </div>
      </div>

      <ListToolbar placeholder="Sök artikelnummer eller benämning…" onSearchKeyDown={onSearchKeyDown}>
        <ListMultiFilter filter={ARTICLE_TYPE_FILTER} allLabel="Alla typer" ariaLabel="Filtrera på artikeltyp" />
        <ListFilterSelect
          param="groupId"
          allLabel="Alla varugrupper"
          ariaLabel="Filtrera på varugrupp"
          options={groups.map((g) => ({ value: g.id, label: `${g.code} · ${g.name}` }))}
        />
        <ListFilterSelect
          param="articleCodeId"
          allLabel="Alla artikelkoder"
          ariaLabel="Filtrera på artikelkod"
          options={articleCodes.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` }))}
        />
        <ListFilterSelect
          param="abcClass"
          allLabel="Alla ABC-klasser"
          ariaLabel="Filtrera på ABC-klass"
          options={[
            { value: "A", label: "ABC-klass A" },
            { value: "B", label: "ABC-klass B" },
            { value: "C", label: "ABC-klass C" },
          ]}
        />
        <ListFilterSelect
          param="stockControl"
          allLabel="Alla styrningar"
          ariaLabel="Filtrera på styrning"
          options={[
            { value: "order", label: "Orderstyrd" },
            { value: "stock", label: "Lagerstyrd" },
            // The orderstyrda whose Säkerhetslager/Beställningspunkt the
            // behovsberäkning does not plan with (Styrning decides).
            { value: "order_with_levels", label: "Orderstyrd med säkerhetslager/beställningspunkt" },
          ]}
        />
        <label style={{ display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
          <Checkbox
            checked={copiedView}
            onChange={(e) => void setFilter("copied", e.target.checked ? "true" : null)}
            aria-label="Visa bara Kopierat"
          />
          Kopierat{copiedCount !== null ? ` (${copiedCount.toLocaleString("sv-SE")})` : ""}
        </label>
        <ListExportLink endpoint="/api/v1/articles/csv" />
        {view.chooser}
      </ListToolbar>

      <FormError>{copyError}</FormError>
      {copyNotice && <FormNotice>{copyNotice}</FormNotice>}

      {editable && unitsFailed && <FormNotice>Kunde inte hämta enheter — standardenhet kan inte ändras</FormNotice>}

      <div ref={tableRef}>
        <Table<Article>
          columns={view.columns}
          onColumnResize={view.onColumnResize}
          {...view.reorder}
          rows={rows}
          sort={sort}
          highlightedRowId={highlighted === null ? null : rows[highlighted]?.id ?? null}
          emptyText={copiedView && copiedCount === 0 ? "Kopierat är tomt" : "Inga artiklar matchar sökningen"}
          renderCell={(article, key) => {
            const cell = ((): ReactNode => {
            const index = rows.indexOf(article);
            const marked = (field: EditField) => drafts[article.id]?.[field] !== undefined;
            switch (key) {
              case "select":
                return (
                  <Checkbox
                    checked={selected.has(article.id)}
                    onChange={(e) =>
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(article.id);
                        else next.delete(article.id);
                        return next;
                      })
                    }
                    aria-label={`Markera ${article.articleNumber}`}
                  />
                );
              case "articleNumber":
                return (
                  <>
                    <Link href={`/artiklar/${article.id}`} className={styles.rowLink}>
                      {article.articleNumber}
                    </Link>
                    <ArticleOverviewButton articleId={article.id} articleNumber={article.articleNumber} />
                  </>
                );
              case "name":
                if (!editable) {
                  // A hit on a supplier's or customer's article number says which.
                  if (!article.searchMatch) return article.name;
                  return (
                    <>
                      {article.name}
                      <span className={editStyles.searchMatch}>{articleSearchMatchText(article.searchMatch)}</span>
                    </>
                  );
                }
                return (
                  <div className={editStyles.nameCell}>
                    <div className={editStyles.control} data-draft={marked("name")}>
                      <Input
                        disabled={saving}
                        value={current(article, "name")}
                        maxLength={255}
                        aria-label={`Benämning för ${article.articleNumber}`}
                        data-inline={`name-${index}`}
                        onChange={(e) => setField(article, "name", e.target.value)}
                        onKeyDown={(e) => onCellKeyDown(e, article, "name", index)}
                      />
                    </div>
                    <FormError>{rowErrors[article.id]}</FormError>
                  </div>
                );
              case "type":
                if (!editable) return `${ARTICLE_TYPE_LABELS[article.type]}${article.isPhantom ? " · Fantom" : ""}`;
                return (
                  <div className={editStyles.control} data-draft={marked("type")}>
                    <Select
                      disabled={saving}
                      value={current(article, "type")}
                      aria-label={`Typ för ${article.articleNumber}`}
                      data-inline={`type-${index}`}
                      onChange={(e) => setField(article, "type", e.target.value as ArticleType)}
                      onKeyDown={(e) => onCellKeyDown(e, article, "type", index)}
                    >
                      {Object.entries(ARTICLE_TYPE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                    {article.isPhantom && <span className={editStyles.phantom}>Fantom</span>}
                  </div>
                );
              case "groupName":
                if (!editable) return article.groupName ?? "–";
                return (
                  <div className={editStyles.control} data-draft={marked("groupId")}>
                    <Select
                      disabled={saving}
                      value={current(article, "groupId")}
                      aria-label={`Varugrupp för ${article.articleNumber}`}
                      data-inline={`groupId-${index}`}
                      onChange={(e) => setField(article, "groupId", e.target.value)}
                      onKeyDown={(e) => onCellKeyDown(e, article, "groupId", index)}
                    >
                      <option value="">— Ingen —</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.code} · {g.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                );
              case "articleCodeName":
                return article.articleCodeName ?? "–";
              case "unit":
                if (!editable) return article.unit;
                return (
                  <div className={editStyles.control} data-draft={marked("unitId")}>
                    <Select
                      disabled={saving || unitsFailed}
                      value={current(article, "unitId")}
                      aria-label={`Standardenhet för ${article.articleNumber}`}
                      data-inline={`unitId-${index}`}
                      onChange={(e) => setField(article, "unitId", e.target.value)}
                      onKeyDown={(e) => onCellKeyDown(e, article, "unitId", index)}
                    >
                      {/* The register may not be loaded yet: keep the saved unit selectable. */}
                      {!unitOptions.some((u) => u.id === article.unitId) && <option value={article.unitId}>{article.unit}</option>}
                      {unitOptions.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code}
                        </option>
                      ))}
                    </Select>
                  </div>
                );
              case "abcClass":
                return article.abcClass ?? "–";
              case "standardCost":
                return article.standardCost ? `${formatUnitPrice(article.standardCost)} kr` : "–";
              case "active":
                return article.active ? (
                  <StatusPill status="running" label="Aktiv" compact />
                ) : (
                  <StatusPill status="draft" label="Inaktiv" compact />
                );
              default:
                return null;
            }
            })();
            // A refused row's error normally sits under Benämning; with that
            // column hidden it goes under the row's first visible cell.
            const nameShown = view.columns.some((c) => c.key === "name");
            const firstKey = view.columns.find((c) => c.key !== "select")?.key;
            if (editable && !nameShown && key === firstKey && rowErrors[article.id]) {
              return (
                <div>
                  {cell}
                  <FormError>{rowErrors[article.id]}</FormError>
                </div>
              );
            }
            return cell;
          }}
        />
      </div>

      <ListMore list={list} pageSize={pageSize} />

      {editable && draftCount > 0 && (
        <div className={editStyles.bar} role="region" aria-label="Osparade ändringar">
          <span className={editStyles.barCount}>
            {draftCount} {draftCount === 1 ? "rad ändrad" : "rader ändrade"}
          </span>
          {saveError && <FormError inline>{saveError}</FormError>}
          <Button type="button" variant="ghost" onClick={discardAll} disabled={saving}>
            Ångra
          </Button>
          <Button type="button" variant="primary" onClick={save} disabled={saving}>
            {saving ? "Sparar…" : "Spara ändringar"}
          </Button>
        </div>
      )}

      <LabelPrintDialog
        open={labelsOpen}
        onClose={() => setLabelsOpen(false)}
        endpoint="/api/v1/articles/labels"
        idsKey="articleIds"
        ids={selectedIds}
        title="Skriv ut artikeletiketter"
      />

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Ny artikel">
        <NewArticleForm groups={groups} />
      </Modal>
    </>
  );
}
