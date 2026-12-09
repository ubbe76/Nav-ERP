import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TABS_MIN_WIDTH } from "../../web/lib/documentTabs";

// The user menu hides a choice where it does nothing (the user, 2026-12-09):
// Täthet on an upright phone, Flikar below the tabs' width. Each hide rule
// must sit at the breakpoint where its setting starts to work, or the
// choice disappears where it still matters (or shows where it doesn't).
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const controls = read("../../web/components/settings/AppearanceControls.module.css");

function mediaOf(css: string, selector: string): string | null {
  const blocks = [...css.matchAll(/@media([^{]+)\{([^@]*)\}/g)];
  const hit = blocks.find(([, , body]) => body!.includes(selector));
  return hit ? hit[1]!.trim() : null;
}

describe("AppearanceControls hides what does nothing", () => {
  it("Täthet is hidden exactly where Kompakt's rules don't apply", () => {
    const globals = read("../../web/app/globals.css");
    const compact = globals.match(/@media \(min-width: (\d+)px\) \{\s*\[data-app-frame\]\[data-density="compact"\]/);
    expect(compact).not.toBeNull();
    expect(mediaOf(controls, ".wideOnly.wideOnly")).toBe(`(max-width: ${Number(compact![1]) - 1}px)`);
    const table = read("../../web/components/ui/Table.module.css");
    expect(table).toContain(`@media (min-width: ${compact![1]}px) {\n  :global([data-density="compact"])`);
  });

  it("Flikar is hidden exactly where there are no tabs", () => {
    expect(mediaOf(controls, ".tabsOnly.tabsOnly")).toBe(`not all and (min-width: ${TABS_MIN_WIDTH}px)`);
    const tabs = read("../../web/components/tabs/DocumentTabs.tsx");
    expect(tabs).toContain("window.matchMedia(`(min-width: ${TABS_MIN_WIDTH}px)`)");
  });

  it("the component uses both classes", () => {
    const tsx = read("../../web/components/settings/AppearanceControls.tsx");
    expect(tsx).toMatch(/aria-label="Täthet"/);
    expect(tsx).toContain("own.wideOnly");
    expect(tsx).toContain("own.tabsOnly");
  });
});
