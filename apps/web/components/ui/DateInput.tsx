"use client";

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type FocusEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { apiFetch } from "../../lib/api";
import { stockholmToday } from "../../lib/date";
import {
  type CalendarHoliday,
  DATE_HINT,
  addMonths,
  calendarHolidays,
  clampDate,
  dateValidityMessage,
  dayTitle,
  gridYears,
  isIsoDate,
  isSelectable,
  monthGrid,
  monthTitle,
  moveByKey,
  parseDateText,
  resolvedText,
  WEEKDAY_LETTERS,
  weekdayName,
} from "../../lib/dateInput";
import { Button } from "./Button";
import type { FieldSize } from "./Field";
import { Input } from "./Field";
import styles from "./DateInput.module.css";

// Datumväljaren (Nav som program 2, förslag 5; användarens val 2026-11-28):
// every date field in Nav — `type="date"` appears nowhere else
// (web-date-input.test.ts). The field holds "" or YYYY-MM-DD as before; what
// is typed is read by lib/dateInput.ts (2026-12-21, v52, +5, 21/12 …), the
// calendar has week numbers, Monday first, and marks weekends and the
// holiday register's days. A typed text that is a date is passed on at once
// (like the browser's own field, so Ctrl+S and a button's click see it) and
// written out as the date when the field is left; Enter writes it out
// without submitting the form, so what it became is seen first. On a touch
// screen without a mouse the phone's own picker is used.

type DateInputProps = {
  id?: string;
  // For a form read with FormData: a hidden input carries the date.
  name?: string;
  // Controlled ("" or YYYY-MM-DD) …
  value?: string;
  // … or not (with `name`).
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  // false: the date is passed on only when the field is left, Enter is
  // pressed or a day is picked — for a field that navigates or fetches on
  // every change (a list's date filter), not at each reading while typing.
  live?: boolean;
  onBlur?: (e: FocusEvent<HTMLInputElement>) => void;
  min?: string;
  max?: string;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  size?: FieldSize;
  className?: string;
  title?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
};

const sizeClass: Record<FieldSize, string | undefined> = { xs: styles.sizeXs, sm: styles.sizeSm, md: styles.sizeMd };

// A touch screen without a mouse (a phone, a tablet): the phone's own date
// wheel beats a small calendar. Decided after hydration (false on the server).
const TOUCH_ONLY = "(hover: none) and (pointer: coarse)";
const subscribeTouch = (onChange: () => void) => {
  const query = window.matchMedia(TOUCH_ONLY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const useTouchOnly = (): boolean =>
  useSyncExternalStore(
    subscribeTouch,
    () => window.matchMedia(TOUCH_ONLY).matches,
    () => false,
  );

// The holiday register (GET /holidays, read by every office user), one
// request per calendar year for the page's lifetime; a failure marks nothing.
type HolidayRow = { date: string; name: string; dayScheduleId: string | null };
const holidayCache = new Map<number, Promise<Map<string, CalendarHoliday>>>();
function loadHolidays(year: number): Promise<Map<string, CalendarHoliday>> {
  let pending = holidayCache.get(year);
  if (!pending) {
    pending = apiFetch<HolidayRow[]>(`/api/v1/holidays?year=${year}`)
      .then(calendarHolidays)
      .catch(() => new Map<string, CalendarHoliday>());
    holidayCache.set(year, pending);
  }
  return pending;
}

// The calendar is a popover (top layer) placed with position: fixed under
// the field — above it when there is more room there — like SearchPicker:
// a table's overflow, a dialog or a container query would clip or capture
// an absolutely placed one. It follows the field on scroll and resize.
const GAP = 4;
const MARGIN = 8;
function placeCalendar(anchor: HTMLElement, calendar: HTMLElement) {
  const rect = anchor.getBoundingClientRect();
  const viewHeight = document.documentElement.clientHeight;
  const viewWidth = document.documentElement.clientWidth;
  const height = calendar.offsetHeight;
  const width = calendar.offsetWidth;
  const below = viewHeight - rect.bottom - GAP - MARGIN;
  const above = rect.top - GAP - MARGIN;
  const up = below < height && above > below;
  calendar.style.top = up ? "auto" : `${rect.bottom + GAP}px`;
  calendar.style.bottom = up ? `${viewHeight - rect.top + GAP}px` : "auto";
  calendar.style.left = `${Math.max(MARGIN, Math.min(rect.left, viewWidth - width - MARGIN))}px`;
  calendar.style.visibility = rect.bottom < 0 || rect.top > viewHeight ? "hidden" : "";
}

export function DateInput({
  id,
  name,
  value: controlledValue,
  defaultValue = "",
  onValueChange,
  live = true,
  onBlur,
  min,
  max,
  required,
  disabled,
  readOnly,
  autoFocus,
  size,
  className,
  title,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
}: DateInputProps) {
  const touchOnly = useTouchOnly();
  const [ownValue, setOwnValue] = useState(defaultValue);
  const value = controlledValue ?? ownValue;
  const bounds = { min: min || null, max: max || null };

  // What the field shows. It follows the value, except when the text already
  // stands for it: a typed "v52" for its Monday, a text that is no date for
  // the empty value it gave.
  const [text, setText] = useState(value);
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    if ((parseDateText(text, stockholmToday(), bounds) ?? "") !== value) setText(value);
  }

  const [open, setOpen] = useState(false);
  // The calendar's keyboard day and the month it shows.
  const [active, setActive] = useState("");
  const [gridFocus, setGridFocus] = useState(false);
  const [holidays, setHolidays] = useState<Map<string, CalendarHoliday>>(new Map());

  const wrapRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const calendarId = useId();

  const emit = (next: string) => {
    if (controlledValue === undefined) setOwnValue(next);
    if (next !== value) onValueChange?.(next);
  };

  // The browser's own check (submit, :invalid) gets the reading's problem.
  const parsed = text.trim() ? parseDateText(text, stockholmToday(), bounds) : null;
  const problem = dateValidityMessage(text, parsed, bounds);
  useEffect(() => {
    inputRef.current?.setCustomValidity(problem);
  }, [problem, touchOnly]);

  function startDay(): string {
    return clampDate(parsed ?? (isIsoDate(value) ? value : stockholmToday()), bounds);
  }

  function openCalendar(focusGrid: boolean, start = startDay()) {
    if (disabled || readOnly) return;
    if (!open) setActive(start);
    setOpen(true);
    setGridFocus(focusGrid);
  }

  function closeCalendar(refocus: boolean) {
    setOpen(false);
    setGridFocus(false);
    if (refocus) inputRef.current?.focus();
  }

  // Writes a reading out as the date ("v52" → 2026-12-21); text that is no
  // date stays, marked, and the field's value is then empty.
  function writeOut() {
    if (!text.trim()) return;
    if (parsed) {
      if (text !== parsed) setText(parsed);
      emit(parsed);
    } else {
      emit("");
    }
  }

  function pick(date: string) {
    if (!isSelectable(date, bounds)) return;
    setText(date);
    emit(date);
    closeCalendar(true);
  }

  function onType(next: string) {
    setText(next);
    if (!next.trim()) {
      emit("");
      return;
    }
    const reading = parseDateText(next, stockholmToday(), bounds);
    if (reading) {
      if (live) emit(reading);
      setActive(clampDate(reading, bounds));
    }
    if (!open) openCalendar(false, reading ? clampDate(reading, bounds) : startDay());
  }

  function onInputKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      openCalendar(true);
    } else if (e.key === "Tab" && open) {
      // Tab leaves the field, not into the calendar after it: closed before
      // the browser moves the focus.
      flushSync(() => closeCalendar(false));
    } else if (e.key === "Escape" && open) {
      // Not the dialog's Escape: only the calendar closes.
      e.preventDefault();
      e.stopPropagation();
      closeCalendar(false);
    } else if (e.key === "Enter" && parsed && (text.trim() !== parsed || parsed !== value)) {
      // "v52" + Enter writes the date; the next Enter submits.
      e.preventDefault();
      writeOut();
      closeCalendar(false);
    } else if (e.key === "Enter" && open) {
      closeCalendar(false);
    }
  }

  function onGridKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeCalendar(true);
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(active);
      return;
    }
    const next = moveByKey(active, e.key, e.shiftKey);
    if (next) {
      e.preventDefault();
      setActive(next);
    }
  }

  // Leaving the field and its calendar: write out and close.
  function onWrapBlur(e: FocusEvent<HTMLSpanElement>) {
    if (wrapRef.current?.contains(e.relatedTarget as Node | null)) return;
    writeOut();
    setOpen(false);
    setGridFocus(false);
  }

  // Into the top layer when it opens (a browser without popovers keeps the
  // fixed calendar), placed again as the month changes.
  const viewYear = Number(active.slice(0, 4));
  const viewMonth = Number(active.slice(5, 7));
  useLayoutEffect(() => {
    const calendar = calendarRef.current;
    const wrap = wrapRef.current;
    if (!open || !calendar || !wrap) return;
    if (typeof calendar.showPopover === "function" && !calendar.matches(":popover-open")) calendar.showPopover();
    placeCalendar(wrap, calendar);
  }, [open, viewYear, viewMonth]);

  useEffect(() => {
    if (!open) return;
    const follow = () => {
      if (wrapRef.current && calendarRef.current) placeCalendar(wrapRef.current, calendarRef.current);
    };
    // A click outside closes it (a manual popover has no light dismiss).
    const outside = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node | null)) {
        writeOut();
        closeCalendar(false);
      }
    };
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", follow);
      document.removeEventListener("pointerdown", outside, true);
    };
  });

  // The keyboard day keeps the focus while the calendar has it.
  useEffect(() => {
    if (!open || !gridFocus) return;
    calendarRef.current?.querySelector<HTMLButtonElement>(`button[data-date="${active}"]`)?.focus();
  }, [open, gridFocus, active]);

  useEffect(() => {
    if (!open || !viewYear) return;
    let cancelled = false;
    void Promise.all(gridYears(viewYear, viewMonth).map(loadHolidays)).then((maps) => {
      if (!cancelled) setHolidays(new Map(maps.flatMap((m) => [...m])));
    });
    return () => {
      cancelled = true;
    };
  }, [open, viewYear, viewMonth]);

  const wrapClass = [styles.wrap, size ? sizeClass[size] : "", className].filter(Boolean).join(" ");
  const hidden = name ? <input type="hidden" name={name} value={value} /> : null;

  if (touchOnly) {
    return (
      <span className={wrapClass}>
        <Input
          id={id}
          type="date"
          className={styles.native}
          value={value}
          onChange={(e) => {
            setText(e.target.value);
            emit(e.target.value);
          }}
          onBlur={onBlur}
          min={min}
          max={max}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          autoFocus={autoFocus}
          title={title}
          aria-label={ariaLabel}
          aria-describedby={ariaDescribedBy}
        />
        {hidden}
      </span>
    );
  }

  const today = open ? stockholmToday() : "";
  const grid = open ? monthGrid(viewYear, viewMonth) : [];
  const selected = parsed ?? (isIsoDate(value) ? value : "");
  const goMonth = (months: number) => setActive(addMonths(active, months));

  return (
    <span className={wrapClass} ref={wrapRef} onBlur={onWrapBlur}>
      <Input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? calendarId : undefined}
        aria-invalid={problem ? true : undefined}
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        autoComplete="off"
        spellCheck={false}
        placeholder="åååå-mm-dd"
        title={title ?? DATE_HINT}
        className={styles.field}
        value={text}
        onChange={(e) => onType(e.target.value)}
        onKeyDown={onInputKeyDown}
        onClick={() => openCalendar(false)}
        onBlur={onBlur}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        autoFocus={autoFocus}
        data-date-input=""
      />
      {!disabled && !readOnly && (
        <button
          type="button"
          className={styles.button}
          tabIndex={-1}
          aria-label="Öppna kalendern"
          title="Öppna kalendern (↓)"
          // The focus stays in the field.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (open ? closeCalendar(true) : (openCalendar(false), inputRef.current?.focus()))}
        >
          <CalendarDays size={16} aria-hidden />
        </button>
      )}
      {hidden}
      {open && (
        <div
          ref={calendarRef}
          id={calendarId}
          className={styles.calendar}
          popover="manual"
          role="dialog"
          aria-label="Välj datum"
          // A mouse click inside keeps the focus where it is (the field), so
          // typing and Tab go on from there.
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className={styles.head}>
            <button type="button" className={styles.navButton} tabIndex={-1} aria-label="Föregående månad" title="Föregående månad (PgUp)" onClick={() => goMonth(-1)}>
              <ChevronLeft size={16} aria-hidden />
            </button>
            <span className={styles.title} aria-live="polite">
              {monthTitle(viewYear, viewMonth)}
            </span>
            <button type="button" className={styles.navButton} tabIndex={-1} aria-label="Nästa månad" title="Nästa månad (PgDn)" onClick={() => goMonth(1)}>
              <ChevronRight size={16} aria-hidden />
            </button>
          </div>
          <table className={styles.grid} role="grid" onKeyDown={onGridKeyDown}>
            <thead>
              <tr>
                <th scope="col" className={styles.weekHead} title="Vecka">
                  v
                </th>
                {WEEKDAY_LETTERS.map((letter, i) => (
                  <th key={i} scope="col" title={weekdayName(i + 1)}>
                    {letter}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grid.map((week) => (
                <tr key={week.days[0]!.date}>
                  <th scope="row" className={styles.week}>
                    {week.week}
                  </th>
                  {week.days.map((day) => {
                    const holiday = holidays.get(day.date);
                    const selectable = isSelectable(day.date, bounds);
                    return (
                      <td key={day.date} role="gridcell" aria-selected={day.date === selected}>
                        <button
                          type="button"
                          className={styles.day}
                          data-date={day.date}
                          data-out={day.inMonth ? undefined : ""}
                          data-off={day.weekday >= 6 || holiday?.fullDay ? "" : undefined}
                          data-reduced={holiday && !holiday.fullDay ? "" : undefined}
                          data-today={day.date === today ? "" : undefined}
                          data-selected={day.date === selected ? "" : undefined}
                          aria-current={day.date === today ? "date" : undefined}
                          aria-disabled={selectable ? undefined : true}
                          tabIndex={day.date === active ? 0 : -1}
                          title={dayTitle(day.date, holiday)}
                          onClick={() => pick(day.date)}
                          onFocus={() => {
                            setGridFocus(true);
                            if (day.date !== active) setActive(day.date);
                          }}
                        >
                          {day.day}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p className={styles.hint} data-problem={problem ? "" : undefined}>
            {resolvedText(text, parsed, bounds)}
          </p>
          <div className={styles.foot}>
            <Button type="button" variant="ghost" size="small" onClick={() => pick(clampDate(stockholmToday(), bounds))} disabled={!isSelectable(clampDate(stockholmToday(), bounds), bounds)}>
              I dag
            </Button>
            {!required && (
              <Button
                type="button"
                variant="ghost"
                size="small"
                onClick={() => {
                  setText("");
                  emit("");
                  closeCalendar(true);
                }}
              >
                Töm
              </Button>
            )}
          </div>
        </div>
      )}
    </span>
  );
}
