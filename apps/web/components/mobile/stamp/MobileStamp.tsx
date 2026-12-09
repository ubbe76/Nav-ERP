"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check } from "lucide-react";
import { Modal } from "../../ui/Modal";
import { CameraScanner } from "../../ui/ScanInput";
import { StatusPill } from "../../ui/StatusPill";
import { ScrapReasonFields } from "../../quality/ScrapReasonFields";
import { ApiError, apiFetch } from "../../../lib/api";
import { apiErrorMessage } from "../../../lib/errorMessages";
import { runWithShortageConfirm } from "../../../lib/materialShortage";
import {
  MY_STATIONS,
  REMEMBERED_NUMBER_KEY,
  canStartWork,
  clockText,
  dayText,
  ownStamps,
  presenceOf,
  stationQuery,
  toggleChoice,
  type Presence,
} from "../../../lib/mobileStamp";
import { rowProgress, singleMatch } from "../../../lib/operationReport";
import { othersStampingOnOperation, stampRestSuggestion } from "../../../lib/restSuggestion";
import { compressSerialNumbers } from "../../../lib/serials";
import { formatElapsed, formatQuantity, operationProgress, stampOutRequest } from "../../../lib/stampSessions";
import {
  filterTerminalOperations,
  findEmployeeByNumber,
  readinessLabel,
  sortTerminalOperations,
  splitSelection,
} from "../../../lib/terminalOperations";
import { PIN_HEADER, PIN_LENGTH, PIN_PROMPTS, lockedText, type PinMode } from "../../../lib/terminalPin";
import { useScrapReasons } from "../../../lib/useScrapReasons";
import type {
  AttendanceSession,
  EmployeeDirectoryEntry,
  StampSession,
  TerminalOperation,
  TerminalStation,
  TimeKind,
} from "../../../lib/types";
import { MobileList, MobileNotice, MobileRow, MobileScreen } from "../MobileScreen";
import { MobileStepper } from "../MobileStepper";
import styles from "../Mobile.module.css";
import own from "./MobileStamp.module.css";

// Stämpla — the stamp terminal's work on a phone (lib/mobileStamp.ts has the
// rules and why). The person identifies as at the terminal; then their open
// work and, when they are present, Stämpla in på arbete (?starta=1, the
// terminal's operation list) and Stämpla ut (?ut=<id>). Not present: a
// warning and nothing to stamp. The requests are the terminal's own, with
// requireAttendance on every stamp-in.

// start.to: only that tillverkningsorder's operations (the TO card's Stämpla).
export type MobileStampView = { kind: "home" } | { kind: "start"; to?: string | null } | { kind: "out"; sessionId: string };

const ROOT = "/mobil/stampla";
const READINESS_TONE = { ready: "running", partial: "delayed", not_ready: "draft" } as const;
const KIND_LABELS: Record<TimeKind, string> = { setup: "Ställ", run: "Produktion" };

type Notice = { text: string; palletCard?: string };
type StopResult = { reportId?: string | null; receivedSerialNumbers?: string[] };

function operationName(row: { orderNumber: string; sequenceNo: number }) {
  return `${row.orderNumber} op ${row.sequenceNo}`;
}

export function MobileStamp({
  employees: initialEmployees,
  stations,
  allowMultipleStamps,
  timeKindSplit,
  restSuggestStamp,
  pinRequired: initialPinRequired,
  view,
}: {
  employees: EmployeeDirectoryEntry[];
  stations: TerminalStation[];
  allowMultipleStamps: boolean;
  timeKindSplit: boolean;
  restSuggestStamp: boolean;
  pinRequired: boolean;
  view: MobileStampView;
}) {
  const router = useRouter();
  const [employees, setEmployees] = useState(initialEmployees);
  const [employee, setEmployee] = useState<EmployeeDirectoryEntry | null>(null);
  // The terminalkod step, after the number. The setting as the page loaded
  // it — switched on here when the server asks for the code.
  const [pinRequired, setPinRequired] = useState(initialPinRequired);
  const [pin, setPin] = useState<{ employee: EmployeeDirectoryEntry; mode: PinMode; first?: string } | null>(null);
  const [numberText, setNumberText] = useState("");
  const [pinText, setPinText] = useState("");
  const token = useRef<string | null>(null);
  const [openSessions, setOpenSessions] = useState<StampSession[] | null>(null);
  const [openAttendance, setOpenAttendance] = useState<AttendanceSession[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // The operations checked on the list (kept while the code is asked again).
  const [selected, setSelected] = useState<string[]>([]);
  // The list or Stämpla ut was opened from the home view (back then steps
  // back in the history instead of adding the home view again).
  const openedFromHome = useRef(false);

  // The last number typed on this phone, in the field (never the code).
  useEffect(() => {
    try {
      const remembered = window.localStorage.getItem(REMEMBERED_NUMBER_KEY);
      if (remembered) setNumberText(remembered);
    } catch {
      // no storage — the field starts empty
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [sessions, attendance] = await Promise.all([
        apiFetch<StampSession[]>("/api/v1/stamp-sessions?open=true"),
        apiFetch<AttendanceSession[]>("/api/v1/attendance-sessions?open=true"),
      ]);
      setOpenSessions(sessions);
      setOpenAttendance(attendance);
      setLoadError(null);
      return sessions;
    } catch (err) {
      setLoadError(apiErrorMessage(err, "Kunde inte läsa stämplingarna"));
      return null;
    }
  }, []);

  // The phone comes out of the pocket: the närvaro may have changed at the
  // terminal since (Kom, Gå hem), and the elapsed times move on.
  useEffect(() => {
    if (!employee) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [employee, refresh]);

  // Every request made for the employee carries the code's bevistoken.
  function employeeFetch<T>(path: string, init?: RequestInit): Promise<T> {
    const t = token.current;
    return apiFetch<T>(path, t ? { ...init, headers: { ...init?.headers, [PIN_HEADER]: t } } : init);
  }

  // The token ran out (15 min), the code was nollställd, or the setting was
  // switched on since the page loaded: the code step again.
  function pinNeeded(err: unknown): boolean {
    if (!(err instanceof ApiError) || err.code !== "terminal-pin-required" || !employee) return false;
    setPinRequired(true);
    void askForPin(employee, "Ange din kod igen.");
    return true;
  }

  async function identify(found: EmployeeDirectoryEntry) {
    setPin(null);
    setPinText("");
    setEmployee(found);
    await refresh();
  }

  async function askForPin(found: EmployeeDirectoryEntry, message?: string) {
    token.current = null;
    try {
      const status = await apiFetch<{ pinSet: boolean; lockedUntil: string | null }>(`/api/v1/employees/${found.id}/terminal-pin`);
      if (status.lockedUntil) {
        signOut();
        setError(lockedText(status.lockedUntil));
        return;
      }
      setPinText("");
      setPin({ employee: found, mode: status.pinSet ? "enter" : "choose" });
      setError(message ?? null);
    } catch (err) {
      signOut();
      setError(apiErrorMessage(err, "Koden kunde inte kontrolleras."));
    }
  }

  // Byt anställd (and a locked code): back to the number, nothing kept.
  function signOut() {
    token.current = null;
    setEmployee(null);
    setPin(null);
    setPinText("");
    setNotice(null);
    setError(null);
    setSelected([]);
    setOpenSessions(null);
    setOpenAttendance(null);
  }

  async function submitNumber(e: FormEvent) {
    e.preventDefault();
    const typed = numberText.trim();
    if (!typed || busy) return;
    setError(null);
    setBusy(true);
    try {
      let found = findEmployeeByNumber(employees, typed);
      if (!found) {
        // Someone hired (or made active) since the page loaded.
        try {
          const fresh = (await apiFetch<EmployeeDirectoryEntry[]>("/api/v1/employees/directory")).filter((x) => x.active);
          setEmployees(fresh);
          found = findEmployeeByNumber(fresh, typed);
        } catch {
          // keep the list loaded with the page
        }
      }
      if (!found) {
        setError(`Inget anställningsnummer matchar ${typed}.`);
        return;
      }
      try {
        window.localStorage.setItem(REMEMBERED_NUMBER_KEY, typed);
      } catch {
        // not remembered — typed again next time
      }
      if (pinRequired) await askForPin(found);
      else await identify(found);
    } finally {
      setBusy(false);
    }
  }

  async function submitPin(e: FormEvent) {
    e.preventDefault();
    if (!pin || busy) return;
    const { employee: found, mode } = pin;
    if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pinText)) {
      setError(`Koden ska vara ${PIN_LENGTH} siffror.`);
      return;
    }
    const code = pinText;
    setPinText("");
    setError(null);
    if (mode === "choose") {
      setPin({ employee: found, mode: "repeat", first: code });
      return;
    }
    if (mode === "repeat" && code !== pin.first) {
      setError("Koderna var inte lika — välj en kod igen.");
      setPin({ employee: found, mode: "choose" });
      return;
    }
    setBusy(true);
    try {
      const proof = await apiFetch<{ token: string; expiresAt: string }>(
        `/api/v1/employees/${found.id}/terminal-pin${mode === "enter" ? "/verify" : ""}`,
        { method: "POST", body: JSON.stringify({ pin: code }) },
      );
      token.current = proof.token;
      if (mode === "repeat") setNotice({ text: "Koden är vald." });
      await identify(found);
    } catch (err) {
      const errCode = err instanceof ApiError ? err.code : undefined;
      if (errCode === "terminal-pin-locked") {
        signOut();
        setError(apiErrorMessage(err, "Koden är spärrad."));
      } else if (errCode === "terminal-pin-not-set") {
        setPin({ employee: found, mode: "choose" });
        setError("Koden har nollställts — välj en ny kod.");
      } else if (errCode === "terminal-pin-already-set") {
        setPin({ employee: found, mode: "enter" });
        setError(apiErrorMessage(err, "En kod är redan vald."));
      } else {
        if (mode === "repeat") setPin({ employee: found, mode: "choose" });
        setError(apiErrorMessage(err, "Koden kunde inte kontrolleras."));
      }
    } finally {
      setBusy(false);
    }
  }

  function goHome() {
    if (openedFromHome.current) {
      openedFromHome.current = false;
      router.back();
    } else {
      router.replace(ROOT, { scroll: false });
    }
  }

  function openFromHome(href: string) {
    openedFromHome.current = true;
    setError(null);
    router.push(href);
  }

  // Starta: one stamp-in per checked operation, each refused by the server
  // unless the employee is present. A failure doesn't undo the others; the
  // failed ones stay checked on the list.
  async function startWork(operations: TerminalOperation[], kind?: TimeKind) {
    if (!employee || busy || operations.length === 0) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const started: TerminalOperation[] = [];
    const failed: TerminalOperation[] = [];
    let lastError: unknown = null;
    let notPresent = false;
    try {
      for (const operation of operations) {
        try {
          await employeeFetch("/api/v1/stamp-sessions", {
            method: "POST",
            body: JSON.stringify({
              employeeId: employee.id,
              moOperationId: operation.operationId,
              // The station the list showed (an operation moved since is refused).
              workCenterId: operation.workCenterId,
              requireAttendance: true,
              ...(kind ? { kind } : {}),
            }),
          });
          started.push(operation);
        } catch (err) {
          if (pinNeeded(err)) return;
          if (err instanceof ApiError && err.code === "not-present") {
            notPresent = true;
            break;
          }
          failed.push(operation);
          lastError = err;
        }
      }
      await refresh();
      if (notPresent) {
        // Gone home at the terminal since the list opened: the home view
        // shows the warning.
        setSelected([]);
        if (started.length > 0) setNotice({ text: `Instämplad på ${started.map(operationName).join(", ")}.` });
        goHome();
        return;
      }
      if (failed.length === 0) {
        setSelected([]);
        setNotice({ text: `Instämplad på ${started.map(operationName).join(", ")}.` });
        goHome();
        return;
      }
      setSelected(failed.map((op) => op.operationId));
      const reason = apiErrorMessage(lastError, "Instämplingen misslyckades.");
      setError(
        started.length === 0 && failed.length === 1
          ? reason
          : started.length === 0
            ? `Instämplingen misslyckades: ${failed.map(operationName).join(", ")}. ${reason}`
            : `Instämplingen misslyckades för ${failed.map(operationName).join(", ")}. Övriga är instämplade. ${reason}`,
      );
    } finally {
      setBusy(false);
    }
  }

  function stampedOut(session: StampSession, result: StopResult | null, quantityOk: number) {
    const serials = result?.receivedSerialNumbers ?? [];
    const reportId = result?.reportId ?? null;
    setNotice({
      text:
        `Utstämplad från ${session.manufacturingOrderNumber} op ${session.operationSequenceNo}.` +
        (serials.length > 0 ? ` Mottagna serienummer: ${compressSerialNumbers(serials)}.` : ""),
      // Pallkort for the reported quantity, as the terminal opens it — here a
      // link (a phone's popup blocker stops an opened window).
      palletCard:
        quantityOk > 0
          ? reportId
            ? `/api/v1/manufacturing-orders/${session.manufacturingOrderId}/reports/${reportId}/pallet-card`
            : `/api/v1/manufacturing-orders/${session.manufacturingOrderId}/operations/${session.moOperationId}/pallet-card?quantity=${quantityOk}`
          : undefined,
    });
    setError(null);
    void refresh();
    goHome();
  }

  // Ställ klart: the setup out with 0/0 and straight on to Produktion on the
  // same operation (the terminal's two calls). If the second fails the
  // person stands stamped out, with the error shown.
  async function setupDone(session: StampSession) {
    if (!employee || busy) return;
    setBusy(true);
    setError(null);
    try {
      try {
        await employeeFetch(`/api/v1/stamp-sessions/${session.id}/stop`, {
          method: "POST",
          body: JSON.stringify({ quantityOk: 0, quantityScrapped: 0 }),
        });
      } catch (err) {
        if (pinNeeded(err)) return;
        setError(apiErrorMessage(err, "Ställ klart misslyckades."));
        await refresh();
        return;
      }
      try {
        await employeeFetch("/api/v1/stamp-sessions", {
          method: "POST",
          body: JSON.stringify({
            employeeId: employee.id,
            moOperationId: session.moOperationId,
            kind: "run",
            requireAttendance: true,
            ...(session.workCenterId ? { workCenterId: session.workCenterId } : {}),
          }),
        });
        setNotice({ text: "Ställ klart — produktionen är instämplad." });
      } catch (err) {
        setError(apiErrorMessage(err, "Ställtiden sparades men instämplingen på produktion misslyckades."));
      }
      await refresh();
      goHome();
    } finally {
      setBusy(false);
    }
  }

  // --- Who is stamping ------------------------------------------------------

  if (pin) {
    return (
      <MobileScreen
        title="Stämpla"
        back="/mobil"
        bottom={
          <div className={styles.bottomRow}>
            <button type="button" className={styles.secondary} disabled={busy} onClick={signOut}>
              Avbryt
            </button>
            <button type="submit" form="mobile-stamp-pin" className={styles.primary} disabled={busy}>
              {busy ? "Kontrollerar…" : "OK"}
            </button>
          </div>
        }
      >
        {notice && <MobileNotice tone="ok">{notice.text}</MobileNotice>}
        <form id="mobile-stamp-pin" className={own.form} onSubmit={(e) => void submitPin(e)}>
          <div className={styles.field}>
            {/* No name on the code step (as at the terminal). */}
            <label className={styles.label} htmlFor="mobile-stamp-pin-field">
              {PIN_PROMPTS[pin.mode]}
            </label>
            <input
              id="mobile-stamp-pin-field"
              className={`${styles.input} ${own.code}`}
              type="password"
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="go"
              maxLength={PIN_LENGTH}
              autoFocus
              value={pinText}
              onChange={(e) => setPinText(e.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH))}
            />
          </div>
          {pin.mode !== "enter" && <p className={styles.muted}>Koden är fyra siffror. Du använder samma kod på stämpelterminalen.</p>}
          {error && <MobileNotice tone="error">{error}</MobileNotice>}
        </form>
      </MobileScreen>
    );
  }

  if (!employee) {
    return (
      <MobileScreen
        title="Stämpla"
        back="/mobil"
        bottom={
          <button type="submit" form="mobile-stamp-number" className={styles.primary} disabled={busy}>
            {busy ? "Söker…" : "Fortsätt"}
          </button>
        }
      >
        <p className={styles.muted}>
          Här stämplar du in och ut på arbeten. Närvaron stämplar du på stämpelterminalen — du måste vara instämplad där för att
          kunna stämpla arbete på telefonen.
        </p>
        <form id="mobile-stamp-number" className={own.form} onSubmit={(e) => void submitNumber(e)}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="mobile-stamp-number-field">
              Anställningsnummer
            </label>
            <input
              id="mobile-stamp-number-field"
              className={`${styles.input} ${own.code}`}
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="go"
              value={numberText}
              onChange={(e) => setNumberText(e.target.value)}
            />
          </div>
          {error && <MobileNotice tone="error">{error}</MobileNotice>}
        </form>
      </MobileScreen>
    );
  }

  // --- The employee's stamps ------------------------------------------------

  const loaded = openSessions !== null && openAttendance !== null;
  const presence: Presence | null = loaded ? presenceOf(openAttendance, employee.id, now) : null;
  const mine = openSessions ? ownStamps(openSessions, employee.id) : [];
  const present = presence?.kind === "present";

  if (present && view.kind === "start") {
    return (
      <StartScreen
        employee={employee}
        stations={stations}
        allowMultipleStamps={allowMultipleStamps}
        timeKindSplit={timeKindSplit}
        canStart={canStartWork(allowMultipleStamps, mine.length)}
        stampedOperationIds={new Set(mine.map((m) => m.moOperationId))}
        selected={selected}
        onSelected={setSelected}
        busy={busy}
        error={error}
        onStart={(operations, kind) => void startWork(operations, kind)}
        onBack={goHome}
        orderId={view.to ?? null}
      />
    );
  }

  if (present && view.kind === "out") {
    const session = mine.find((s) => s.id === view.sessionId);
    if (session) {
      return (
        <StampOutScreen
          key={session.id}
          session={session}
          othersStamping={othersStampingOnOperation(openSessions ?? [], session)}
          restSuggestStamp={restSuggestStamp}
          timeKindSplit={timeKindSplit}
          now={now}
          busy={busy}
          employeeFetch={employeeFetch}
          pinNeeded={pinNeeded}
          onStampedOut={(result, quantityOk) => stampedOut(session, result, quantityOk)}
          onGone={() => {
            setNotice({ text: "Stämplingen är redan utstämplad." });
            void refresh();
            goHome();
          }}
          onSetupDone={() => void setupDone(session)}
          onBack={goHome}
        />
      );
    }
  }

  const paused = mine.filter((s) => s.pausedAt !== null);

  return (
    <MobileScreen
      title="Stämpla"
      subtitle={`${employee.name} (${employee.employeeNumber})`}
      back={view.kind === "home" ? "/mobil" : ROOT}
      action={
        <button type="button" className={styles.textButton} onClick={signOut}>
          Byt
        </button>
      }
      bottom={
        present ? (
          canStartWork(allowMultipleStamps, mine.length) ? (
            <button type="button" className={styles.primary} onClick={() => openFromHome(`${ROOT}?starta=1`)}>
              Stämpla in på arbete
            </button>
          ) : (
            <p className={own.bottomHint}>Stämpla ut innan du börjar på nästa arbete.</p>
          )
        ) : undefined
      }
    >
      {notice && (
        <MobileNotice tone="ok">
          <span className={own.noticeText}>{notice.text}</span>
          {notice.palletCard && (
            <a href={notice.palletCard} target="_blank" rel="noopener" className={styles.textButton}>
              Pallkort
            </a>
          )}
        </MobileNotice>
      )}
      {error && <MobileNotice tone="error">{error}</MobileNotice>}
      {loadError && <MobileNotice tone="error">{loadError}</MobileNotice>}
      {view.kind === "out" && present && <MobileNotice tone="warn">Stämplingen finns inte längre bland dina pågående arbeten.</MobileNotice>}

      {presence === null && !loadError && <p className={styles.muted}>Läser dina stämplingar…</p>}

      {presence?.kind === "absent" && (
        <>
          <MobileNotice tone="warn">
            Du är inte instämplad som närvarande. Stämpla in närvaron på stämpelterminalen först — på telefonen stämplar du bara
            arbeten.
          </MobileNotice>
          {paused.length > 0 && (
            <p className={styles.muted}>
              {paused.length === 1 ? "Ditt pausade arbete fortsätter" : `Dina ${paused.length} pausade arbeten fortsätter`} när du
              stämplar in närvaron.
            </p>
          )}
          <button type="button" className={styles.secondary} onClick={() => void refresh()}>
            Uppdatera
          </button>
        </>
      )}

      {presence?.kind === "forgotten" && (
        <>
          <MobileNotice tone="warn">
            Din närvaro från {dayText(presence.startedAt)} är inte utstämplad. Ange när du gick hem på stämpelterminalen först.
          </MobileNotice>
          <button type="button" className={styles.secondary} onClick={() => void refresh()}>
            Uppdatera
          </button>
        </>
      )}

      {presence?.kind === "present" && (
        <>
          <p className={own.presence}>
            Närvarande sedan <strong>{clockText(presence.startedAt)}</strong>
          </p>
          {mine.length === 0 ? (
            <p className={styles.empty}>Du är inte instämplad på något arbete.</p>
          ) : (
            <MobileList label="Pågående arbete">
              {mine.map((session) => (
                <MobileRow
                  key={session.id}
                  onClick={() => openFromHome(`${ROOT}?ut=${session.id}`)}
                  title={`${session.manufacturingOrderNumber} · op ${session.operationSequenceNo}`}
                  sub={session.articleName}
                  note={
                    <>
                      {session.workCenterName}
                      {session.kind ? ` · ${KIND_LABELS[session.kind]}` : ""}
                    </>
                  }
                  end={<span className={own.elapsed}>{formatElapsed(session, now)}</span>}
                />
              ))}
            </MobileList>
          )}
          {mine.length > 0 && <p className={styles.muted}>Tryck på ett arbete för att stämpla ut.</p>}
        </>
      )}
    </MobileScreen>
  );
}

// --- Stämpla in på arbete: the terminal's operation list --------------------

function StartScreen({
  employee,
  stations,
  allowMultipleStamps,
  timeKindSplit,
  canStart,
  stampedOperationIds,
  selected,
  onSelected,
  busy,
  error,
  onStart,
  onBack,
  orderId,
}: {
  employee: EmployeeDirectoryEntry;
  stations: TerminalStation[];
  allowMultipleStamps: boolean;
  timeKindSplit: boolean;
  canStart: boolean;
  // The employee's own open work: those operations can't be started again.
  stampedOperationIds: Set<string>;
  selected: string[];
  onSelected: (ids: string[]) => void;
  busy: boolean;
  error: string | null;
  onStart: (operations: TerminalOperation[], kind?: TimeKind) => void;
  onBack: () => void;
  // Only this tillverkningsorder's operations (the TO card's Stämpla) —
  // on every resource, until Visa alla.
  orderId: string | null;
}) {
  const myStationIds = useMemo(() => {
    const known = new Set(stations.map((s) => s.id));
    return employee.defaultWorkCenterIds.filter((id) => known.has(id));
  }, [employee, stations]);
  const [onlyOrder, setOnlyOrder] = useState(orderId);
  const [station, setStation] = useState(() => (!orderId && myStationIds.length > 0 ? MY_STATIONS : ""));
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"planned" | "urgent">("planned");
  const [rows, setRows] = useState<TerminalOperation[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const request = useRef(0);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  useEffect(() => {
    const seq = ++request.current;
    setLoadError(null);
    apiFetch<{ rows: TerminalOperation[] }>(`/api/v1/terminal/operations${stationQuery(station, myStationIds)}`)
      .then((res) => {
        if (seq !== request.current) return;
        setRows(res.rows);
        // A checked operation that is no longer listed is dropped.
        const listed = new Set(res.rows.map((r) => r.operationId));
        const kept = selectedRef.current.filter((id) => listed.has(id));
        if (kept.length !== selectedRef.current.length) onSelected(kept);
      })
      .catch((err) => {
        if (seq === request.current) setLoadError(apiErrorMessage(err, "Kunde inte läsa operationerna"));
      });
  }, [station, myStationIds, onSelected]);

  const orderRows = useMemo(() => (rows && onlyOrder ? rows.filter((r) => r.manufacturingOrderId === onlyOrder) : rows), [rows, onlyOrder]);
  const shown = useMemo(
    () => (orderRows ? sortTerminalOperations(filterTerminalOperations(orderRows, { onlyReady: false, search }), sort) : []),
    [orderRows, search, sort],
  );
  // Starta starts the checked rows the list shows (the terminal's rule).
  const selection = splitSelection(
    shown.filter((r) => !stampedOperationIds.has(r.operationId)),
    new Set(selected.filter((id) => !stampedOperationIds.has(id))),
  );

  function toggle(operationId: string) {
    onSelected(toggleChoice(selected, operationId, allowMultipleStamps));
  }

  // A scanned TO number ends with Enter: a single match is checked.
  function pickSingle(text: string) {
    if (!orderRows) return;
    const one = singleMatch(filterTerminalOperations(orderRows, { onlyReady: false, search: text }));
    if (one && !selected.includes(one.operationId)) toggle(one.operationId);
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    pickSingle(search);
  }

  const count = selection.start.length;
  const startDisabled = busy || count === 0 || !canStart;

  return (
    <MobileScreen
      title="Stämpla in på arbete"
      subtitle={rows === null ? "Läser operationer…" : `${shown.length} av ${rows.length} operationer`}
      back={ROOT}
      bottom={
        timeKindSplit ? (
          <div className={styles.bottomRow}>
            <button type="button" className={styles.secondary} disabled={startDisabled} onClick={() => onStart(selection.start, "setup")}>
              Starta ställ
            </button>
            <button type="button" className={styles.primary} disabled={startDisabled} onClick={() => onStart(selection.start, "run")}>
              Starta produktion
            </button>
          </div>
        ) : (
          <button type="button" className={styles.primary} disabled={startDisabled} onClick={() => onStart(selection.start)}>
            {busy ? "Stämplar in…" : count > 1 ? `Starta ${count} valda` : "Starta"}
          </button>
        )
      }
    >
      {!canStart && <MobileNotice tone="warn">Stämpla ut innan du börjar på nästa arbete.</MobileNotice>}
      {onlyOrder && orderRows !== null && (
        <div className={own.orderFilter}>
          <span>
            {orderRows.length > 0
              ? `Visar operationerna på ${orderRows[0]!.orderNumber}.`
              : "Tillverkningsordern har inga operationer att stämpla in på."}
          </span>
          <button type="button" className={styles.textButton} onClick={() => setOnlyOrder(null)}>
            Visa alla
          </button>
        </div>
      )}
      {error && <MobileNotice tone="error">{error}</MobileNotice>}
      {loadError && <MobileNotice tone="error">{loadError}</MobileNotice>}

      <div className={own.searchRow}>
        <input
          type="search"
          className={styles.input}
          aria-label="Sök eller skanna"
          placeholder="Sök eller skanna TO-nummer, artikel…"
          enterKeyHint="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={onSearchKey}
        />
        <button type="button" className={`${styles.secondary} ${styles.small}`} onClick={() => setCameraOpen(true)} aria-label="Kamera">
          <Camera size={20} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.fieldRow}>
        <select aria-label="Resurs" className={styles.select} value={station} onChange={(e) => setStation(e.target.value)}>
          {myStationIds.length > 0 && <option value={MY_STATIONS}>Mina resurser</option>}
          <option value="">Alla resurser</option>
          {stations.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} {s.name}
            </option>
          ))}
        </select>
        <select aria-label="Sortera" className={styles.select} value={sort} onChange={(e) => setSort(e.target.value as "planned" | "urgent")}>
          <option value="planned">Planerad dag</option>
          <option value="urgent">Färdigdatum</option>
        </select>
      </div>

      {rows === null && !loadError && <p className={styles.muted}>Läser operationer…</p>}
      {rows !== null && shown.length === 0 && (
        <p className={styles.empty}>{search ? "Inga operationer matchar sökningen." : "Inga operationer att stämpla in på."}</p>
      )}
      {shown.length > 0 && (
        <div className={styles.list} role="group" aria-label="Operationer">
          {shown.map((row) => {
            const stamped = stampedOperationIds.has(row.operationId);
            const checked = !stamped && selected.includes(row.operationId);
            const p = rowProgress(row);
            return (
              <button
                key={row.operationId}
                type="button"
                role={allowMultipleStamps ? "checkbox" : "radio"}
                aria-checked={checked}
                disabled={stamped}
                className={`${styles.row} ${checked ? own.rowChecked : ""} ${stamped ? own.rowStamped : ""}`}
                onClick={() => toggle(row.operationId)}
              >
                <span className={own.checkMark} data-checked={checked} data-round={!allowMultipleStamps} aria-hidden="true">
                  {checked && <Check size={16} strokeWidth={3} />}
                </span>
                <span className={styles.rowMain}>
                  <span className={styles.rowTitle}>
                    {operationName(row)}
                    {row.description ? ` ${row.description}` : ""}
                  </span>
                  <span className={styles.rowSub}>
                    {row.articleNumber} {row.articleName}
                  </span>
                  <span className={styles.rowNote}>
                    {stamped ? (
                      "Du är instämplad här"
                    ) : (
                      <>
                        {row.workCenterCode} {row.workCenterName}
                        {row.plannedStartDate && (
                          <>
                            {" "}
                            · Planerad <span className={own.nowrap}>{row.plannedStartDate}</span>
                          </>
                        )}
                      </>
                    )}
                  </span>
                </span>
                <span className={styles.rowEnd}>
                  <span className={own.progress}>
                    {formatQuantity(p.ok)} / {formatQuantity(p.remaining)}
                  </span>
                  <StatusPill status={READINESS_TONE[row.readiness]} label={readinessLabel(row)} compact />
                </span>
              </button>
            );
          })}
        </div>
      )}
      {shown.length > 0 && <p className={styles.muted}>Siffrorna är Klart / Kvar.</p>}
      {selection.hiddenCount > 0 && (
        <p className={styles.muted}>
          {selection.hiddenCount === 1 ? "En vald operation syns inte" : `${selection.hiddenCount} valda operationer syns inte`} med
          sökningen och startas inte.
        </p>
      )}
      <button type="button" className={styles.textButton} onClick={onBack}>
        Tillbaka till dina stämplingar
      </button>

      <Modal open={cameraOpen} onClose={() => setCameraOpen(false)} title="Skanna med kameran">
        <CameraScanner
          onDecoded={(code) => {
            setCameraOpen(false);
            const text = code.trim();
            setSearch(text);
            pickSingle(text);
          }}
        />
      </Modal>
    </MobileScreen>
  );
}

// --- Stämpla ut ---------------------------------------------------------------

function StampOutScreen({
  session,
  othersStamping,
  restSuggestStamp,
  timeKindSplit,
  now,
  busy: parentBusy,
  employeeFetch,
  pinNeeded,
  onStampedOut,
  onGone,
  onSetupDone,
  onBack,
}: {
  session: StampSession;
  othersStamping: boolean;
  restSuggestStamp: boolean;
  timeKindSplit: boolean;
  now: number;
  busy: boolean;
  employeeFetch: <T>(path: string, init?: RequestInit) => Promise<T>;
  pinNeeded: (err: unknown) => boolean;
  onStampedOut: (result: StopResult | null, quantityOk: number) => void;
  onGone: () => void;
  onSetupDone: () => void;
  onBack: () => void;
}) {
  const progress = operationProgress(session.orderQuantity, session.operationQuantityCompleted, session.operationQuantityScrapped);
  // Rest som förslag i antalsfältet → Stämpling: Antal OK starts with Kvar —
  // unless someone else stamps on the same operation (the terminal's rule).
  const rest = stampRestSuggestion({ enabled: restSuggestStamp, remaining: progress.remaining, othersStamping });
  const [quantityOk, setQuantityOk] = useState(rest.value);
  const [quantityScrapped, setQuantityScrapped] = useState("");
  const scrapReasonOptions = useScrapReasons();
  const scrapReasonRegister = scrapReasonOptions !== null && scrapReasonOptions.length > 0;
  const [scrapReasonId, setScrapReasonId] = useState("");
  const [scrapReason, setScrapReason] = useState("");
  const [markDone, setMarkDone] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const working = busy || parentBusy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (working) return;
    const request = stampOutRequest(
      { quantityOk, quantityScrapped, scrapReasonId, scrapReason, note, markDone },
      { scrapReasonRegister },
    );
    if ("error" in request) {
      setError(request.error);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      // Materialbrist i läget Varna: the app's question, then Rapportera ändå.
      const result = await runWithShortageConfirm((allowMaterialShortage) =>
        employeeFetch<StopResult | null>(`/api/v1/stamp-sessions/${session.id}/stop`, {
          method: "POST",
          body: JSON.stringify({ ...request.body, allowMaterialShortage }),
        }),
      );
      if (result === null) {
        setBusy(false);
        return;
      }
      onStampedOut(result, request.body.quantityOk);
    } catch (err) {
      setBusy(false);
      if (pinNeeded(err)) return;
      // Stamped out elsewhere (the operation turned done, regel 10).
      if (err instanceof ApiError && err.code === "stamp-session-already-stopped") return onGone();
      setError(apiErrorMessage(err, "Utstämplingen misslyckades."));
    }
  }

  return (
    <MobileScreen
      title="Stämpla ut"
      subtitle={`${session.manufacturingOrderNumber} op ${session.operationSequenceNo}`}
      back={ROOT}
      bottom={
        <div className={styles.bottomRow}>
          <button type="button" className={styles.secondary} disabled={working} onClick={onBack}>
            Avbryt
          </button>
          <button type="submit" form="mobile-stamp-out" className={styles.primary} disabled={working}>
            {busy ? "Stämplar ut…" : "Stämpla ut"}
          </button>
        </div>
      }
    >
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>
          {session.manufacturingOrderNumber} · op {session.operationSequenceNo}
        </h2>
        <span className={own.strong}>{session.articleName}</span>
        <span className={styles.muted}>
          {session.workCenterName}
          {session.kind ? ` · ${KIND_LABELS[session.kind]}` : ""} · instämplad {clockText(session.startedAt)} ·{" "}
          <span className={own.elapsed}>{formatElapsed(session, now)}</span>
        </span>
        {session.packingInstructions && <span className={own.packing}>📦 {session.packingInstructions}</span>}
      </section>

      <div className={styles.numbers}>
        <div className={styles.numberBox}>
          <span className={own.numberLabel}>Planerat</span>
          <div className={styles.numberValue}>{formatQuantity(progress.planned)}</div>
        </div>
        <div className={styles.numberBox}>
          <span className={own.numberLabel}>Klart</span>
          <div className={styles.numberValue}>{formatQuantity(progress.ok)}</div>
        </div>
        <div className={styles.numberBox}>
          <span className={own.numberLabel}>Kvar</span>
          <div className={styles.numberValue}>{formatQuantity(progress.remaining)}</div>
        </div>
      </div>
      {progress.scrapped > 0 && <p className={styles.muted}>Kasserat hittills {formatQuantity(progress.scrapped)}</p>}

      <form id="mobile-stamp-out" className={own.form} onSubmit={(e) => void submit(e)}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="mobile-stamp-ok">
            Antal OK
          </label>
          <MobileStepper id="mobile-stamp-ok" value={quantityOk} onChange={setQuantityOk} disabled={working} />
          {rest.othersStamping && <span className={styles.muted}>Antal OK är tomt eftersom någon annan också stämplar på operationen.</span>}
        </div>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="mobile-stamp-scrap">
            Kasserat
          </label>
          <MobileStepper id="mobile-stamp-scrap" value={quantityScrapped} onChange={setQuantityScrapped} disabled={working} />
        </div>
        {(Number(quantityScrapped) || 0) > 0 && (
          <div className={own.touchField}>
            <ScrapReasonFields
              idPrefix="mobile-stamp"
              reasons={scrapReasonOptions}
              reasonId={scrapReasonId}
              text={scrapReason}
              onReasonId={setScrapReasonId}
              onText={setScrapReason}
            />
          </div>
        )}

        <label className={styles.check}>
          <input type="checkbox" checked={markDone} disabled={working} onChange={(e) => setMarkDone(e.target.checked)} />
          Operationen är klar
        </label>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="mobile-stamp-note">
            Anteckning (valfritt)
          </label>
          <input id="mobile-stamp-note" className={styles.input} value={note} disabled={working} onChange={(e) => setNote(e.target.value)} />
        </div>

        {error && <MobileNotice tone="error">{error}</MobileNotice>}

        {timeKindSplit && session.kind === "setup" && !session.pausedAt && (
          <button type="button" className={styles.secondary} disabled={working} onClick={onSetupDone}>
            Ställ klart — fortsätt med produktion
          </button>
        )}
      </form>
    </MobileScreen>
  );
}
