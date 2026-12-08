"use client";

import styles from "./ListTabs.module.css";

// A list's tabs above its toolbar — the caller owns what each tab means in
// the address (Leverantörsfakturor's stage param) and which one is active
// (null = none, e.g. a filter chosen in the narrow list that is no tab's).
export function ListTabs({
  tabs,
  active,
  onSelect,
  ariaLabel,
}: {
  tabs: { key: string; label: string }[];
  active: string | null;
  onSelect: (key: string) => void;
  ariaLabel: string;
}) {
  return (
    <div className={styles.strip} role="tablist" aria-label={ariaLabel}>
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={tab.key === active}
          className={styles.tab}
          data-active={tab.key === active}
          onClick={() => onSelect(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
