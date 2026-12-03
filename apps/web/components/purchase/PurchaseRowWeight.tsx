import { formatDensity, formatMoney } from "../../lib/format";
import { formatKg, rowTradeTotals, tradeWeightSource } from "../../lib/purchaseRowWeight";
import type { ArticleTradeWeight, PurchaseOrderRow } from "../../lib/types";

// The density the weight was counted with, as the Pris per kg field says it.
export function tradeWeightBasis(weight: ArticleTradeWeight): string {
  if (weight.density === null) return "Vikt per meter";
  const density = `${formatDensity(weight.density)} kg/dm³`;
  if (weight.origin === "supplier") return `${density}, leverantörens`;
  if (weight.origin === "physical") return `${density}, fysisk`;
  return density;
}

// The row line's bracket — only when the figure is not the material's own
// handelsdensitet (the usual case says nothing; the title has it all).
function unusualBasis(weight: ArticleTradeWeight): string {
  if (weight.density === null) return "";
  if (weight.origin === "supplier") return ` (leverantörens ${formatDensity(weight.density)})`;
  if (weight.origin === "physical") return ` (fysisk ${formatDensity(weight.density)})`;
  return "";
}

// Inköpsraden i kg: under Benämning on the IO card — the row's theoretical
// weight with the supplier's handelsdensitet and the price per kg it gives,
// so the supplier's invoice by the kg can be checked against the order.
export function PurchaseRowWeight({ row, currency }: { row: PurchaseOrderRow; currency: string }) {
  const totals = rowTradeTotals(row);
  if (!totals || !row.tradeWeight) return null;
  return (
    <div style={{ color: "var(--color-text-muted)", fontSize: 12, marginTop: 2 }} title={`Räknad med ${tradeWeightSource(row.tradeWeight)}`}>
      Teoretisk vikt {formatKg(totals.totalKg)} kg{unusualBasis(row.tradeWeight)}
      {Number(row.unitPrice) > 0 ? ` · ${formatMoney(totals.pricePerKg)} ${currency}/kg` : ""}
    </div>
  );
}
