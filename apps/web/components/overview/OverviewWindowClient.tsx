"use client";

import { useCallback, useEffect, useState } from "react";
import { OverviewBody } from "./OverviewBody";
import { useCanOpen } from "../PermissionsProvider";
import { OVERVIEW_KIND_TITLES, overviewCardHref, overviewWindowHref, sameOverviewTarget, type OverviewTarget } from "../../lib/overview";
import { OVERVIEW_OPEN_CARD, openOverviewChannel, parseOverviewMessage, type OverviewMessage, type OverviewOpenCardMessage } from "../../lib/overviewWindow";
import styles from "./OverviewWindow.module.css";

interface WindowState {
  target: OverviewTarget | null;
  // Where Tillbaka goes after a drill-down inside the window; a new target
  // from Nav starts it over.
  history: OverviewTarget[];
  // The Behovsberäkning's article: Visa förslag on from the start.
  planned: boolean;
}

// The Översiktsfönster (lib/overviewWindow.ts): shows the overview the pages
// send over the channel — the row clicked in Behovsberäkning or Dagplan, an
// overview button anywhere — and answers their pings so they know it is
// open. The address follows what it shows, so a reload keeps it.
export function OverviewWindowClient({ initial, initialPlanned }: { initial: OverviewTarget | null; initialPlanned: boolean }) {
  const canOpen = useCanOpen();
  const [state, setState] = useState<WindowState>({ target: initial, history: [], planned: initialPlanned });
  const [label, setLabel] = useState<string | null>(null);
  const [linked, setLinked] = useState(true);
  const { target, history, planned } = state;

  useEffect(() => {
    const channel = openOverviewChannel();
    if (!channel) {
      setLinked(false);
      return;
    }
    const post = (message: OverviewMessage) => {
      try {
        channel.postMessage(message);
      } catch {
        // The channel closed with the page — nothing to tell.
      }
    };
    channel.onmessage = (e: MessageEvent) => {
      const message = parseOverviewMessage(e.data);
      if (!message) return;
      if (message.type === "ping") post({ type: "here" });
      else if (message.type === "show") {
        setState((current) =>
          sameOverviewTarget(current.target, message.target) ? current : { target: message.target, history: [], planned: message.planned === true }
        );
      }
    };
    post({ type: "here" });
    const onHide = () => post({ type: "gone" });
    // Back from the back-forward cache: open again.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) post({ type: "here" });
    };
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      onHide();
      channel.close();
    };
  }, []);

  // The address and the window title follow what is shown.
  useEffect(() => {
    try {
      window.history.replaceState(window.history.state, "", overviewWindowHref(target, planned));
    } catch {
      // Not keeping the address is fine.
    }
  }, [target, planned]);

  useEffect(() => {
    setLabel(null);
  }, [target]);

  useEffect(() => {
    const kind = target ? OVERVIEW_KIND_TITLES[target.kind] : "Översikt";
    document.title = label ? `${label} – ${kind} – nav | ERP` : `${kind} – nav | ERP`;
  }, [target, label]);

  const drill = useCallback((next: OverviewTarget) => {
    setState((current) =>
      current.target === null || sameOverviewTarget(current.target, next)
        ? current
        : { target: next, history: [...current.history, current.target], planned: false }
    );
  }, []);

  const back = useCallback(() => {
    setState((current) => {
      const previous = current.history.at(-1);
      return previous ? { target: previous, history: current.history.slice(0, -1), planned: false } : current;
    });
  }, []);

  const replace = useCallback((next: OverviewTarget) => {
    setState((current) => ({ ...current, target: next }));
  }, []);

  // Öppna kortet: in Nav, where the window was opened from (that page opens
  // it like a document — its own tab with the tabs on); a window opened any
  // other way, or whose Nav is gone, opens the card in a new tab.
  function openCard(href: string) {
    const opener = window.opener as Window | null;
    if (opener && !opener.closed) {
      try {
        opener.postMessage({ type: OVERVIEW_OPEN_CARD, href } satisfies OverviewOpenCardMessage, window.location.origin);
        opener.focus();
        return;
      } catch {
        // Fall through to a new tab.
      }
    }
    window.open(href, "_blank");
  }

  const cardHref = target ? overviewCardHref(target) : null;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        {history.length > 0 && (
          <button type="button" className={styles.headerButton} onClick={back} title="Tillbaka till föregående översikt">
            ← Tillbaka
          </button>
        )}
        <div className={styles.titles}>
          <h1 className={styles.title}>
            {target ? OVERVIEW_KIND_TITLES[target.kind] : "Översiktsfönster"}
            {label ? ` · ${label}` : ""}
          </h1>
          <div className={styles.subtitle}>
            {linked ? "Följer det du klickar på i Inköpsförslag, Tillverkningsförslag och Dagplan" : "Webbläsaren kan inte länka fönstret till Nav"}
          </div>
        </div>
        {cardHref && canOpen(cardHref) && (
          <button type="button" className={styles.headerButton} onClick={() => openCard(cardHref)}>
            Öppna kortet
          </button>
        )}
      </header>
      <div className={styles.body}>
        {target ? (
          <OverviewBody
            target={target}
            onOpen={drill}
            onReplace={replace}
            onLabel={setLabel}
            pickerId="overview-window-picker"
            plannedDefault={planned}
          />
        ) : (
          <p className={styles.empty}>
            Klicka på en rad i Inköpsförslag eller Tillverkningsförslag, eller på en tillverkningsorder i Dagplan i Nav, så visas översikten här. Fönstret byter
            till det du klickar på.
          </p>
        )}
      </div>
    </div>
  );
}
