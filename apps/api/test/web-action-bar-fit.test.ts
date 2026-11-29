import { describe, expect, it } from "vitest";
import { actionsToHide, type ActionBarItem } from "../../web/lib/actionBarFit";

// The document toolbar's ⋯ rule (DocumentActionBar). 2026-11-29 the order card
// flashed: the closed <dialog> of Ändra status manuellt sits among the actions,
// and its gap was counted although it has no box — a bar the actions exactly
// filled measured as full, Ändra status manuellt went into ⋯, the bar wrapped
// with ⋯ showing, everything fitted, and so on every frame.

const button = (width: number, primary = false): ActionBarItem => ({ width, rendered: true, action: true, primary });
const dialog: ActionBarItem = { width: 0, rendered: false, action: false, primary: false };
const hint = (width: number): ActionBarItem => ({ width, rendered: true, action: false, primary: false });

describe("actionsToHide", () => {
  it("counts no gap for an item without a box — the bar that flashed fits exactly", () => {
    // KO card in Bekräftad at 1700 px: 705 px of buttons + 4 gaps = 737 px.
    const items = [button(168), button(152), button(107), button(124), button(154), dialog];
    expect(actionsToHide(items, 737, 8, 0)).toEqual([]);
    expect(actionsToHide(items, 736, 8, 0)).toEqual([4]);
  });

  it("uses the fractional widths — rounded ones could add up past a bar they fill", () => {
    const items = [button(120.4), button(120.4), button(120.4)];
    expect(actionsToHide(items, 377.2, 8, 0)).toEqual([]);
  });

  it("hides from the end, keeps the primary action and text, never hides an item without a box", () => {
    const items = [hint(150), button(100), button(100), button(100), dialog, button(120, true)];
    // Room for the hint, the primary, ⋯ (36 + gap) and one more button.
    const hidden = actionsToHide(items, 150 + 8 + 120 + 8 + 36 + 8 + 100 + 8, 8, 36);
    expect(hidden).toEqual([2, 3]);
    expect(hidden).not.toContain(4);
  });

  // The bar: the breadcrumb at the left, the actions box beside it on the
  // same line when crumb + actions fit (the box then grows to the rest), else
  // the actions wrap to a line of their own with the bar's full width. The
  // measurement shows every action, and ⋯ while something is hidden. It must
  // come back with the same answer — never flip between two layouts.
  it("settles for every bar width: measuring again gives the same answer", () => {
    const items = [button(168), button(152), button(107), button(124), button(154), dialog, button(98, true)];
    const crumbs = 250;
    const barGap = 12;
    const gap = 8;
    const more = 36;
    const contentWidth = (withMore: boolean) => {
      const shown = items.filter((i) => i.rendered);
      const width = shown.reduce((s, i) => s + i.width, 0) + gap * (shown.length - 1);
      return withMore ? width + gap + more : width;
    };
    const measure = (bar: number, moreShown: boolean) => {
      const content = contentWidth(moreShown);
      const available = crumbs + barGap + content <= bar ? bar - crumbs - barGap : bar;
      return actionsToHide(items, available, gap, moreShown ? more : 0);
    };
    for (let bar = 500; bar <= 1200; bar += 0.25) {
      let hidden = measure(bar, false);
      for (let step = 0; step < 3; step++) {
        const again = measure(bar, hidden.length > 0);
        if (again.join() === hidden.join()) break;
        hidden = again;
      }
      // A fixed point: one more measurement in the settled layout agrees.
      expect(measure(bar, hidden.length > 0), `bar ${bar}`).toEqual(hidden);
    }
  });
});
