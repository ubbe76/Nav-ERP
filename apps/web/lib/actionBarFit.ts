// The document toolbar's one-line rule (DocumentActionBar): which actions go
// into the ⋯ menu when they do not all fit. Pure, so the decision can be
// tested without a browser.
//
// The bar measures with every action shown and hides what does not fit; the
// hidden set changes the layout it measured (the ⋯ menu appears, the bar may
// wrap) and triggers the next measurement. The two must agree, or the bar
// flips between two layouts every frame (2026-11-29: the whole card flashed).
// So: only items that take room count — a closed <dialog> among the actions
// (Ändra status manuellt's) has no box and no gap — and the widths are the
// layout's fractional ones, not offsetWidth's rounded integers, which could
// add up past a bar the actions exactly fill.

export interface ActionBarItem {
  // Rendered width in CSS pixels (getBoundingClientRect, fractional).
  width: number;
  // Takes room in the layout (has a box). A non-rendered item is never
  // counted and never hidden.
  rendered: boolean;
  // A button or link; anything else (a hint) always stays in view.
  action: boolean;
  primary: boolean;
}

// Indexes of the items to hide, in the items' order. `moreWidth` is the ⋯
// menu's width (0 when unknown — a stand-in is used).
export function actionsToHide(items: ActionBarItem[], available: number, gap: number, moreWidth: number): number[] {
  const shown = items.map((item, index) => ({ item, index })).filter(({ item }) => item.rendered);
  const total = shown.reduce((sum, { item }) => sum + item.width, 0) + gap * Math.max(0, shown.length - 1);
  if (total <= available + 0.5) return [];
  let used = (moreWidth > 0 ? moreWidth : 36) + gap;
  // Text and the primary action first, then the rest in their order — the
  // last ones give way first.
  const rank = (item: ActionBarItem) => (!item.action ? 0 : item.primary ? 1 : 2);
  const order = [...shown].sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index);
  const keep = new Set<number>();
  for (const { item, index } of order) {
    const width = item.width + gap;
    if (!item.action || used + width <= available + 0.5) {
      keep.add(index);
      used += width;
    }
  }
  return shown.filter(({ index }) => !keep.has(index)).map(({ index }) => index);
}
