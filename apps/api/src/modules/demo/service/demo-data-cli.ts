import { LocationUnderStockCountError } from "../../stock/service/stock.errors.js";
import { DemoDataNotAvailableError, type DemoDataService } from "./demo-data.service.js";

// `nav exempeldata` (scripts/nav.sh; the user 2026-12-10: "ta bort
// exempeldata i själva webappen och skapa ett skript separat för att utföra
// det"): the made-up company is created from the server's terminal, never
// from the web. The same service, empty-register guard and transaction as
// System → Exempeldata had; nobody is the creator (no user at the
// terminal). Returns the process's exit code: 0 created, 3 not available
// (already data), anything else is thrown.

export const DEMO_DATA_NOT_AVAILABLE_EXIT = 3;

const REGISTER_WORDS: Record<string, string> = {
  articles: "artiklar",
  customers: "kunder",
  suppliers: "leverantörer",
  workCenters: "resurser",
};

// "artiklar, kunder och resurser"
export function listInProse(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} och ${words[words.length - 1]}`;
}

export async function runDemoDataCli(service: DemoDataService, out: (line: string) => void): Promise<number> {
  try {
    const created = await service.create(null);
    out(
      `Exempeldata skapad: ${created.articles} artiklar, ${created.customers} kunder, ${created.suppliers} leverantörer, ` +
        `${created.workCenters} resurser och ingående lagersaldon.`
    );
    return 0;
  } catch (err) {
    if (err instanceof DemoDataNotAvailableError) {
      const words = err.blockers.map((b) => REGISTER_WORDS[b] ?? b);
      out(`Exempeldata kan bara skapas på en tom installation — det finns redan ${listInProse(words)}. Ingenting har ändrats.`);
      return DEMO_DATA_NOT_AVAILABLE_EXIT;
    }
    if (err instanceof LocationUnderStockCountError) {
      // Its message is already Swedish: the location and the stock count.
      out(`${err.message}. Exempeldata har inte skapats.`);
      return DEMO_DATA_NOT_AVAILABLE_EXIT;
    }
    throw err;
  }
}
