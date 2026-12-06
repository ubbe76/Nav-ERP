"use client";

import { Minus, Plus } from "lucide-react";
import { round4 } from "../../lib/format";
import styles from "./Mobile.module.css";

// The quantity field of the mobile part: − field + with the unit after it.
// The value is the field's text as the desktop routines keep it ("" is
// empty, never 0; a dot decimal like "1.5" — type="number" gives that
// whatever the phone's keyboard shows); − and + step by 1 from what the text
// reads as and never below 0. Quantities follow the numeric-field rule
// (CLAUDE.md): min="0" step="any", the server refuses what it must.
export function MobileStepper({
  id,
  value,
  onChange,
  unit,
  label,
  disabled,
  step = 1,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  unit?: string;
  // aria-label for the field when no <label htmlFor> names it.
  label?: string;
  disabled?: boolean;
  step?: number;
}) {
  const current = Number(value);
  const numeric = Number.isFinite(current) ? current : 0;

  function stepBy(delta: number) {
    const next = Math.max(0, round4(numeric + delta));
    onChange(String(next));
  }

  return (
    <div className={styles.stepper}>
      <button
        type="button"
        className={styles.stepButton}
        aria-label="Ett mindre"
        disabled={disabled || numeric <= 0}
        onClick={() => stepBy(-step)}
      >
        <Minus size={20} strokeWidth={2.2} aria-hidden="true" />
      </button>
      <input
        id={id}
        className={styles.stepInput}
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        autoComplete="off"
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" className={styles.stepButton} aria-label="Ett till" disabled={disabled} onClick={() => stepBy(step)}>
        <Plus size={20} strokeWidth={2.2} aria-hidden="true" />
      </button>
      {unit && <span className={styles.stepUnit}>{unit}</span>}
    </div>
  );
}
