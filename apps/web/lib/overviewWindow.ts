// Översiktsfönstret (user's request 2026-12-06: "arbeta i ett fönster och det
// andra följer med"): a second browser window at /oversikt that shows the
// overview of what the user last clicked in Behovsberäkning or Dagplan. The
// pages and the window talk over ONE BroadcastChannel (same origin, any
// window or tab frame of the same browser profile — not between the Safari
// app and Safari, whose site data is separate). Nothing goes via the server.
import { parseOverviewTarget, type OverviewTarget } from "./overview";

export const OVERVIEW_CHANNEL = "nav-erp-oversikt";
// window.open's target name: a second open re-uses the same window.
export const OVERVIEW_WINDOW_NAME = "nav-erp-oversikt";
export const OVERVIEW_WINDOW_FEATURES = "popup,width=980,height=780";

// page → window: show this (`planned`: the Behovsberäkning's article — the
//   window's Artikelöversikt starts with Visa förslag on).
// page → window: ping — is a window open? It answers `here`.
// window → pages: here (opened, or the answer to a ping) / gone (closing).
export type OverviewMessage =
  | { type: "show"; target: OverviewTarget; planned?: boolean }
  | { type: "ping" }
  | { type: "here" }
  | { type: "gone" };

// A message off the channel, checked — anything else is null.
export function parseOverviewMessage(data: unknown): OverviewMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case "ping":
    case "here":
    case "gone":
      return { type: message.type };
    case "show": {
      const target = parseOverviewTarget(message.target);
      if (!target) return null;
      return message.planned === true ? { type: "show", target, planned: true } : { type: "show", target };
    }
    default:
      return null;
  }
}

// null where the browser has no BroadcastChannel (the window is then not
// offered at all).
export function openOverviewChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  try {
    return new BroadcastChannel(OVERVIEW_CHANNEL);
  } catch {
    return null;
  }
}

// The window asks the page that opened it to open a card (Öppna kortet):
// window.postMessage to the opener, whose OverviewProvider opens it like a
// link from that page (its own tab with the tabs on).
export const OVERVIEW_OPEN_CARD = "nav-overview-open-card";

export interface OverviewOpenCardMessage {
  type: typeof OVERVIEW_OPEN_CARD;
  href: string;
}

export function parseOpenCardMessage(data: unknown): OverviewOpenCardMessage | null {
  if (typeof data !== "object" || data === null) return null;
  const message = data as Record<string, unknown>;
  if (message.type !== OVERVIEW_OPEN_CARD || typeof message.href !== "string") return null;
  // An app path only — never another origin or a javascript: URL.
  if (!message.href.startsWith("/") || message.href.startsWith("//")) return null;
  return { type: OVERVIEW_OPEN_CARD, href: message.href };
}
