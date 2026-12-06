"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Camera } from "lucide-react";
import { DateInput } from "../../ui/DateInput";
import { DurationInput } from "../../ui/DurationInput";
import { Modal } from "../../ui/Modal";
import { CameraScanner } from "../../ui/ScanInput";
import { StatusPill } from "../../ui/StatusPill";
import { ScrapReasonFields } from "../../quality/ScrapReasonFields";
import { apiFetch } from "../../../lib/api";
import { confirmDialog } from "../../../lib/confirm";
import { stockholmToday } from "../../../lib/date";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { runWithShortageConfirm } from "../../../lib/materialShortage";
import { defaultReportKind } from "../../../lib/moSuggestions";
import {
  UNDO_REPORT_CONFIRM_LABEL,
  UNDO_REPORT_QUESTION,
  operationReportRequest,
  reportNotice,
  rowProgress,
  singleMatch,
  suggestsDone,
  undoReportPath,
  type OperationReportResult,
  type ReportSummary,
} from "../../../lib/operationReport";
import { restFieldValue } from "../../../lib/restSuggestion";
import { formatQuantity } from "../../../lib/stampSessions";
import { filterTerminalOperations, readinessLabel, sortTerminalOperations } from "../../../lib/terminalOperations";
import { useReportTimeSuggestion } from "../../../lib/useReportTimeSuggestion";
import { useScrapReasons } from "../../../lib/useScrapReasons";
import type { EmployeeDirectoryEntry, TerminalOperation, TerminalStation, TimeKind } from "../../../lib/types";
import { MobileList, MobileNotice, MobileRow, MobileScreen } from "../MobileScreen";
import { MobileStepper } from "../MobileStepper";
import styles from "../Mobile.module.css";
import own from "./MobileReport.module.css";

// Rapportera in the mobile part (the user, 2026-12-06: no närvaro on a phone —
// this is reporting time and quantities afterwards, Tillverkning → Rapportera's
// rules). The open operations (the terminal's list: released/in progress
// orders, not lego), found by search or scan; one operation at a time in its
// own screen (?op=), sent as ONE report (POST /operation-reports) with
// Tillverkning → Rapportera's checks and body (lib/operationReport.ts).
// ?to=<manufacturingOrderId> (a scanned TO) opens its only operation, or
// lists its operations.

type Sort = "planned" | "urgent";

interface Notice {
  text: string;
  orderId: string;
  reportId: string;
}

const READINESS_TONE = { ready: "running", partial: "delayed", not_ready: "draft" } as const;

export function MobileReport({
  employees,
  stations,
  suggestRest,
  timeKindSplit,
  canUndo,
  toId,
  operationId,
}: {
  employees: EmployeeDirectoryEntry[];
  stations: TerminalStation[];
  suggestRest: boolean;
  timeKindSplit: boolean;
  canUndo: boolean;
  toId: string | null;
  operationId: string | null;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<TerminalOperation[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [stationId, setStationId] = useState("");
  const [sort, setSort] = useState<Sort>("planned");
  // Anställd and Datum carry over from one report to the next — a day's
  // notes are usually one person's.
  const [employeeId, setEmployeeId] = useState("");
  const [date, setDate] = useState(() => stockholmToday());
  const [cameraOpen, setCameraOpen] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);
  const request = useRef(0);
  // The form was opened from this list (Tillbaka after a report then steps
  // back in the history instead of adding the list again).
  const openedFromList = useRef(false);

  // A sequence number makes a late answer (an older station filter) harmless.
  const load = useCallback(async () => {
    const seq = ++request.current;
    try {
      const res = await apiFetch<{ rows: TerminalOperation[] }>(
        `/api/v1/terminal/operations${stationId ? `?workCenterIds=${stationId}` : ""}`,
      );
      if (seq !== request.current) return;
      setRows(res.rows);
      setLoadError(null);
    } catch (err) {
      if (seq !== request.current) return;
      setLoadError(apiErrorMessage(err, "Kunde inte läsa operationerna"));
    }
  }, [stationId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A scanned TO: its operations among the open ones.
  const toRows = useMemo(() => (toId && rows ? rows.filter((r) => r.manufacturingOrderId === toId) : null), [toId, rows]);
  const toList = toRows !== null && toRows.length > 1;
  const listHref = toList ? `/mobil/rapportera?to=${toId}` : "/mobil/rapportera";

  // Back on the list: the next form is opened from here, or not.
  useEffect(() => {
    if (!operationId) openedFromList.current = false;
  }, [operationId]);

  // One operation on the scanned TO opens straight away (once per TO).
  const handledTo = useRef<string | null>(null);
  useEffect(() => {
    if (!toId || !toRows || operationId || handledTo.current === toId) return;
    handledTo.current = toId;
    if (toRows.length === 1) {
      openedFromList.current = false;
      router.replace(`/mobil/rapportera?op=${toRows[0]!.operationId}`);
    }
  }, [toId, toRows, operationId, router]);

  const shown = useMemo(() => {
    if (!rows) return [];
    const base = toRows && toRows.length > 0 ? toRows : rows;
    return sortTerminalOperations(filterTerminalOperations(base, { onlyReady: false, search }), sort);
  }, [rows, toRows, search, sort]);

  const target = operationId && rows ? (rows.find((r) => r.operationId === operationId) ?? null) : null;

  function open(row: TerminalOperation) {
    setUndoError(null);
    openedFromList.current = true;
    router.push(toList ? `/mobil/rapportera?to=${toId}&op=${row.operationId}` : `/mobil/rapportera?op=${row.operationId}`);
  }

  // Enter in the search field — a scanned TO number ends with it — opens the
  // operation straight away when the search leaves exactly one.
  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const one = singleMatch(shown);
    if (one) open(one);
  }

  // Kamera: the decoded code becomes the search, and a single match opens as
  // after Enter.
  function scanned(code: string) {
    setCameraOpen(false);
    const text = code.trim();
    setSearch(text);
    const one = rows
      ? singleMatch(filterTerminalOperations(toRows && toRows.length > 0 ? toRows : rows, { onlyReady: false, search: text }))
      : null;
    if (one) open(one);
  }

  function reported(row: TerminalOperation, result: OperationReportResult, summary: ReportSummary) {
    setNotice({
      text: reportNotice({
        ...summary,
        orderNumber: row.orderNumber,
        sequenceNo: row.sequenceNo,
        received: result.received,
        orderCompleted: result.orderCompleted,
        receivedSerialNumbers: result.receivedSerialNumbers,
      }),
      orderId: row.manufacturingOrderId,
      reportId: result.reportId,
    });
    setUndoError(null);
    void load();
    if (openedFromList.current) {
      openedFromList.current = false;
      router.back();
    } else {
      router.replace(listHref, { scroll: false });
    }
  }

  async function undo() {
    if (!notice) return;
    const ok = await confirmDialog(UNDO_REPORT_QUESTION, { confirmLabel: UNDO_REPORT_CONFIRM_LABEL });
    if (!ok) return;
    setUndoBusy(true);
    setUndoError(null);
    try {
      await apiFetch(undoReportPath(notice.orderId, notice.reportId), { method: "POST" });
      setNotice({ ...notice, text: "Rapporten är ångrad.", reportId: "" });
      void load();
    } catch (err) {
      setUndoError(apiErrorMessage(err, "Kunde inte ångra rapporten"));
    } finally {
      setUndoBusy(false);
    }
  }

  if (operationId && target) {
    return (
      <MobileReportForm
        key={target.operationId}
        row={target}
        employees={employees}
        employeeId={employeeId}
        onEmployeeId={setEmployeeId}
        date={date}
        onDate={setDate}
        suggestRest={suggestRest}
        timeKindSplit={timeKindSplit}
        backHref={listHref}
        onDone={(result, summary) => reported(target, result, summary)}
      />
    );
  }

  if (operationId && rows === null) {
    return (
      <MobileScreen title="Rapportera" back={listHref}>
        {loadError ? <MobileNotice tone="error">{loadError}</MobileNotice> : <p className={styles.muted}>Läser operationen…</p>}
      </MobileScreen>
    );
  }

  const toLabel = toRows && toRows.length > 0 ? toRows[0]!.orderNumber : null;

  return (
    <MobileScreen
      title="Rapportera"
      back="/mobil"
      subtitle={rows === null ? "Läser operationer…" : `${shown.length} av ${rows.length} operationer`}
    >
      <p className={styles.muted}>
        Rapportera tid och antal på en operation i taget. Material som är kopplat till operationen dras automatiskt.
      </p>

      {notice && (
        <MobileNotice tone="ok">
          <span className={own.noticeText}>{notice.text}</span>
          {canUndo && notice.reportId && (
            <button type="button" className={styles.textButton} disabled={undoBusy} onClick={() => void undo()}>
              Ångra
            </button>
          )}
        </MobileNotice>
      )}
      {undoError && <MobileNotice tone="error">{undoError}</MobileNotice>}
      {loadError && <MobileNotice tone="error">{loadError}</MobileNotice>}
      {operationId && rows !== null && !target && (
        <MobileNotice tone="warn">Operationen finns inte längre bland de öppna operationerna.</MobileNotice>
      )}
      {toId && toRows !== null && toRows.length === 0 && (
        <MobileNotice tone="warn">Det finns inga öppna operationer att rapportera på tillverkningsordern.</MobileNotice>
      )}

      <div className={own.searchRow}>
        <input
          type="search"
          className={styles.input}
          aria-label="Sök eller skanna"
          placeholder="Sök eller skanna TO-nummer, artikel eller resurs…"
          enterKeyHint="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={onSearchKey}
        />
        <button type="button" className={`${styles.secondary} ${styles.small}`} onClick={() => setCameraOpen(true)} aria-label="Kamera">
          <Camera size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      {toLabel && toList && (
        <div className={own.filterRow}>
          <span>
            Operationer på <strong>{toLabel}</strong>
          </span>
          <Link href="/mobil/rapportera" className={styles.textButton}>
            Visa alla
          </Link>
        </div>
      )}

      <div className={styles.fieldRow}>
        <select aria-label="Filtrera på resurs" className={styles.select} value={stationId} onChange={(e) => setStationId(e.target.value)}>
          <option value="">Alla resurser</option>
          {stations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} {s.name}
            </option>
          ))}
        </select>
        <select aria-label="Sortera" className={styles.select} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
          <option value="planned">Planerad dag</option>
          <option value="urgent">Färdigdatum</option>
        </select>
      </div>

      {rows === null && !loadError && <p className={styles.muted}>Läser operationer…</p>}
      {rows !== null && shown.length === 0 && (
        <p className={styles.empty}>{search ? "Inga operationer matchar sökningen." : "Inga öppna operationer att rapportera."}</p>
      )}
      {shown.length > 0 && (
        <MobileList label="Operationer">
          {shown.map((row) => {
            const p = rowProgress(row);
            return (
              <MobileRow
                key={row.operationId}
                onClick={() => open(row)}
                title={`${row.orderNumber} · op ${row.sequenceNo}${row.description ? ` ${row.description}` : ""}`}
                sub={`${row.articleNumber} ${row.articleName}`}
                note={
                  <>
                    {row.workCenterCode} {row.workCenterName}
                    {/* The date whole — it breaks at its hyphens otherwise. */}
                    {row.plannedStartDate && (
                      <>
                        {" "}
                        · Planerad <span style={{ whiteSpace: "nowrap" }}>{row.plannedStartDate}</span>
                      </>
                    )}
                  </>
                }
                end={
                  <>
                    <span className={own.progress}>
                      {formatQuantity(p.ok)} / {formatQuantity(p.remaining)}
                    </span>
                    <StatusPill status={READINESS_TONE[row.readiness]} label={readinessLabel(row)} compact />
                  </>
                }
              />
            );
          })}
        </MobileList>
      )}
      {shown.length > 0 && <p className={styles.muted}>Siffrorna är Klart / Kvar.</p>}

      <Modal open={cameraOpen} onClose={() => setCameraOpen(false)} title="Skanna med kameran">
        <CameraScanner onDecoded={scanned} />
      </Modal>
    </MobileScreen>
  );
}

function MobileReportForm({
  row,
  employees,
  employeeId,
  onEmployeeId,
  date,
  onDate,
  suggestRest,
  timeKindSplit,
  backHref,
  onDone,
}: {
  row: TerminalOperation;
  employees: EmployeeDirectoryEntry[];
  employeeId: string;
  onEmployeeId: (id: string) => void;
  date: string;
  onDate: (date: string) => void;
  suggestRest: boolean;
  timeKindSplit: boolean;
  backHref: string;
  onDone: (result: OperationReportResult, summary: ReportSummary) => void;
}) {
  const p = rowProgress(row);
  // Typ: förval Produktion with Dela tid i ställ och produktion on.
  const [kind, setKind] = useState<TimeKind | "">(defaultReportKind(timeKindSplit));
  // Tid starts with what remains of the operation's planned time; a time
  // typed before it lands wins ("manuellt vinner").
  const suggestion = useReportTimeSuggestion(row, kind, timeKindSplit);
  const [typedHours, setTypedHours] = useState<string | null>(null);
  const hours = typedHours ?? suggestion.text;
  // Antal OK starts with Kvar — Rest som förslag i antalsfältet → Rapportering.
  const [quantityOk, setQuantityOk] = useState(() => restFieldValue(suggestRest, p.remaining));
  const [quantityScrapped, setQuantityScrapped] = useState("");
  const scrapReasonOptions = useScrapReasons();
  const reasonRegister = scrapReasonOptions !== null && scrapReasonOptions.length > 0;
  const [scrapReasonId, setScrapReasonId] = useState("");
  const [scrapReason, setScrapReason] = useState("");
  // Operationen är klar follows Antal OK until it is ticked or unticked by hand.
  const [doneChoice, setDoneChoice] = useState<boolean | null>(null);
  const markDone = doneChoice ?? suggestsDone(row, quantityOk);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const request = operationReportRequest(
      row.operationId,
      { employeeId, date, hours, kind, note, quantityOk, quantityScrapped, scrapReasonId, scrapReason, markDone },
      { employees, timeKindSplit, reasonRegister },
    );
    if ("error" in request) {
      setError(request.error);
      return;
    }
    setBusy(true);
    try {
      const result = await runWithShortageConfirm((allowMaterialShortage) =>
        apiFetch<OperationReportResult>("/api/v1/operation-reports", {
          method: "POST",
          body: JSON.stringify({ ...request.body, allowMaterialShortage }),
        }),
      );
      if (result === null) {
        setBusy(false);
        return;
      }
      onDone(result, request.summary);
    } catch (err) {
      setError(apiErrorMessage(err, "Kunde inte rapportera"));
      setBusy(false);
    }
  }

  return (
    <MobileScreen
      title="Rapportera"
      subtitle={`${row.orderNumber} op ${row.sequenceNo}`}
      back={backHref}
      bottom={
        <div className={styles.bottomRow}>
          <Link href={backHref} className={styles.secondary}>
            Avbryt
          </Link>
          <button type="submit" form="mobile-report-form" className={styles.primary} disabled={busy}>
            {busy ? "Rapporterar…" : "Rapportera"}
          </button>
        </div>
      }
    >
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>
          {row.orderNumber} · op {row.sequenceNo}
        </h2>
        <span className={own.strong}>
          {row.articleNumber} {row.articleName}
        </span>
        <span className={styles.muted}>
          {row.workCenterCode} {row.workCenterName}
          {row.description && row.description !== row.workCenterName ? ` · ${row.description}` : ""}
        </span>
      </section>

      <div className={styles.numbers}>
        <div className={styles.numberBox}>
          <span className={own.numberLabel}>Planerat</span>
          <div className={styles.numberValue}>{formatQuantity(p.planned)}</div>
        </div>
        <div className={styles.numberBox}>
          <span className={own.numberLabel}>Klart</span>
          <div className={styles.numberValue}>{formatQuantity(p.ok)}</div>
        </div>
        <div className={styles.numberBox}>
          <span className={own.numberLabel}>Kvar</span>
          <div className={styles.numberValue}>{formatQuantity(p.remaining)}</div>
        </div>
      </div>
      {p.scrapped > 0 && <p className={styles.muted}>Kasserat hittills {formatQuantity(p.scrapped)}</p>}

      <form id="mobile-report-form" className={own.form} onSubmit={submit}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="mobile-report-employee">
            Anställd
          </label>
          <select
            id="mobile-report-employee"
            className={styles.select}
            required
            value={employeeId}
            onChange={(e) => onEmployeeId(e.target.value)}
          >
            <option value="">Välj anställd…</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.employeeNumber} — {emp.name}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.fieldRow}>
          <div className={`${styles.field} ${own.touchField}`}>
            <label className={styles.label} htmlFor="mobile-report-date">
              Datum
            </label>
            <DateInput id="mobile-report-date" required value={date} onValueChange={onDate} />
          </div>
          <div className={`${styles.field} ${own.touchField}`}>
            <label className={styles.label} htmlFor="mobile-report-hours">
              Tid (tt:mm)
            </label>
            <DurationInput id="mobile-report-hours" required value={hours} onValueChange={setTypedHours} />
          </div>
        </div>

        {timeKindSplit && (
          <div className={styles.field}>
            <span className={styles.label} id="mobile-report-kind">
              Typ
            </span>
            <div className={styles.segments} role="group" aria-labelledby="mobile-report-kind">
              {(
                [
                  ["", "Ej uppdelad"],
                  ["setup", "Ställ"],
                  ["run", "Produktion"],
                ] as const
              ).map(([value, label]) => (
                <button key={value} type="button" className={styles.segment} aria-pressed={kind === value} onClick={() => setKind(value)}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className={styles.field}>
          <label className={styles.label} htmlFor="mobile-report-ok">
            Antal OK
          </label>
          <MobileStepper id="mobile-report-ok" value={quantityOk} onChange={setQuantityOk} />
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="mobile-report-scrap">
            Kasserat
          </label>
          <MobileStepper id="mobile-report-scrap" value={quantityScrapped} onChange={setQuantityScrapped} />
        </div>
        {(Number(quantityScrapped) || 0) > 0 && (
          <div className={own.touchField}>
            <ScrapReasonFields
              idPrefix="mobile-report"
              reasons={scrapReasonOptions}
              reasonId={scrapReasonId}
              text={scrapReason}
              onReasonId={setScrapReasonId}
              onText={setScrapReason}
            />
          </div>
        )}

        <label className={styles.check}>
          <input type="checkbox" checked={markDone} onChange={(e) => setDoneChoice(e.target.checked)} />
          Operationen är klar
        </label>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="mobile-report-note">
            Anteckning (valfritt)
          </label>
          <input id="mobile-report-note" className={styles.input} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>

        {error && <MobileNotice tone="error">{error}</MobileNotice>}
      </form>
    </MobileScreen>
  );
}
