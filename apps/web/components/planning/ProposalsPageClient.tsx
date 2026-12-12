"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { mergeUntouched, reconcileWithRecomputed } from "../../lib/rowStateMerge";
import { GatedLink } from "../ui/GatedLink";
import { ArticleOverviewButton } from "../articles/ArticleOverviewButton";
import { useOverview } from "../overview/OverviewProvider";
import { OverviewWindowButton } from "../overview/OverviewWindowButton";
import { typedQuantities } from "../../lib/articleOverviewPlanned";
import { useRouter, useSearchParams } from "next/navigation";
import { Table } from "../ui/Table";
import { StatusPill } from "../ui/StatusPill";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Checkbox, Input } from "../ui/Field";
import { SelectAllCheckbox } from "../ui/SelectAllCheckbox";
import { ListExportLink, ListFilterSelect, ListToggleFilter, ListToolbar, Pagination } from "../ui/ListControls";
import { useListColumns } from "../ui/ListColumns";
import { FormActions, FormError, FormHint, FormNotice } from "../ui/Form";
import { apiFetch } from "../../lib/api";
import { fetchPurchaseOrderRecipientAndLanguage } from "../../lib/mail";
import type { DocumentLanguage } from "../../lib/documentLanguage";
import { createLegoInquiries, type LegoInquiryResult } from "../../lib/legoInquiries";
import { copiedNotice, copyArticles } from "../../lib/copiedArticles";
import { apiErrorMessage } from "../../lib/errorMessages";
import { stashReleaseWarnings } from "../../lib/releaseWarnings";
import { useUnsavedGuard } from "../../lib/unsavedGuard";
import { SendEmailModal } from "../mail/MailSection";
import { useCan } from "../PermissionsProvider";
import { PdfActions } from "../documents/PdfActions";
import { SupplierCheckboxList } from "../purchase/SupplierCheckboxList";
import { CreatedInquiriesPanel } from "../purchase/CreatedInquiriesPanel";
import { listApiQuery } from "../../lib/listQuery";
import { pendingManufactureText } from "../../lib/proposals";
import { isoWeekNumber } from "../../lib/deliveryTimeCheck";
import {
  INQUIRY_STATUS_PILL,
  type ArticleGroup,
  type CreatedInquiry,
  type LegoInquiryRowInput,
  type Paged,
  type PlanningOrderProposal,
  type PlanningOrdersResult,
  type RequirementProposal,
  type RequirementRow,
  type Supplier,
} from "../../lib/types";
import styles from "./ProposalsPage.module.css";
import { SectionHeading } from "../ui/SectionHeading";

// Inköpsförslag och Tillverkningsförslag (2026-12-12) are this one page on
// the one calculation: `area` picks the rows (GET /planning/requirements
// ?area=), so the type filter is gone — the routine is the type. Service
// articles are never in the calculation (never stocked).
export type ProposalsArea = "purchase" | "manufacture";

// Artikel/lego-filtret (proposalKind === "subcontract") har ingen
// motsvarighet i API:ets querySchema — lego-rader sorteras redan sist i
// listan, så ett rent sidvist filter skulle bara dölja dem på sidor
// användaren aldrig når. Se fetch-effekten nedan för hur filtret hanteras.
// Senast-filtret and the sort order are server-side (?latest=&sort=): the
// filter trims each article's proposals to those whose senaste datum falls
// within the horizon (passerat is included in all of them).
const LATEST_OPTIONS = [
  { value: "late", label: "Senast: Passerat" },
  { value: "this_week", label: "Senast: Denna vecka" },
  { value: "next_week", label: "Senast: Nästa vecka" },
  { value: "four_weeks", label: "Senast: Fyra veckor" },
];
const SORT_OPTIONS = [{ value: "latest", label: "Sortering: Senaste datum" }];

// Inköpsförslag only: bought articles or the lego operations.
const KIND_OPTIONS = [
  { value: "article", label: "Köp" },
  { value: "lego", label: "Lego" },
];

// One table line. An article with several proposals (one per behovsvecka)
// becomes a header line (the article's own saldo/behov/tillgång, no proposal)
// followed by one line per proposal; everything else is a single line.
// Selection and edited quantities are keyed on the proposal key (`id`).
interface DisplayRow extends RequirementRow {
  id: string;
  proposal: RequirementProposal | null;
  // Shows the article cells (false on the per-proposal lines under a header).
  head: boolean;
  // A header line of a multi-proposal article: carries no proposal of its own.
  header: boolean;
}

// Fallback key for a row without proposals (Visa alla artiklar). Lego rows are
// keyed per MO OPERATION and configured rows per sales-order row.
function rowKey(row: RequirementRow): string {
  return row.moOperationId ?? row.salesOrderRowId ?? row.articleId;
}

function toLines(r: RequirementRow): DisplayRow[] {
  if (r.proposals.length > 1) {
    return [
      { ...r, id: `${rowKey(r)}:head`, proposal: null, head: true, header: true },
      ...r.proposals.map((p) => ({ ...r, id: p.key, proposal: p, head: false, header: false })),
    ];
  }
  const p = r.proposals[0] ?? null;
  return [{ ...r, id: p?.key ?? rowKey(r), proposal: p, head: true, header: false }];
}

// "beställ" for purchase/lego, "starta" for manufacture/configured.
function latestVerb(kind: RequirementRow["proposalKind"]): string {
  return kind === "purchase" || kind === "subcontract" ? "beställ" : "starta";
}

function needDateText(p: RequirementProposal): string {
  if (p.reason === "reorder_point") return "Beställningspunkt";
  // The refill of a pool below Säkerhetslager — today, never Passerat.
  if (p.reason === "safety_stock") return "Säkerhetslager";
  // Prognos (#10): a proposal of forecast demand only — never Passerat.
  if (p.reason === "forecast") return p.needDate ? `Prognos ${p.needDate}` : "Prognos";
  if (p.reason === "undated") return "Saknar datum";
  return p.needDate ?? "—";
}

// Selection/quantity state lives per row key, independent of which page is
// currently fetched — a selection made on one page must survive navigating
// to another (and be included in the submit). The proposal-relevant fields
// (kind, article, supplier, operation) are snapshotted here too so
// confirmCreate/summary never need to look the row back up in the
// currently-loaded page.
interface RowState {
  selected: boolean;
  quantity: string;
  kind: "purchase" | "manufacture" | "subcontract" | "configured";
  salesOrderRowId: string | null;
  articleId: string;
  articleNumber: string;
  supplierId: string | null;
  supplierName: string | null;
  moOperationId: string | null;
  // Lego-only display fields, snapshotted here for the same reason as the
  // rest of the state — the "Skapa förfrågan" modal lists selected rows
  // without looking them back up in the currently-loaded page.
  moOrderNumber: string | null;
  moOperationLabel: string | null;
  unitCode: string | null;
  // The proposal's behovsdatum and reason, sent on Skapa ordrar (null =
  // omitted; a reorder-point proposal is never reported late).
  needDate: string | null;
  reason: RequirementProposal["reason"] | null;
  // The proposal's key, sent on Skapa ordrar so the server can refuse a
  // proposal that orders made since (another tab, a repeated click) cover.
  proposalKey: string | null;
  // Set once the user changes the selection or the quantity — a touched row
  // keeps its state across refetches, an untouched one follows the server.
  touched: boolean;
}

// A purchase/lego proposal with no supplier can't be ordered, and neither can
// a row without a proposed quantity. Shared by makeRowState, the per-row
// checkbox and the select-all header so all three agree on what "selectable"
// means.
function isSelectable(row: DisplayRow): boolean {
  const quantity = row.proposal?.quantity ?? 0;
  // An invalid configuration can't be manufactured (the server refuses it anyway).
  if (row.proposalKind === "configured") return quantity > 0 && !row.configurationError;
  const needsSupplier = row.proposalKind === "purchase" || row.proposalKind === "subcontract";
  return quantity > 0 && !(needsSupplier && !row.primarySupplier);
}

// A touched state after a recomputation: the user's selection and quantity
// on top of the new proposal (its behovsdatum, reason, supplier) — and no
// longer selected when the new proposal can't be ordered.
function keepChoice(old: RowState, rebuilt: RowState): RowState {
  return { ...rebuilt, selected: old.selected && rebuilt.selected, quantity: old.quantity, touched: true };
}

// The server-side filters of the list — Alla/Artiklar/Lego (`kind`) too,
// filtered before paging so the lego rows (sorted last) are never cut off.
const SERVER_FILTER_KEYS = ["area", "groupId", "showAll", "latest", "sort", "kind"];

// Every line of the current filter, page by page (the list schema's max is
// 1000) — the server's cache was just recomputed, so these read it.
async function fetchAllLines(sp: Record<string, string>): Promise<DisplayRow[]> {
  const lines: DisplayRow[] = [];
  for (let offset = 0; ; offset += 1000) {
    const params = new URLSearchParams();
    if (sp.search) params.set("search", sp.search);
    for (const key of SERVER_FILTER_KEYS) if (sp[key]) params.set(key, sp[key]);
    params.set("limit", "1000");
    params.set("offset", String(offset));
    const res = await apiFetch<Paged<RequirementRow>>(`/api/v1/planning/requirements?${params.toString()}`);
    lines.push(...res.rows.flatMap(toLines).filter((l) => !l.header));
    if (res.rows.length === 0 || offset + res.rows.length >= res.total) return lines;
  }
}

// Preselected when there's actually a proposal; an unselectable row starts
// unchecked and disabled.
function makeRowState(row: DisplayRow): RowState {
  return {
    selected: isSelectable(row),
    quantity: String(row.proposal?.quantity ?? 0),
    // Only meaningful when selected (selected requires proposalQuantity > 0,
    // which the API only sets alongside a non-null proposalKind) — the
    // fallback here just keeps the type non-nullable for disabled rows.
    kind: row.proposalKind ?? "purchase",
    salesOrderRowId: row.salesOrderRowId ?? null,
    articleId: row.articleId,
    articleNumber: row.articleNumber,
    supplierId: row.primarySupplier?.supplierId ?? null,
    supplierName: row.primarySupplier?.supplierName ?? null,
    moOperationId: row.moOperationId ?? null,
    moOrderNumber: row.moOrderNumber ?? null,
    moOperationLabel: row.moOperationLabel ?? null,
    unitCode: row.unitCode,
    needDate: row.proposal?.needDate ?? null,
    reason: row.proposal?.reason ?? null,
    proposalKey: row.proposal?.key ?? null,
    touched: false,
  };
}

export function ProposalsPageClient({ pageSize, area }: { pageSize: number; area: ProposalsArea }) {
  // Inquiries and purchase-order mail are Inköp writes (purchase module).
  const canInkop = useCan()(["inkop"]);
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryKey = searchParams.toString();

  const [groups, setGroups] = useState<ArticleGroup[]>([]);
  const [data, setData] = useState<Paged<RequirementRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Keyed by articleId, merged (never wholesale replaced) across refetches —
  // see the fetch effect below — so selections/edits survive pagination and
  // filter changes, while untouched rows follow the recomputed proposals.
  // Only a successful order creation clears it, since the proposals
  // themselves changed at that point.
  const [rowStates, setRowStates] = useState<Record<string, RowState>>({});
  // Hand-made choices (an edited quantity, a picked row — often across
  // several pages) are lost on a click away, e.g. the article link: ask
  // first. A deselected row is nothing to lose.
  // Paging and filtering keep them (this component stays mounted), so only
  // leaving the page asks.
  useUnsavedGuard(
    Object.values(rowStates).some((state) => state.touched && state.selected),
    { survivesListNavigation: true }
  );
  const [reloadKey, setReloadKey] = useState(0);
  // The server caches the computed behovsberäkning for a minute (paging,
  // search and filters read the cache). A reload we trigger ourselves —
  // Uppdatera, or after creating orders/inquiries — must bypass it, so it
  // sets this before bumping reloadKey and the next fetch sends refresh=true.
  const forceRefresh = useRef(false);
  const lastFilterKey = useRef<string | null>(null);
  // The computedAt of the last answer: a new one means the server recomputed.
  const lastComputedAt = useRef<string | null>(null);
  // The saved states as of the last render, for the fetch effect (it must
  // know, before its extra fetch, whether a choice lies on another page).
  const rowStatesRef = useRef<Record<string, RowState>>({});
  const [computedAt, setComputedAt] = useState<string | null>(null);
  const reload = () => {
    forceRefresh.current = true;
    setReloadKey((k) => k + 1);
  };

  const [modalOpen, setModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<PlanningOrdersResult | null>(null);
  // "Maila" on a created purchase order: the picked order, and the recipient
  // resolved from its supplier (null while that lookup is in flight, so the
  // dialog opens with the address already filled in rather than blank).
  const [mailTarget, setMailTarget] = useState<PlanningOrdersResult["purchaseOrders"][number] | null>(null);
  const [mailTo, setMailTo] = useState<string | null>(null);
  // Dokument på engelska (#7): the supplier's language steers the mail defaults.
  const [mailLanguage, setMailLanguage] = useState<DocumentLanguage>("sv");
  const [sentOrderIds, setSentOrderIds] = useState<string[]>([]);

  // "Skapa förfrågan": a legoförfrågan requests quotes from one or more
  // suppliers for the selected lego rows — separate from "Skapa ordrar",
  // which always books to the operation's own primary supplier.
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  // Kopierat (#28): the distinct articles of the selected rows.
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [legoModalOpen, setLegoModalOpen] = useState(false);
  const [legoSupplierIds, setLegoSupplierIds] = useState<string[]>([]);
  const [legoSubmitting, setLegoSubmitting] = useState(false);
  const [legoSubmitError, setLegoSubmitError] = useState<string | null>(null);
  const [inquiryResult, setInquiryResult] = useState<LegoInquiryResult | null>(null);

  // The Uppdatera button is a new run (user's choice 2026-11-24: "börja om
  // helt", as if the routine were reopened — its tab otherwise keeps the
  // last run's cards). The created orders/inquiries and the copy notice go;
  // the choices still follow the merge in the fetch effect. The automatic
  // reload after Skapa ordrar/förfrågan calls reload() and keeps the cards,
  // so the new orders can still be mailed and printed.
  const startOver = () => {
    setResult(null);
    setSentOrderIds([]);
    setInquiryResult(null);
    setCopyNotice(null);
    setCopyError(null);
    reload();
  };

  useEffect(() => {
    if (!mailTarget) return;
    let cancelled = false;
    setMailTo(null);
    fetchPurchaseOrderRecipientAndLanguage(mailTarget.id).then(({ to, language }) => {
      if (!cancelled) {
        setMailTo(to);
        setMailLanguage(language);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mailTarget]);

  useEffect(() => {
    apiFetch<ArticleGroup[]>("/api/v1/article-groups").then(setGroups).catch(() => setGroups([]));
  }, []);

  useEffect(() => {
    apiFetch<Paged<Supplier>>("/api/v1/suppliers?limit=1000")
      .then((res) => setSuppliers(res.rows))
      .catch(() => setSuppliers([]));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    // The routine's area rides with every read (never from the address).
    const sp = { ...Object.fromEntries(searchParams.entries()), area };
    const query = listApiQuery(sp, SERVER_FILTER_KEYS, pageSize);

    const refreshing = forceRefresh.current;
    const refresh = refreshing ? "&refresh=true" : "";
    forceRefresh.current = false;
    // A new filter, sort or search starts the selection over (only the
    // page number keeps it): otherwise proposals preselected in the full
    // list stay selected out of sight under Senast: Passerat and Skapa
    // ordrar would create them too.
    const filterParams = new URLSearchParams(queryKey);
    filterParams.delete("page");
    const filterKey = filterParams.toString();
    const filterChanged = lastFilterKey.current !== filterKey;
    lastFilterKey.current = filterKey;

    const load = async () => {
      const res = await apiFetch<Paged<RequirementRow> & { computedAt: string }>(
        `/api/v1/planning/requirements${query}${refresh}`
      );
      if (cancelled) return;
      setComputedAt(res.computedAt);
      const recomputed = lastComputedAt.current !== null && lastComputedAt.current !== res.computedAt;
      lastComputedAt.current = res.computedAt;
      const paged: Paged<RequirementRow> = res;
      setData(paged);
      const lines = paged.rows.flatMap(toLines).filter((l) => !l.header);
      // After a recomputation (Uppdatera, or the server's minute-cache ran
      // out) every saved state is checked against the new result: a
      // proposal can have moved to another week or changed its behovsdatum,
      // and a choice on another page would otherwise be sent with the old
      // one. Only when such a choice exists is the whole result fetched; if
      // that fails, the choices that can't be checked are dropped.
      let fresh: DisplayRow[] | null = null;
      if (recomputed && !filterChanged) {
        const pageKeys = new Set(lines.map((l) => l.id));
        // Only a state that can be sent counts: selected, or touched (an
        // unselected untouched one is rebuilt when its page is shown).
        const offPage = Object.entries(rowStatesRef.current).some(
          ([key, state]) => !pageKeys.has(key) && (state.selected || state.touched)
        );
        if (!offPage) fresh = lines;
        else fresh = await fetchAllLines(sp).catch(() => lines);
        if (cancelled) return;
      }
      // Merge: a row the user touched (selection or quantity) keeps its
      // state, every other loaded row is rebuilt from the fresh proposal —
      // so Uppdatera shows recomputed quantities. confirmCreate clears
      // rowStates first, so that path is a full rebuild.
      setRowStates((prev) => {
        const base = filterChanged
          ? {}
          : fresh
            ? reconcileWithRecomputed(prev, fresh, (l) => l.id, makeRowState, keepChoice)
            : prev;
        return mergeUntouched(base, lines, (l) => l.id, makeRowState);
      });
    };
    load()
      .catch((err: unknown) => {
        if (cancelled) return;
        setData(null);
        setLoadError(apiErrorMessage(err, "Kunde inte läsa förslagen."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey mirrors searchParams
  }, [queryKey, reloadKey, pageSize]);

  const rows: DisplayRow[] = (data?.rows ?? []).flatMap(toLines);
  // Lines that carry selection state (everything but multi-proposal headers).
  const stateLines = rows.filter((r) => !r.header);

  const configuredRows = rows.filter((r) => r.proposalKind === "configured");
  const articleRows = rows.filter((r) => r.proposalKind !== "configured");

  // Selection spans every page the user has touched, not just the currently
  // loaded one.
  useEffect(() => {
    rowStatesRef.current = rowStates;
  }, [rowStates]);

  const selectedEntries = useMemo(
    () => Object.entries(rowStates).filter(([, s]) => s.selected),
    [rowStates]
  );
  const selectedCount = selectedEntries.length;
  const currentPageIds = useMemo(() => new Set(rows.filter((r) => !r.header).map((r) => r.id)), [rows]);
  const otherPageCount = selectedEntries.filter(([key]) => !currentPageIds.has(key)).length;

  // The lego rows among the current selection — "Skapa förfrågan" only acts
  // on these, leaving any selected purchase/manufacture rows untouched.
  const legoEntries = useMemo(() => selectedEntries.filter(([, s]) => s.kind === "subcontract"), [selectedEntries]);
  const legoSupplierPreselect = useMemo(
    () => Array.from(new Set(legoEntries.map(([, s]) => s.supplierId).filter((id): id is string => id !== null))),
    [legoEntries]
  );

  function toggleRow(row: DisplayRow, selected: boolean) {
    setRowStates((prev) => {
      const current = prev[row.id] ?? makeRowState(row);
      return { ...prev, [row.id]: { ...current, selected, touched: true } };
    });
  }

  // Select-all covers the current page only: the client never holds the rows
  // of the other pages, and selections made there are left untouched (the
  // status line below the table reports them as "varav X på annan sida").
  const selectableRows = useMemo(() => rows.filter(isSelectable), [rows]);
  const selectedOnPage = selectableRows.filter((row) => (rowStates[row.id] ?? makeRowState(row)).selected).length;
  const allSelectedOnPage = selectableRows.length > 0 && selectedOnPage === selectableRows.length;

  // The configured section's own "Välj alla" — just its rows.
  const selectableConfigured = selectableRows.filter((r) => r.proposalKind === "configured");
  const selectedConfigured = selectableConfigured.filter((row) => (rowStates[row.id] ?? makeRowState(row)).selected).length;
  const allConfiguredSelected = selectableConfigured.length > 0 && selectedConfigured === selectableConfigured.length;

  function toggleAll(selected: boolean, among: DisplayRow[] = selectableRows) {
    setRowStates((prev) => {
      const next = { ...prev };
      for (const row of among) {
        next[row.id] = { ...(prev[row.id] ?? makeRowState(row)), selected, touched: true };
      }
      return next;
    });
  }

  function setQuantity(row: DisplayRow, quantity: string) {
    setRowStates((prev) => {
      const current = prev[row.id] ?? makeRowState(row);
      return { ...prev, [row.id]: { ...current, quantity, touched: true } };
    });
  }

  // An open Artikelöversikt panel follows the row the user works in — a click
  // in the row or focus in its Antal field (user's request 2026-11-24) — and
  // so does an open Översiktsfönster (2026-12-06; its Artikelöversikt with
  // Visa förslag on). The row's icon still opens the panel (the window when
  // open); a closed panel stays closed.
  const { follow, setPlanning } = useOverview();
  const followRow = (row: DisplayRow) => follow({ kind: "article", id: row.articleId }, { planned: true });

  // The overview shows this run's proposals and their material, with the
  // quantities typed here (user's goal 2026-11-24: "en bättre överblick på
  // behovet man beställer eller skapar tillverkning mot").
  const typed = useMemo(() => typedQuantities(Object.values(rowStates)), [rowStates]);
  useEffect(() => setPlanning({ computedAt, typed }), [setPlanning, computedAt, typed]);
  useEffect(() => () => setPlanning(null), [setPlanning]);

  // Preview text for the confirmation dialog — the actual grouping (one
  // draft purchase order per primary supplier) happens server-side. Dedupe
  // by supplierId, not name — names aren't guaranteed unique.
  const summary = useMemo(() => {
    // One IO per supplier (the same article may sit on several rows).
    const suppliers = new Map<string, string>();
    let manufactureCount = 0;
    for (const [, state] of selectedEntries) {
      if ((state.kind === "purchase" || state.kind === "subcontract") && state.supplierId) {
        suppliers.set(state.supplierId, suppliers.get(state.supplierId) ?? state.supplierName ?? state.supplierId);
      } else if (state.kind === "manufacture" || state.kind === "configured") {
        manufactureCount += 1;
      }
    }
    const parts: string[] = [];
    if (suppliers.size > 0) {
      const orderCount = suppliers.size;
      const names = Array.from(suppliers.values()).join(", ");
      parts.push(`${orderCount} ${orderCount === 1 ? "inköpsorder" : "inköpsordrar"} (${names})`);
    }
    if (manufactureCount > 0) {
      parts.push(`${manufactureCount} ${manufactureCount === 1 ? "tillverkningsorder" : "tillverkningsordrar"}`);
    }
    return parts.length > 0 ? parts.join(" och ") : "Inga ordrar att skapa";
  }, [selectedEntries]);

  async function confirmCreate() {
    setSubmitError(null);

    const proposals: PlanningOrderProposal[] = [];
    for (const [, state] of selectedEntries) {
      const quantity = Number(state.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        setSubmitError("Ange ett antal större än 0 för alla valda rader");
        return;
      }
      proposals.push({
        articleId: state.articleId,
        quantity,
        kind: state.kind,
        ...(state.needDate ? { needDate: state.needDate } : {}),
        ...(state.reason ? { reason: state.reason } : {}),
        ...(state.proposalKey ? { key: state.proposalKey } : {}),
        ...(state.kind === "configured" && state.salesOrderRowId ? { salesOrderRowId: state.salesOrderRowId } : {}),
        // Subcontract proposals are keyed by the MO operation they buy.
        ...(state.kind === "subcontract" && state.moOperationId ? { moOperationId: state.moOperationId } : {}),
      });
    }
    if (proposals.length === 0) {
      setSubmitError("Ange ett antal större än 0 för alla valda rader");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<PlanningOrdersResult>("/api/v1/planning/orders", {
        method: "POST",
        body: JSON.stringify({ proposals }),
      });
      // Each new TO is released at creation: its shortage warnings show on
      // its card (as after Ny tillverkningsorder) and in the result below.
      for (const mo of res.manufacturingOrders) stashReleaseWarnings(mo.id, mo.releaseWarnings);
      setResult(res);
      setModalOpen(false);
      // The created orders are new supply — clear rowStates and refetch so
      // proposals that are now satisfied disappear (a full rebuild, unlike
      // the merge above); router.refresh() covers any server component
      // elsewhere on the page.
      router.refresh();
      setRowStates({});
      reload();
    } catch (err) {
      setSubmitError(apiErrorMessage(err, "Kunde inte skapa ordrar"));
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmCreateInquiry() {
    if (legoSupplierIds.length === 0) {
      setLegoSubmitError("Välj minst en leverantör");
      return;
    }

    const legoRows: LegoInquiryRowInput[] = [];
    for (const [, state] of legoEntries) {
      const quantity = Number(state.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        setLegoSubmitError("Ange ett antal större än 0 för alla lego-rader");
        return;
      }
      legoRows.push({
        articleId: state.articleId,
        articleNumber: state.articleNumber,
        quantity,
        ...(state.moOperationId ? { moOperationId: state.moOperationId } : {}),
      });
    }

    setLegoSubmitError(null);
    setLegoSubmitting(true);
    try {
      const selectedSuppliers = suppliers
        .filter((s) => legoSupplierIds.includes(s.id))
        .map((s) => ({ id: s.id, name: s.name }));
      const res = await createLegoInquiries({ suppliers: selectedSuppliers, rows: legoRows });
      setInquiryResult(res);
      setLegoModalOpen(false);
      // Inquiries aren't orders — the proposed rows are still open, so
      // rowStates (selection + edited quantities) is left untouched, unlike
      // confirmCreate's full rebuild. reloadKey still bumps so the table
      // picks up the fresh openInquiries links.
      reload();
    } catch (err) {
      setLegoSubmitError(apiErrorMessage(err, "Kunde inte skapa förfrågan"));
    } finally {
      setLegoSubmitting(false);
    }
  }

  const selectedArticleIds = useMemo(
    () => Array.from(new Set(selectedEntries.map(([, s]) => s.articleId).filter((id) => Boolean(id)))),
    [selectedEntries]
  );

  async function copySelectedArticles() {
    setCopyBusy(true);
    setCopyNotice(null);
    setCopyError(null);
    try {
      const copied = await copyArticles({ articleIds: selectedArticleIds });
      if (copied) setCopyNotice(copiedNotice(copied.count));
    } catch (err) {
      setCopyError(apiErrorMessage(err, "Kunde inte kopiera artiklarna"));
    } finally {
      setCopyBusy(false);
    }
  }

  // The selection summary and the two action buttons render twice — under
  // the table on desktop, above it in the mobile stack — so build them once.
  const selectedSummary =
    otherPageCount > 0
      ? `${selectedCount} rader valda (varav ${otherPageCount} på annan sida)`
      : `${selectedCount} av ${stateLines.length} rader valda`;
  const actionButtons = (
    <span className={styles.selectionActions}>
      {selectedArticleIds.length > 0 && (
        <Button type="button" variant="secondary" disabled={copyBusy} onClick={() => void copySelectedArticles()}>
          Kopiera artiklar ({selectedArticleIds.length})
        </Button>
      )}
      {canInkop && area === "purchase" && (
        <Button
          type="button"
          variant="secondary"
          disabled={legoEntries.length === 0}
          onClick={() => {
            setLegoSubmitError(null);
            setLegoSupplierIds([]);
            setLegoModalOpen(true);
          }}
        >
          Skapa förfrågan
        </Button>
      )}
      <Button
        type="button"
        variant="primary"
        disabled={selectedCount === 0}
        onClick={() => {
          setSubmitError(null);
          setModalOpen(true);
        }}
      >
        Skapa ordrar
      </Button>
    </span>
  );

  const view = useListColumns([
    {
      key: "select",
      label: "",
      width: "36px",
      header: (
        <SelectAllCheckbox
          checked={allSelectedOnPage}
          indeterminate={selectedOnPage > 0 && !allSelectedOnPage}
          disabled={selectableRows.length === 0}
          onChange={toggleAll}
          ariaLabel="Välj alla rader på sidan"
        />
      ),
    },
    // Thirteen columns have to share ~1100px next to the sidebar, so the
    // numeric columns are kept tight and Artikel takes the slack (with
    // a floor so a long name wraps to two lines, not five). Källa is
    // fixed at the width of its widest pill ("Saknar huvudleverantör"
    // wraps to two lines) instead of competing with Artikel for `fr`.
    { key: "article", label: "Artikel", width: "minmax(180px, 2fr)" },
    { key: "onHand", label: "Saldo", width: "70px", align: "right" as const },
    { key: "demand", label: "Behov", width: "70px", align: "right" as const },
    { key: "incoming", label: "Inkommande", width: "80px", align: "right" as const },
    { key: "projected", label: "Netto", width: "70px", align: "right" as const },
    { key: "reorderPoint", label: "BP / SL", width: "60px", align: "right" as const },
    // Behovsdatum and senaste datum share one column (two lines) and the
    // type rides in the article cell: with a column each the table no
    // longer fitted 1500 px once #13 added the dates.
    { key: "dates", label: "Behov / senast", width: "150px" },
    { key: "proposal", label: "Förslag", width: "96px", align: "right" as const },
    { key: "leadTime", label: "Ledtid", width: "60px", align: "right" as const },
    { key: "source", label: "Källa", width: "140px" },
  ]);

  return (
    <>
      <ListToolbar placeholder="Sök artikelnummer eller benämning…">
        {area === "purchase" && (
          <ListFilterSelect param="kind" allLabel="Köp och lego" ariaLabel="Filtrera på köp eller lego" options={KIND_OPTIONS} />
        )}
        <ListFilterSelect param="latest" allLabel="Senast: Alla" ariaLabel="Filtrera på senaste datum" options={LATEST_OPTIONS} />
        <ListFilterSelect param="sort" allLabel="Sortering: Artikelnummer" ariaLabel="Sortera" options={SORT_OPTIONS} />
        <ListFilterSelect
          param="groupId"
          allLabel="Alla varugrupper"
          ariaLabel="Filtrera på varugrupp"
          options={groups.map((g) => ({ value: g.id, label: `${g.code} · ${g.name}` }))}
        />
        <ListToggleFilter param="showAll" label="Visa alla artiklar" />
        <ListExportLink endpoint={`/api/v1/planning/requirements/csv?area=${area}`} />
        <span className={styles.computedAt}>
          {computedAt && (
            <span title="Resultatet återanvänds i upp till en minut — Uppdatera räknar om direkt">
              Beräknad {formatComputedAt(computedAt)}
            </span>
          )}
          <Button type="button" variant="ghost" size="small" disabled={loading} onClick={startOver}>
            Uppdatera
          </Button>
          <OverviewWindowButton />
        </span>
        {view.chooser}
      </ListToolbar>
      <FormHint>Saldo räknar inte lagerplatser som är spärrade.</FormHint>
      {area === "purchase" && <PendingManufactureNotice computedAt={computedAt} />}

      <FormError margin="below">{loadError}</FormError>
      <FormError margin="below">{copyError}</FormError>
      {copyNotice && <FormNotice style={{ marginBottom: "var(--space-4)" }}>{copyNotice}</FormNotice>}

      {result && (
        <Card maxWidth="none" style={{ marginBottom: 20 }}>
          <SectionHeading>Skapade ordrar</SectionHeading>
          {result.purchaseOrders.length === 0 && result.manufacturingOrders.length === 0 && (
            <p>Inga ordrar skapades.</p>
          )}
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {result.purchaseOrders.map((po) => (
              <li key={po.id} className={styles.createdOrder}>
                <GatedLink href={`/inkop/ordrar/${po.id}`} className={styles.rowLink}>
                  {po.orderNumber} – {po.supplierName} ({po.rowCount} {po.rowCount === 1 ? "rad" : "rader"})
                </GatedLink>
                <span className={styles.createdOrderActions}>
                  <PdfActions href={`/api/v1/purchase-orders/${po.id}/pdf`} />
                  {canInkop && (
                    <Button type="button" variant="ghost" size="small" onClick={() => setMailTarget(po)}>
                      Maila
                    </Button>
                  )}
                  {sentOrderIds.includes(po.id) && <StatusPill status="running" label="Skickad" compact />}
                </span>
              </li>
            ))}
            {result.manufacturingOrders.map((mo) => (
              <li key={mo.id} className={styles.createdOrder}>
                <GatedLink href={`/tillverkning/ordrar/${mo.id}`} className={styles.rowLink}>
                  {mo.orderNumber} – {mo.articleNumber}
                </GatedLink>
                {/* No mail button: tillverkningsordrar have no send-email
                    route (they're not sent to anyone outside the workshop). */}
                <span className={styles.createdOrderActions}>
                  <PdfActions href={`/api/v1/manufacturing-orders/${mo.id}/pdf`} />
                </span>
              </li>
            ))}
          </ul>
          {result.manufacturingOrders.some((mo) => (mo.releaseWarnings?.length ?? 0) > 0) && (
            <FormNotice style={{ marginTop: "var(--space-4)" }}>
              Varning vid frisläpp:
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {result.manufacturingOrders.flatMap((mo) =>
                  (mo.releaseWarnings ?? []).map((w, i) => (
                    <li key={`${mo.id}-${i}`}>
                      {mo.orderNumber}: {w}
                    </li>
                  ))
                )}
              </ul>
            </FormNotice>
          )}
          {/* Everything at once (NOTES.md #9): one PDF per kind, orders in
              list order. With a single order the row's own buttons already
              do the job, so the batch rows appear from two. */}
          {result.purchaseOrders.length > 1 && (
            <div className={styles.createdOrderBatch}>
              <span>Alla inköpsorder ({result.purchaseOrders.length} st):</span>
              <span className={styles.createdOrderActions}>
                <PdfActions href={`/api/v1/purchase-orders/pdf?ids=${result.purchaseOrders.map((po) => po.id).join(",")}`} />
              </span>
            </div>
          )}
          {result.manufacturingOrders.length > 1 && (
            <div className={styles.createdOrderBatch}>
              <span>Alla tillverkningsorder ({result.manufacturingOrders.length} st):</span>
              <span className={styles.createdOrderActions}>
                <PdfActions
                  href={`/api/v1/manufacturing-orders/pdf?ids=${result.manufacturingOrders.map((mo) => mo.id).join(",")}`}
                />
              </span>
            </div>
          )}
          {result.purchaseOrders.length > 0 && (
            <FormHint style={{ marginTop: 10 }}>
              Inköpsordrarna skapas som <strong>Utkast</strong> och blir <strong>Skickad</strong> när de mejlas —{" "}
              <strong>Bekräfta</strong> ordern på kortet när leverantörens ordererkännande har kommit.
            </FormHint>
          )}
          {result.warnings.length > 0 && (
            <FormNotice style={{ marginTop: "var(--space-4)" }}>
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {result.warnings.map((w, i) => (
                  <li key={`${w.orderNumber}-${w.articleNumber}-${i}`}>
                    {w.orderNumber} · {w.articleNumber}: {w.message}
                  </li>
                ))}
              </ul>
            </FormNotice>
          )}
          {result.errors.length > 0 && (
            <FormError margin="above">
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {/* Index key: two lego operations on the same article can
                    both error, so articleId is not unique here. */}
                {result.errors.map((e, i) => (
                  <li key={`${e.articleId}-${i}`}>
                    {e.articleNumber} — {e.message}
                  </li>
                ))}
              </ul>
            </FormError>
          )}
        </Card>
      )}

      {inquiryResult && <CreatedInquiriesPanel result={inquiryResult} />}

      {/* Mobile stack (≤640px, see Table.module.css): the header row — and
          the select-all checkbox in it — is hidden, and the bar under the
          stacked cards is out of reach. This sticky bar above the list
          carries "Välj alla" and the actions instead; CSS hides it on wider
          screens. Same pattern as the TO list (ManufacturingOrdersPageClient). */}
      <div className={styles.selectBar} role="region" aria-label="Markera rader">
        <label className={styles.selectAllLabel}>
          <SelectAllCheckbox
            checked={allSelectedOnPage}
            indeterminate={selectedOnPage > 0 && !allSelectedOnPage}
            disabled={selectableRows.length === 0}
            onChange={toggleAll}
            ariaLabel="Välj alla rader på sidan"
          />
          Välj alla på sidan ({selectableRows.length})
        </label>
        {selectedCount > 0 && (
          <>
            <span>{selectedSummary}</span>
            {actionButtons}
          </>
        )}
      </div>

      {(articleRows.length > 0 || configuredRows.length === 0) && (
      <Table<DisplayRow>
        columns={view.columns}
        onColumnResize={view.onColumnResize}
        {...view.reorder}
        rows={articleRows}
        loading={loading}
        emptyText="Inga artiklar matchar filtren"
        onRowFocus={followRow}
        renderCell={(row, key) => {
          const state = rowStates[row.id] ?? makeRowState(row);
          const demandForecast = row.demandForecast ?? 0;
          const demand = row.demandSales + row.demandMo + row.demandDerived + demandForecast;
          const incoming = row.supplyPo + row.supplyPoDraft + row.supplyMo;
          const isLego = row.proposalKind === "subcontract";
          const rowDisabled = !isSelectable(row);
          const p = row.proposal;
          // Under a multi-proposal header only the proposal's own cells show.
          if (!row.head && key !== "select" && key !== "article" && key !== "dates" && key !== "proposal") {
            return null;
          }

          switch (key) {
            case "select":
              if (row.header) return null;
              return (
                <Checkbox
                  checked={state.selected}
                  disabled={rowDisabled}
                  onChange={(e) => toggleRow(row, e.target.checked)}
                  aria-label={`Välj ${row.articleNumber}${p?.needDate ? ` ${p.needDate}` : ""}`}
                />
              );
            case "article":
              if (!row.head) {
                // The article number, dimmed, so a proposal line never reads
                // as an empty row when the header has scrolled away.
                return (
                  <span style={{ color: "var(--color-text-muted)", fontSize: 12 }}>
                    <span aria-hidden="true">↳ </span>
                    {row.articleNumber} · Förslag{p?.reason === "demand" && p.needWeek ? ` vecka ${isoWeekNumber(p.needWeek)}` : ""}
                  </span>
                );
              }
              return (
                <>
                  <GatedLink href={`/artiklar/${row.articleId}`} className={styles.rowLink}>
                    {row.articleNumber} — {row.articleName}
                    {!row.active && (
                      <>
                        {" "}
                        <StatusPill status="draft" label="Inaktiv" compact />
                      </>
                    )}
                  </GatedLink>
                  <ArticleOverviewButton articleId={row.articleId} articleNumber={row.articleNumber} />
                  <div style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }}>
                    {isLego ? <StatusPill status="running" label="Lego" compact /> : row.type === "manufactured" ? "Tillverkad" : "Inköp"}
                  </div>
                  {isLego && (
                    // Which TO operation this lego proposal buys.
                    <div style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }}>
                      {row.moOrderNumber} · {row.moOperationLabel}
                    </div>
                  )}
                  {/* Existing förfrågningar already covering this operation —
                      so a rerun of the routine doesn't read as "nothing's
                      been requested yet". */}
                  {isLego && (row.openInquiries ?? []).length > 0 && <LegoInquiryLinks inquiries={row.openInquiries!} />}
                </>
              );
            case "onHand":
              return row.onHand.toLocaleString("sv-SE");
            case "demand":
              return (
                <span
                  title={`KO: ${row.demandSales} · TO-material: ${row.demandMo} · Härlett: ${row.demandDerived} · Prognos: ${demandForecast}`}
                >
                  {demand.toLocaleString("sv-SE")}
                  {demandForecast > 0 && (
                    <span style={{ display: "block", fontSize: "0.85em", color: "var(--color-text-muted)" }}>
                      varav prognos {demandForecast.toLocaleString("sv-SE", { maximumFractionDigits: 4 })}
                    </span>
                  )}
                </span>
              );
            case "incoming":
              return (
                <span title={`IO: ${row.supplyPo} · IO-utkast: ${row.supplyPoDraft} · TO: ${row.supplyMo}`}>
                  {incoming.toLocaleString("sv-SE")}
                </span>
              );
            case "projected":
              return (
                <span style={row.projected < 0 ? { color: "var(--status-stopped-text)" } : undefined}>
                  {row.projected.toLocaleString("sv-SE")}
                </span>
              );
            case "reorderPoint":
              // BP on the first line, Säkerhetslager (SL) below it when set.
              return (
                <span title={`Beställningspunkt: ${row.reorderPoint ?? "—"} · Säkerhetslager: ${row.safetyStock ?? "—"}`}>
                  {row.reorderPoint !== null ? row.reorderPoint.toLocaleString("sv-SE") : "—"}
                  {row.safetyStock !== null && (
                    <span style={{ display: "block", color: "var(--color-text-muted)" }}>
                      {row.safetyStock.toLocaleString("sv-SE")}
                    </span>
                  )}
                </span>
              );
            case "dates":
              return p ? (
                <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span>{needDateText(p)}</span>
                  <LatestCell row={row} proposal={p} />
                </span>
              ) : null;
            case "proposal":
              if (row.header) return null;
              if (row.configuredTemplate) {
                // A beställningsvara template never gets a proposal of its own — its
                // configured sales-order rows below do.
                return <span style={{ color: "var(--color-text-muted)" }}>Beställningsvara</span>;
              }
              return (
                <Input
                  type="number"
                  min="0"
                  step="any"
                  size="sm"
                  value={state.quantity}
                  disabled={rowDisabled}
                  onChange={(e) => setQuantity(row, e.target.value)}
                  aria-label={`Förslagskvantitet för ${row.articleNumber}${p?.needDate ? ` ${p.needDate}` : ""}`}
                />
              );
            case "leadTime":
              // Purchased: the main supplier's catalogue lead time; manufactured:
              // Ledtid (dagar) or the routing's time (leadDays, the proposals'
              // dating).
              {
                const days = row.type === "manufactured" ? row.leadDays : row.primarySupplier?.leadTimeDays;
                return days != null ? `${days} dgr` : "—";
              }
            case "source":
              if (row.proposalKind === "manufacture") return "Ny TO";
              if (row.primarySupplier) return row.primarySupplier.supplierName;
              if (row.proposalKind === "purchase") {
                return <StatusPill status="stopped" label="Saknar huvudleverantör" compact />;
              }
              if (isLego) {
                // The operation has no supplier — set one in the beredning.
                return <StatusPill status="stopped" label="Saknar leverantör" compact />;
              }
              return "—";
            default:
              return null;
          }
        }}
      />
      )}

      {configuredRows.length > 0 && (
        <>
          <SectionHeading spaced>Konfigurerade kundorderrader</SectionHeading>
          <Table<DisplayRow>
            columns={[
              {
                key: "select",
                label: "",
                width: "36px",
                header: (
                  <SelectAllCheckbox
                    checked={allConfiguredSelected}
                    indeterminate={selectedConfigured > 0 && !allConfiguredSelected}
                    disabled={selectableConfigured.length === 0}
                    onChange={(selected) => toggleAll(selected, selectableConfigured)}
                    ariaLabel="Välj alla konfigurerade kundorderrader"
                  />
                ),
              },
              { key: "order", label: "Kundorder", width: "minmax(110px, 1fr)" },
              { key: "customer", label: "Kund", width: "minmax(120px, 1fr)" },
              { key: "article", label: "Artikel", width: "minmax(160px, 1.5fr)" },
              { key: "selection", label: "Val", width: "minmax(200px, 2fr)" },
              { key: "delivery", label: "Leveransdatum", width: "110px" },
              { key: "latest", label: "Senast", width: "130px" },
              { key: "proposal", label: "Antal", width: "110px", align: "right" },
            ]}
            rows={configuredRows}
            onRowFocus={followRow}
            renderCell={(row, key) => {
              const state = rowStates[row.id] ?? makeRowState(row);
              const rowDisabled = !isSelectable(row);
              switch (key) {
                case "select":
                  return (
                    <Checkbox
                      checked={state.selected}
                      disabled={rowDisabled}
                      onChange={(e) => toggleRow(row, e.target.checked)}
                      aria-label={`Välj ${row.salesOrderNumber} ${row.articleNumber}`}
                    />
                  );
                case "order":
                  return row.salesOrderId ? (
                    <GatedLink href={`/forsaljning/ordrar/${row.salesOrderId}`} className={styles.rowLink}>
                      {row.salesOrderNumber}
                    </GatedLink>
                  ) : (
                    ""
                  );
                case "customer":
                  return row.customerName ?? "";
                case "article":
                  return (
                    <>
                      <GatedLink href={`/artiklar/${row.articleId}`} className={styles.rowLink}>
                        {row.articleNumber} — {row.articleName}
                        {/* An inactive template proposes nothing, as an inactive article. */}
                        {!row.active && (
                          <>
                            {" "}
                            <StatusPill status="draft" label="Inaktiv" compact />
                          </>
                        )}
                      </GatedLink>
                      <ArticleOverviewButton articleId={row.articleId} articleNumber={row.articleNumber} />
                    </>
                  );
                case "selection":
                  return (
                    <>
                      <div style={{ overflowWrap: "anywhere" }}>{row.configurationSummary}</div>
                      {row.configurationError && (
                        <div style={{ color: "var(--status-stopped-text)", fontSize: 12, marginTop: 2 }}>
                          {row.configurationError}
                        </div>
                      )}
                    </>
                  );
                case "delivery":
                  return row.expectedDeliveryDate ?? "—";
                case "latest":
                  return row.proposal ? <LatestCell row={row} proposal={row.proposal} /> : null;
                case "proposal":
                  return (
                    <Input
                      type="number"
                      min="0"
                      step="any"
                      size="sm"
                      value={state.quantity}
                      disabled={rowDisabled}
                      onChange={(e) => setQuantity(row, e.target.value)}
                      aria-label={`Antal att tillverka för ${row.salesOrderNumber} ${row.articleNumber}`}
                    />
                  );
                default:
                  return null;
              }
            }}
          />
        </>
      )}

      {data && <Pagination total={data.total} pageSize={pageSize} />}

      {/* Desktop: summary + actions under the table. Hidden by CSS in the
          mobile stack, where .selectBar above the table carries them. */}
      <div className={styles.bulkBar}>
        <span>{selectedSummary}</span>
        {actionButtons}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Skapa ordrar">
        <p>{summary}</p>
        <FormHint>Kvantiteterna som visas i tabellen används — redigera dem där innan du bekräftar.</FormHint>
        <FormError>{submitError}</FormError>
        <FormActions>
          <Button type="button" variant="primary" disabled={submitting} onClick={confirmCreate}>
            {submitting ? "Skapar…" : "Bekräfta"}
          </Button>
          <Button type="button" variant="ghost" disabled={submitting} onClick={() => setModalOpen(false)}>
            Avbryt
          </Button>
        </FormActions>
      </Modal>

      <Modal open={legoModalOpen} onClose={() => setLegoModalOpen(false)} title="Skapa förfrågan">
        <ul style={{ margin: 0, paddingLeft: 20 }}>
          {legoEntries.map(([key, state]) => (
            <li key={key}>
              {state.articleNumber} — {state.moOrderNumber} · {state.moOperationLabel} · {state.quantity}{" "}
              {state.unitCode}
            </li>
          ))}
        </ul>
        <FormHint>Endast lego-rader ingår — övriga markerade rader lämnas orörda.</FormHint>
        <SupplierCheckboxList
          value={legoSupplierIds}
          onChange={setLegoSupplierIds}
          preselect={legoSupplierPreselect}
          // Pass the already-fetched list once it's actually loaded — the
          // page's own fetch (above) runs on mount, well before this modal
          // can open. undefined while still empty so a fast click still
          // falls back to the component's own fetch instead of rendering a
          // permanently empty list.
          suppliers={suppliers.length > 0 ? suppliers : undefined}
        />
        <FormError>{legoSubmitError}</FormError>
        <FormActions>
          <Button type="button" variant="primary" disabled={legoSubmitting} onClick={confirmCreateInquiry}>
            {legoSubmitting ? "Skapar…" : "Bekräfta"}
          </Button>
          <Button type="button" variant="ghost" disabled={legoSubmitting} onClick={() => setLegoModalOpen(false)}>
            Avbryt
          </Button>
        </FormActions>
      </Modal>

      {/* Same dialog as the inköpsorder card's "Skicka via e-post", opened
          straight from the result list. Held back until the recipient lookup
          resolves so the address is prefilled. drawingCount is 0: the count
          belongs to the order card, and lego rows attach their drawings
          server-side regardless. */}
      {mailTarget && mailTo !== null && (
        <SendEmailModal
          open
          onClose={() => setMailTarget(null)}
          config={{
            label: "Maila",
            modalTitle: `Skicka ${mailTarget.orderNumber} via e-post`,
            endpoint: `/api/v1/purchase-orders/${mailTarget.id}/send-email`,
            ccSupplierId: mailTarget.supplierId,
            mail: {
              kind: "purchaseOrder",
              language: mailLanguage,
              values: { number: mailTarget.orderNumber, supplier: mailTarget.supplierName },
            },
          }}
          defaultTo={mailTo}
          drawingCount={0}
          onSuccess={() => {
            setSentOrderIds((prev) => [...prev, mailTarget.id]);
            setMailTarget(null);
          }}
        />
      )}
    </>
  );
}

// Senaste datum with its verb (beställ/starta) and the Passerat marker.
function LatestCell({ row, proposal }: { row: RequirementRow; proposal: RequirementProposal }) {
  return (
    <span>
      <span style={{ color: "var(--color-text-muted)", fontSize: 12 }}>{latestVerb(row.proposalKind)} </span>
      {proposal.latestDate ?? "—"}
      {proposal.late && (
        <>
          {" "}
          <StatusPill status="stopped" label="Passerat" compact />
        </>
      )}
    </span>
  );
}

// "Beräknad 08:12:03" — when the server computed the cached result.
function formatComputedAt(iso: string): string {
  return new Date(iso).toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Stockholm" });
}

// A lego row's open förfrågningar on one wrapping line, the first few and
// "+ N till" for the rest — one line per förfrågan made the article column
// very tall when an operation had been requested from many suppliers.
const INQUIRY_LINKS_SHOWN = 3;
function LegoInquiryLinks({ inquiries }: { inquiries: NonNullable<RequirementRow["openInquiries"]> }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? inquiries : inquiries.slice(0, INQUIRY_LINKS_SHOWN);
  const hidden = inquiries.length - shown.length;
  return (
    <div className={styles.inquiryLinks}>
      {inquiries.length === 1 ? "Förfrågan " : "Förfrågningar "}
      {shown.map((inq, i) => (
        <span key={inq.id} className={styles.inquiryLink}>
          <GatedLink href={`/inkop/forfragningar/${inq.id}`}>{inq.inquiryNumber}</GatedLink> ({INQUIRY_STATUS_PILL[inq.status].label})
          {i < shown.length - 1 || hidden > 0 ? ", " : ""}
        </span>
      ))}
      {hidden > 0 && (
        <button type="button" className={styles.inquiryMore} onClick={() => setExpanded(true)}>
          + {hidden} till
        </button>
      )}
    </div>
  );
}

// Inköpsförslag: the material of a tillverkningsförslag that is not created
// yet is already among the purchase proposals (derived demand) — say how
// many there are, so the order of work is clear: make first, then buy.
// Read again whenever the calculation is (computedAt).
function PendingManufactureNotice({ computedAt }: { computedAt: string | null }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!computedAt) return;
    let cancelled = false;
    apiFetch<Paged<RequirementRow>>("/api/v1/planning/requirements?area=manufacture&limit=1")
      .then((res) => {
        if (!cancelled) setCount(res.total);
      })
      .catch(() => {
        if (!cancelled) setCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [computedAt]);
  if (count === 0) return null;
  return (
    <FormNotice>
      {pendingManufactureText(count)}{" "}
      <GatedLink href="/tillverkning/tillverkningsforslag">Öppna Tillverkningsförslag</GatedLink>
    </FormNotice>
  );
}
