"use client";

import { Button } from "../ui/Button";
import { useOverview } from "./OverviewProvider";

// Översiktsfönster on the pages the window follows (Behovsberäkning,
// Dagplan): opens the linked window — with what the panel shows, if it is
// open — or brings an open one forward. Not offered where the browser has
// no BroadcastChannel or the page has no provider (Mötesläget).
export function OverviewWindowButton({ size = "small" }: { size?: "small" | "default" }) {
  const { windowAvailable, windowOpen, target, openWindow, close } = useOverview();
  if (!windowAvailable) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size={size}
      title={
        windowOpen
          ? "Översiktsfönstret är öppet och visar det du klickar på här"
          : "Öppna ett eget fönster som visar översikten för det du klickar på här"
      }
      onClick={() => {
        openWindow(target);
        if (target) close();
      }}
    >
      {windowOpen ? "Översiktsfönstret ✓" : "Översiktsfönster"}
    </Button>
  );
}
