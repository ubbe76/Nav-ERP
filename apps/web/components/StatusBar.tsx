"use client";

import { isEmbedded } from "../lib/documentTabs";
import { useEffect, useState } from "react";
import Link from "next/link";
import { API_URL } from "../lib/api";
import { useDocumentTabs } from "./tabs/DocumentTabs";
import { isPageStatusMessage, mergePageStatus, pageStatusTexts, type PageStatus } from "../lib/pageStatus";
import styles from "./StatusBar.module.css";

type State = "online" | "expired" | "offline";

const LABELS: Record<State, string> = {
  online: "Ansluten",
  expired: "Sessionen har gått ut",
  offline: "Ingen kontakt med servern",
};

// How often the bar asks the server whether it is there and the session
// still valid — GET /auth/me, the same read the pages start with.
const CHECK_MS = 60 * 1000;

// The status bar at the bottom (Nav som program, punkt 1): whether the server
// answers and the session is valid, who is logged in, how many tabs are open
// and the version. In the middle what the page in view says about itself
// (Nav som program 2, förslag 3–4, lib/pageStatus): its list's rows, the
// rows marked in it with their sum, Sparad hh:mm. Each page window posts
// its own (a tab's page from inside its frame); the shown tab's is drawn.
export function StatusBar({ userName, userRole }: { userName: string; userRole: string }) {
  const [state, setState] = useState<State>("online");
  const { available, tabs, activeId } = useDocumentTabs();
  const [pages, setPages] = useState<ReadonlyMap<MessageEventSource, PageStatus>>(() => new Map());

  useEffect(() => {
    if (isEmbedded()) return;
    function onMessage(e: MessageEvent) {
      if (e.origin !== window.location.origin || !e.source || !isPageStatusMessage(e.data)) return;
      const source = e.source;
      const patch = e.data.status;
      setPages((current) => {
        const next = new Map(current);
        // A closed tab's page says nothing any more.
        for (const key of next.keys()) if (key !== window && (key as Window).closed) next.delete(key);
        next.set(source, mergePageStatus(next.get(source), patch));
        return next;
      });
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // The page in view: the shown tab's, else this window's own — read after
  // the tabs have drawn the shown tab (its iframe's data-active).
  const [shownPage, setShownPage] = useState<MessageEventSource | null>(null);
  useEffect(() => {
    const frame = available && activeId ? document.querySelector<HTMLIFrameElement>("iframe[data-active]") : null;
    setShownPage(frame?.contentWindow ?? window);
  }, [available, activeId, pages]);
  const pageTexts = pageStatusTexts(shownPage ? pages.get(shownPage) : undefined);

  useEffect(() => {
    // Inside a document tab (punkt 5) the bar is hidden: the frame checks.
    if (isEmbedded()) return;
    let cancelled = false;
    async function check() {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch(`${API_URL}/api/v1/auth/me`, { credentials: "include", cache: "no-store" });
        if (!cancelled) setState(res.ok ? "online" : res.status === 401 ? "expired" : "offline");
      } catch {
        if (!cancelled) setState("offline");
      }
    }
    const timer = window.setInterval(check, CHECK_MS);
    const onChange = () => void check();
    window.addEventListener("online", onChange);
    window.addEventListener("offline", onChange);
    document.addEventListener("visibilitychange", onChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("online", onChange);
      window.removeEventListener("offline", onChange);
      document.removeEventListener("visibilitychange", onChange);
    };
  }, []);

  return (
    <footer className={styles.bar} data-app-chrome="">
      <span className={styles.state} data-state={state} role="status">
        <span className={styles.dot} aria-hidden="true" />
        {LABELS[state]}
        {state === "expired" && (
          <>
            {" · "}
            <Link href="/login" className={styles.link}>
              Logga in
            </Link>
          </>
        )}
      </span>
      <span>
        {userName} · {userRole}
      </span>
      {pageTexts.length > 0 && (
        <span className={styles.page} aria-live="polite">
          {pageTexts.map((text) => (
            <span key={text}>{text}</span>
          ))}
        </span>
      )}
      <span className={styles.end}>
        {available && tabs.length > 0 && <span>{tabs.length === 1 ? "1 öppen flik" : `${tabs.length} öppna flikar`}</span>}
        <a className={styles.version} href="https://naverp.se/versioner/" target="_blank" rel="noopener noreferrer">
          Version {process.env.NEXT_PUBLIC_APP_VERSION}
        </a>
      </span>
    </footer>
  );
}
