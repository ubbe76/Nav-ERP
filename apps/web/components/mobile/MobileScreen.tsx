import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./Mobile.module.css";

// One screen of the mobile part (lib/mobile.ts): the sticky header (back to
// `back`, the title and an optional subtitle, one `action` at the right),
// the content, and the optional sticky `bottom` bar with the screen's main
// button(s). No hooks — usable from server and client components alike.
// `header` replaces the back link and titles (the start screen's wordmark).
export function MobileScreen({
  title,
  subtitle,
  back,
  action,
  header,
  bottom,
  children,
}: {
  title?: string;
  subtitle?: ReactNode;
  back?: string;
  action?: ReactNode;
  header?: ReactNode;
  bottom?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.screen}>
      <header className={`${styles.header} ${header ? styles.headerStart : ""}`}>
        {header ?? (
          <>
            {back && (
              <Link href={back} className={styles.iconButton} aria-label="Tillbaka">
                <ChevronLeft size={24} strokeWidth={2} aria-hidden="true" />
              </Link>
            )}
            <div className={styles.titles} style={back ? undefined : { paddingLeft: 8 }}>
              {/* data-page-title: the window title and Senast öppnade read it (lib/pageTitle.ts). */}
              <h1 className={styles.title} data-page-title="">
                {title}
              </h1>
              {subtitle && <span className={styles.subtitle}>{subtitle}</span>}
            </div>
          </>
        )}
        {action}
      </header>
      <main className={styles.main}>{children}</main>
      {bottom && <div className={styles.bottomBar}>{bottom}</div>}
    </div>
  );
}

// A list card: rows inside one bordered box.
export function MobileList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div className={styles.list} role="list" aria-label={label}>
      {children}
    </div>
  );
}

// One row of a MobileList: a link (`href`), a button (`onClick`) or plain.
// `title` bold, `sub` and `note` under it, `end` at the right (a quantity, a
// status pill). A link/button row gets the chevron.
export function MobileRow({
  href,
  onClick,
  title,
  sub,
  note,
  end,
}: {
  href?: string;
  onClick?: () => void;
  title: ReactNode;
  sub?: ReactNode;
  note?: ReactNode;
  end?: ReactNode;
}) {
  const content = (
    <>
      <span className={styles.rowMain}>
        <span className={styles.rowTitle}>{title}</span>
        {sub != null && sub !== "" && <span className={styles.rowSub}>{sub}</span>}
        {note != null && note !== "" && <span className={styles.rowNote}>{note}</span>}
      </span>
      {end != null && <span className={styles.rowEnd}>{end}</span>}
      {(href || onClick) && <ChevronRight className={styles.chevron} size={18} strokeWidth={2} aria-hidden="true" />}
    </>
  );
  if (href) {
    return (
      <Link href={href} className={styles.row} role="listitem">
        {content}
      </Link>
    );
  }
  if (onClick) {
    return (
      <button type="button" className={styles.row} onClick={onClick} role="listitem">
        {content}
      </button>
    );
  }
  return (
    <div className={styles.row} role="listitem">
      {content}
    </div>
  );
}

// A label/value pair for a card's facts grid (`styles.facts`).
export function MobileFact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`${styles.fact} ${wide ? styles.factWide : ""}`}>
      <span className={styles.factLabel}>{label}</span>
      <span className={styles.factValue}>{children}</span>
    </div>
  );
}

// A feedback line (a scan's answer, a booking's result).
export function MobileNotice({ tone, children }: { tone: "ok" | "warn" | "error"; children: ReactNode }) {
  const toneClass = tone === "ok" ? styles.noticeOk : tone === "warn" ? styles.noticeWarn : styles.noticeError;
  return (
    <div className={`${styles.notice} ${toneClass}`} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}
