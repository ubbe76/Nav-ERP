"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Modal } from "./ui/Modal";
import { useDocumentTabs } from "./tabs/DocumentTabs";
import { isEmbedded } from "../lib/documentTabs";
import { navigateTo, postToFrame } from "../lib/tabNavigation";
import { publishPageStatus, sumCells, type SumKind } from "../lib/pageStatus";
import { findListRows } from "../lib/listTable";
import styles from "./KeyboardShortcuts.module.css";

// Tangentbordet först (Nav som program, punkt 4). Only plain keys, and only
// while no field has the focus and no dialog is open, so typing is never
// taken over; the browser's own shortcuts are left alone:
// - ? shows the shortcuts,
// - N clicks the page's "+ Ny …" (its tooltip says so),
// - ↑/↓ move a marked row in a list (a page with ListControls' toolbar —
//   elsewhere the arrows scroll as usual), Enter opens it, Esc unmarks it,
// - a right-click on a table row opens its ⋯ menu (a right-click on a link
//   keeps the browser's menu, e.g. Öppna i ny flik),
// - 1–9 switch tab (flikar per funktion): tab n in the strip — from inside
//   a tab too (the page there asks the frame around it). Ctrl+Tab and
//   Ctrl+1–9 stay the browser's.
// And with the mouse (Nav som program 2, förslag 2): in a list, the rows the
// arrows move through, the whole row opens its document — see listRowLink.
// Förslag 3–4: F1 opens the page's help (its ?-button) — in a field too, as
// in other programs; Skift-klick and Skift+↑/↓ mark rows in a list, and the
// status bar shows how many and their totals (Table's data-sum-* cells).
export const SHORTCUTS: { keys: string[]; text: string }[] = [
  { keys: ["Ctrl", "K"], text: "Sök eller gå till" },
  { keys: ["F1"], text: "Hjälp för sidan" },
  { keys: ["N"], text: "Ny (sidans + Ny …)" },
  { keys: ["↑", "↓"], text: "Flytta i listan" },
  { keys: ["Enter"], text: "Öppna den markerade raden" },
  { keys: ["Ctrl", "S"], text: "Spara formuläret du står i" },
  { keys: ["Skift", "↑", "↓"], text: "Markera rader i listan (antal och summa i statusraden)" },
  { keys: ["Esc"], text: "Stäng dialogen eller avmarkera raderna" },
  { keys: ["1", "–", "9"], text: "Byt flik (1 = första fliken, 2 = andra …)" },
  { keys: ["?"], text: "Visa kortkommandon" },
];

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

function dialogOpen(): boolean {
  if (document.querySelector("dialog[open], [role='dialog'][aria-modal='true']")) return true;
  try {
    // An open ⋯ menu (popover) keeps its own arrow keys. Older browsers lack
    // the pseudo-class and throw.
    return !!document.querySelector(":popover-open");
  } catch {
    return false;
  }
}

// The list's table: the first one after the list toolbar (lib/listTable).
function listRows(): HTMLElement[] {
  return findListRows();
}

// A click anywhere on a list row but on a control is the row's first link
// clicked, with the same keys held (Ctrl/⌘ gives the document a tab of its
// own, as on the number); a middle click opens it in a new browser tab.
const ROW_CONTROLS =
  "a, button, input, select, textarea, label, summary, [role='button'], [role='menuitem'], [role='checkbox'], [contenteditable='true'], [data-row-menu]";
function listRowLink(target: EventTarget | null): HTMLAnchorElement | null {
  const el = target instanceof Element ? target : null;
  if (!el || el.closest(ROW_CONTROLS)) return null;
  const row = el.closest<HTMLElement>("[data-row]");
  if (!row || !listRows().includes(row)) return null;
  return row.querySelector<HTMLAnchorElement>("a[href]");
}

// Skift-klick marks the list row under the pointer — on its number too (the
// link), never on a field, button or menu in it.
const MARK_IGNORES =
  "button, input, select, textarea, label, summary, [role='button'], [role='menuitem'], [role='checkbox'], [contenteditable='true'], [data-row-menu]";
function listRowToMark(target: EventTarget | null): HTMLElement | null {
  const el = target instanceof Element ? target : null;
  if (!el || el.closest(MARK_IGNORES)) return null;
  const row = el.closest<HTMLElement>("[data-row]");
  return row && listRows().includes(row) ? row : null;
}

// The page's help (HelpLink's data-help-link). From the frame, the page in
// the shown tab — the frame's own page is hidden behind it.
function pageHelpLink(): HTMLAnchorElement | null {
  let doc: Document = document;
  if (!isEmbedded()) {
    const frame = document.querySelector<HTMLIFrameElement>("iframe[data-active]");
    try {
      if (frame?.contentDocument) doc = frame.contentDocument;
    } catch {
      // Another origin: the frame's own page then.
    }
  }
  return doc.querySelector<HTMLAnchorElement>("main a[data-help-link]");
}

function newButton(): HTMLElement | null {
  const candidates = document.querySelectorAll<HTMLElement>("main a[href], main button");
  for (const el of candidates) {
    const text = el.textContent?.trim() ?? "";
    if (text.startsWith("+ Ny") && el.offsetParent !== null && !(el as HTMLButtonElement).disabled) return el;
  }
  return null;
}

export function KeyboardShortcuts() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [sheetOpen, setSheetOpen] = useState(false);
  const focused = useRef<HTMLElement | null>(null);
  const marked = useRef<Set<HTMLElement>>(new Set());
  const tabs = useDocumentTabs();
  const activateDigit = tabs.activateDigit;
  const router = useRouter();

  function mark(row: HTMLElement | null) {
    focused.current?.removeAttribute("data-kbd-focus");
    focused.current = row;
    if (row) {
      row.setAttribute("data-kbd-focus", "");
      // A table row is display: contents (its cells sit in the grid), so
      // the first cell is what has a box to scroll to.
      (row.firstElementChild ?? row).scrollIntoView({ block: "nearest" });
    }
  }

  // The marked rows' count and totals to the status bar.
  function publishMarked() {
    const rows = [...marked.current].filter((row) => row.isConnected);
    marked.current = new Set(rows);
    if (rows.length === 0) {
      publishPageStatus({ marked: null });
      return;
    }
    const cells = rows.flatMap((row) =>
      [...row.querySelectorAll<HTMLElement>("[data-sum-value]")].map((cell) => ({
        label: cell.dataset.sumLabel ?? "",
        unit: cell.dataset.sumUnit ?? "",
        kind: (cell.dataset.sumKind === "money" ? "money" : "quantity") as SumKind,
        value: Number(cell.dataset.sumValue),
      }))
    );
    publishPageStatus({ marked: { count: rows.length, sums: sumCells(cells) } });
  }
  function setMarked(row: HTMLElement, on: boolean) {
    if (on) {
      row.setAttribute("data-row-marked", "");
      marked.current.add(row);
    } else {
      row.removeAttribute("data-row-marked");
      marked.current.delete(row);
    }
  }
  function clearMarked() {
    for (const row of marked.current) row.removeAttribute("data-row-marked");
    marked.current.clear();
    publishPageStatus({ marked: null });
  }

  // A new page or a new filter starts unmarked.
  useEffect(() => {
    mark(null);
    clearMarked();
  }, [pathname, searchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sparad hh:mm belongs to the page it was saved on.
  useEffect(() => {
    publishPageStatus({ savedAt: null });
  }, [pathname]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      // F1: the page's help, wherever the focus is (the browser's own help
      // is never wanted inside Nav); a page without a ?-button opens the
      // manual's start.
      if (e.key === "F1" && !e.shiftKey) {
        e.preventDefault();
        const help = pageHelpLink();
        if (help) help.click();
        else navigateTo("/hjalp", "Hjälp", (href) => router.push(href));
        return;
      }
      if (isTyping(e.target) || dialogOpen()) return;

      if (e.key === "?") {
        e.preventDefault();
        setSheetOpen(true);
        return;
      }
      if (/^[1-9]$/.test(e.key)) {
        const digit = Number(e.key);
        if (isEmbedded()) {
          e.preventDefault();
          postToFrame({ type: "nav-tab-activate", digit });
        } else if (tabs.available && tabs.tabs.length > 0) {
          e.preventDefault();
          activateDigit(digit);
        }
        return;
      }
      if (e.key === "n" || e.key === "N") {
        const button = newButton();
        if (button) {
          e.preventDefault();
          button.click();
        }
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const rows = listRows();
        if (rows.length === 0) return;
        e.preventDefault();
        const current = focused.current && rows.includes(focused.current) ? rows.indexOf(focused.current) : -1;
        const next =
          e.key === "ArrowDown" ? Math.min(current + 1, rows.length - 1) : current === -1 ? rows.length - 1 : Math.max(current - 1, 0);
        // Skift+↑/↓ marks the rows it passes, the one it starts on too.
        if (e.shiftKey) {
          if (current !== -1) setMarked(rows[current]!, true);
          setMarked(rows[next]!, true);
          publishMarked();
        }
        mark(rows[next]!);
        return;
      }
      if (e.key === "Enter" && focused.current?.isConnected) {
        // A focused button or link keeps its own Enter.
        const active = document.activeElement;
        if (active && active !== document.body && !focused.current.contains(active)) return;
        const link = focused.current.querySelector<HTMLAnchorElement>("a[href]");
        if (link) {
          e.preventDefault();
          link.click();
        }
        return;
      }
      if (e.key === "Escape" && (focused.current || marked.current.size > 0)) {
        mark(null);
        if (marked.current.size > 0) clearMarked();
      }
    }

    const checkedRows = new WeakSet<HTMLElement>();

    // Skift-klick on a list row marks it (a second one unmarks it) and opens
    // nothing — not even the browser's new window for a link with Skift.
    function onRowMouseDown(e: MouseEvent) {
      if (e.button === 0 && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && listRowToMark(e.target)) {
        // No text selection stretched to the row — which also keeps the
        // focus where it was, so it is moved here by hand: Esc and the
        // arrows then reach this page (a tab's, not the frame around it).
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        window.focus();
      }
    }

    function onRowClick(e: MouseEvent) {
      if (e.button !== 0 || e.defaultPrevented) return;
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const row = listRowToMark(e.target);
        if (row) {
          e.preventDefault();
          setMarked(row, !marked.current.has(row));
          publishMarked();
          return;
        }
      }
      // Text being selected with the mouse is not a click on the row.
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim() !== "") return;
      const link = listRowLink(e.target);
      if (!link) return;
      link.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          view: window,
          button: 0,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          shiftKey: e.shiftKey,
          altKey: e.altKey,
        })
      );
    }

    function onRowAuxClick(e: MouseEvent) {
      if (e.button !== 1) return;
      const link = listRowLink(e.target);
      if (!link) return;
      e.preventDefault();
      window.open(link.href, "_blank", "noopener");
    }

    function onContextMenu(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (!target || target.closest("a[href]")) return;
      const row = target.closest<HTMLElement>("[data-row]");
      const trigger = row?.querySelector<HTMLButtonElement>("[data-row-menu]");
      if (!trigger) return;
      e.preventDefault();
      trigger.click();
    }

    // The shortcut in the tooltip: the button N would click gets "(N)" in
    // its title when the pointer or the focus reaches it — marked then
    // rather than on render, since the pages draw their "+ Ny …" themselves
    // and some only after their data has arrived. A title of its own is kept.
    function onPointOrFocus(e: Event) {
      // A list row under the pointer shows that it opens (the hand); each
      // row is looked at once.
      const row = (e.target as HTMLElement | null)?.closest?.<HTMLElement>("[data-row]");
      if (row && !checkedRows.has(row)) {
        checkedRows.add(row);
        if (listRows().includes(row)) row.setAttribute("data-row-link", "");
      }
      const el = (e.target as HTMLElement | null)?.closest?.<HTMLElement>("a[href], button");
      if (!el || el.hasAttribute("data-kbd-hint") || el !== newButton()) return;
      el.setAttribute("data-kbd-hint", "");
      el.setAttribute("aria-keyshortcuts", "N");
      if (!el.title) el.title = `${el.textContent?.trim().replace(/^\+\s*/, "") ?? "Ny"} (N)`;
    }

    document.addEventListener("keydown", onKey);
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("mousedown", onRowMouseDown);
    document.addEventListener("click", onRowClick);
    document.addEventListener("auxclick", onRowAuxClick);
    document.addEventListener("mouseover", onPointOrFocus);
    document.addEventListener("focusin", onPointOrFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("mousedown", onRowMouseDown);
      document.removeEventListener("click", onRowClick);
      document.removeEventListener("auxclick", onRowAuxClick);
      document.removeEventListener("mouseover", onPointOrFocus);
      document.removeEventListener("focusin", onPointOrFocus);
    };
  }, [tabs.available, tabs.tabs.length, activateDigit, router]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal open={sheetOpen} onClose={() => setSheetOpen(false)} title="Kortkommandon" compact>
      <dl className={styles.list}>
        {SHORTCUTS.map((s) => (
          <div key={s.text} className={styles.row}>
            <dt className={styles.keys}>
              {s.keys.map((k) => (
                <kbd key={k} className={styles.kbd}>
                  {k}
                </kbd>
              ))}
            </dt>
            <dd className={styles.text}>{s.text}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.hint}>
        Genvägarna gäller när du inte skriver i ett fält, utom F1 och Ctrl+S. På Mac är Ctrl ⌘. Högerklick på en rad öppnar radens ⋯-meny, och Skift-klick markerar raden.
      </p>
    </Modal>
  );
}
