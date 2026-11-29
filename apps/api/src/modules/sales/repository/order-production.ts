// Does a kundorder have anything to manufacture? (2026-11-29, the user's
// choice: an order of purchased articles is delivered straight from
// Bekräftad and never becomes Under tillverkning.) The DB leaf behind
// Ångra utleverans' way back from Levererad: Under tillverkning when the
// order has a row whose article is manufactured (a beställningsvara's
// template is) or a live TO linked to one of its rows, otherwise Bekräftad.
// The order card's Starta tillverkning follows the same row rule on the rows
// it already has (articleType "manufactured").
import { and, eq, exists, ne, or, sql } from "drizzle-orm";
import { articles, manufacturingOrders, salesOrderRows, type Db, type Tx } from "@navet/db";

export async function orderHasProduction(db: Db | Tx, orderId: string): Promise<boolean> {
  const [row] = await db
    .select({ has: sql<boolean>`true` })
    .from(salesOrderRows)
    .where(
      and(
        eq(salesOrderRows.salesOrderId, orderId),
        or(
          exists(
            db
              .select({ one: sql`1` })
              .from(articles)
              .where(and(eq(articles.id, salesOrderRows.articleId), eq(articles.type, "manufactured")))
          ),
          exists(
            db
              .select({ one: sql`1` })
              .from(manufacturingOrders)
              .where(and(eq(manufacturingOrders.salesOrderRowId, salesOrderRows.id), ne(manufacturingOrders.status, "cancelled")))
          )
        )
      )
    )
    .limit(1);
  return row?.has === true;
}
