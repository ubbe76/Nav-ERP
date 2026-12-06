"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch } from "../../lib/api";
import { stockholmToday } from "../../lib/date";
import { mobileDeliveryView, type MobileDeliveryView } from "../../lib/mobileDelivery";
import type { Paged } from "../../lib/types";
import { useAfterApiWrite, useAtSectionRoot } from "./MobileSplit";

// Inleverans' Väntas in and Utleverans' Att leverera: I dag / Veckan / Alla
// (lib/mobileDelivery.ts), read by the list itself — it stays on screen in
// the section's layout (MobileSplit) while orders open beside it, so it
// can't be the server page's. ?visa= gives the view it starts with, and the
// address follows the choice while the list is the page shown. `orders` is
// undefined while the first read runs and null when it failed. A change
// made through the API (a receipt booked) reads it again.
export function useMobileDeliveryList<T>(root: string, pathFor: (view: MobileDeliveryView, today: string) => string) {
  const params = useSearchParams();
  const router = useRouter();
  const atRoot = useAtSectionRoot(root);
  const [today] = useState(() => stockholmToday());
  const [view, setView] = useState<MobileDeliveryView>(() => mobileDeliveryView(params.get("visa") ?? undefined));
  const [list, setList] = useState<{ orders: T[] | null; total: number } | undefined>(undefined);
  const sequence = useRef(0);
  const path = useRef(pathFor);
  path.current = pathFor;

  // A slow answer for an earlier view never replaces a newer one.
  const load = useCallback(
    async (next: MobileDeliveryView) => {
      const mine = ++sequence.current;
      try {
        const page = await apiFetch<Paged<T>>(path.current(next, today));
        if (mine === sequence.current) setList({ orders: page.rows, total: page.total });
      } catch {
        if (mine === sequence.current) setList({ orders: null, total: 0 });
      }
    },
    [today],
  );

  useEffect(() => {
    void load(view);
  }, [view, load]);
  useAfterApiWrite(() => void load(view));

  function chooseView(next: MobileDeliveryView) {
    setView(next);
    if (atRoot) router.replace(next === "idag" ? root : `${root}?visa=${next}`, { scroll: false });
  }

  return { view, chooseView, today, orders: list?.orders, total: list?.total ?? 0 };
}
