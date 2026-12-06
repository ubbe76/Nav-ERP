"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { OverviewPanel } from "./OverviewPanel";
import { overviewWindowHref, sameOverviewTarget, type OverviewTarget } from "../../lib/overview";
import {
  OVERVIEW_WINDOW_FEATURES,
  OVERVIEW_WINDOW_NAME,
  openOverviewChannel,
  parseOpenCardMessage,
  parseOverviewMessage,
  type OverviewMessage,
} from "../../lib/overviewWindow";
import { openDocument } from "../../lib/tabNavigation";

// Översikterna — ONE floating panel per page (mounted by AppShell) that shows
// an article or an order, and the linked Översiktsfönster (/oversikt, another
// browser window) the same calls reach while it is open:
//   show(t)   a row's overview button — the window when it is open, else the
//             panel (opened or re-targeted).
//   follow(t) the row the user works in (Behovsberäkning: a click in the row
//             or focus in its Antal field; Dagplan: a click on the row or its
//             order) — re-targets an open panel and an open window, opens
//             neither.
// Inside the panel a clicked article/order is shown there too (drill-down,
// with Tillbaka); show/follow start the history over.
export interface ShowOptions {
  // The Behovsberäkning's article: the window's Artikelöversikt starts with
  // Visa förslag on (the panel reads the page's run itself).
  planned?: boolean;
}

interface OverviewContextValue {
  // What the panel shows (null = closed) and where Tillbaka goes.
  target: OverviewTarget | null;
  history: readonly OverviewTarget[];
  show: (target: OverviewTarget, options?: ShowOptions) => void;
  follow: (target: OverviewTarget, options?: ShowOptions) => void;
  // The panel's own drill-down and Tillbaka.
  drill: (target: OverviewTarget) => void;
  back: () => void;
  // The article picker in the panel's Artikelöversikt: a new article, same history.
  replace: (target: OverviewTarget) => void;
  close: () => void;
  // The Behovsberäkning page registers its run and typed quantities here
  // (null when it unmounts); the panel's Artikelöversikt then shows the
  // planned view.
  setPlanning: (planning: ArticleOverviewPlanning | null) => void;
  // The browser can run the window (BroadcastChannel) and this page has the
  // provider — false outside AppShell (Mötesläget, the window itself).
  windowAvailable: boolean;
  // A window answered and has not said it is closing.
  windowOpen: boolean;
  // Opens (or brings back) the window, showing `target` when given.
  openWindow: (target: OverviewTarget | null, options?: ShowOptions) => void;
}

// What the Behovsberäkning page shares with the overview (user's goal
// 2026-11-24: see the demand a proposal is ordered against): which run it
// shows — the overview refetches when it changes — and the quantities typed
// into Förslag/Antal per proposal key (lib/articleOverviewPlanned.ts).
export interface ArticleOverviewPlanning {
  computedAt: string | null;
  typed: ReadonlyMap<string, number>;
}

const noop = () => {};

// The default is a no-op so a button or a page rendered outside the provider
// (Mötesläget, the dashboard's inline shell, the window) is harmless.
const OverviewContext = createContext<OverviewContextValue>({
  target: null,
  history: [],
  show: noop,
  follow: noop,
  drill: noop,
  back: noop,
  replace: noop,
  close: noop,
  setPlanning: noop,
  windowAvailable: false,
  windowOpen: false,
  openWindow: noop,
});

// Its own context: the typed quantities change on every keystroke, and only
// the overview content reads them — the row buttons stay put.
const ArticleOverviewPlanningContext = createContext<ArticleOverviewPlanning | null>(null);

export function useOverview() {
  return useContext(OverviewContext);
}

export function useArticleOverviewPlanning() {
  return useContext(ArticleOverviewPlanningContext);
}

// How long a ping may go unanswered before the window counts as gone (it
// closed without saying so — a crash, a killed process).
const PING_TIMEOUT_MS = 1500;

interface PanelState {
  target: OverviewTarget | null;
  history: OverviewTarget[];
}

export function OverviewProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [panel, setPanel] = useState<PanelState>({ target: null, history: [] });
  const [planning, setPlanning] = useState<ArticleOverviewPlanning | null>(null);
  const [windowAvailable, setWindowAvailable] = useState(false);
  const [windowOpen, setWindowOpen] = useState(false);
  const windowOpenRef = useRef(false);
  const channelRef = useRef<BroadcastChannel | null>(null);

  const markWindow = useCallback((open: boolean) => {
    windowOpenRef.current = open;
    setWindowOpen(open);
  }, []);

  const post = useCallback((message: OverviewMessage) => {
    try {
      channelRef.current?.postMessage(message);
    } catch {
      // A closed channel (the page is going away) — nothing to tell.
    }
  }, []);

  // The window's presence: ask once on mount and whenever this page comes
  // back into view; `here` says it is open, `gone` (its pagehide) closed. An
  // unanswered ping marks it closed, so a window that died silently doesn't
  // keep swallowing the order links' clicks.
  useEffect(() => {
    const channel = openOverviewChannel();
    if (!channel) return;
    channelRef.current = channel;
    setWindowAvailable(true);
    let pingTimer: number | null = null;
    const ping = () => {
      post({ type: "ping" });
      if (pingTimer !== null) window.clearTimeout(pingTimer);
      pingTimer = window.setTimeout(() => {
        pingTimer = null;
        markWindow(false);
      }, PING_TIMEOUT_MS);
    };
    channel.onmessage = (e: MessageEvent) => {
      const message = parseOverviewMessage(e.data);
      if (!message) return;
      if (message.type === "here") {
        if (pingTimer !== null) window.clearTimeout(pingTimer);
        pingTimer = null;
        markWindow(true);
      } else if (message.type === "gone") {
        markWindow(false);
      }
    };
    ping();
    const onVisible = () => {
      if (document.visibilityState === "visible") ping();
    };
    window.addEventListener("focus", ping);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (pingTimer !== null) window.clearTimeout(pingTimer);
      window.removeEventListener("focus", ping);
      document.removeEventListener("visibilitychange", onVisible);
      channel.close();
      channelRef.current = null;
    };
  }, [markWindow, post]);

  // Öppna kortet in the window: it asks the page that opened it, which opens
  // the card like a document from this page (its own tab with the tabs on).
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const message = parseOpenCardMessage(e.data);
      if (!message) return;
      openDocument(message.href, (href) => router.push(href));
      window.focus();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [router]);

  const show = useCallback(
    (target: OverviewTarget, options?: ShowOptions) => {
      if (windowOpenRef.current) {
        post({ type: "show", target, ...(options?.planned ? { planned: true } : {}) });
        return;
      }
      setPanel({ target, history: [] });
    },
    [post]
  );

  const follow = useCallback(
    (target: OverviewTarget, options?: ShowOptions) => {
      if (windowOpenRef.current) post({ type: "show", target, ...(options?.planned ? { planned: true } : {}) });
      setPanel((current) => (current.target === null || sameOverviewTarget(current.target, target) ? current : { target, history: [] }));
    },
    [post]
  );

  const drill = useCallback((target: OverviewTarget) => {
    setPanel((current) =>
      current.target === null || sameOverviewTarget(current.target, target) ? current : { target, history: [...current.history, current.target] }
    );
  }, []);

  const back = useCallback(() => {
    setPanel((current) => {
      const previous = current.history.at(-1);
      return previous ? { target: previous, history: current.history.slice(0, -1) } : current;
    });
  }, []);

  const replace = useCallback((target: OverviewTarget) => {
    setPanel((current) => (current.target === null ? current : { target, history: current.history }));
  }, []);

  const close = useCallback(() => setPanel({ target: null, history: [] }), []);

  const openWindow = useCallback(
    (target: OverviewTarget | null, options?: ShowOptions) => {
      // A named window: an open one is re-used (and loads the address);
      // called from a click, so no popup blocker stops it.
      const opened = window.open(overviewWindowHref(target, options?.planned), OVERVIEW_WINDOW_NAME, OVERVIEW_WINDOW_FEATURES);
      opened?.focus();
    },
    []
  );

  const value = useMemo(
    () => ({
      target: panel.target,
      history: panel.history,
      show,
      follow,
      drill,
      back,
      replace,
      close,
      setPlanning,
      windowAvailable,
      windowOpen,
      openWindow,
    }),
    [panel, show, follow, drill, back, replace, close, windowAvailable, windowOpen, openWindow]
  );

  return (
    <OverviewContext.Provider value={value}>
      <ArticleOverviewPlanningContext.Provider value={planning}>
        {children}
        <OverviewPanel />
      </ArticleOverviewPlanningContext.Provider>
    </OverviewContext.Provider>
  );
}
