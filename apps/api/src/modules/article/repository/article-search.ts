import { and, eq, exists, ilike, or, sql, type SQL } from "drizzle-orm";
import { articleSuppliers, articles, customerArticleNumbers, customers, suppliers, type Db, type Tx } from "@navet/db";

// Artikelsökningen (2026-11-30, the user: "Gör även Leverantörers och Kunders
// artikelnummer sökbara i artikelregister etc."): the ONE rule for what a
// free-text article search matches — our article number, the benämning, any
// supplier's article number (article_suppliers, the Inköp tab's catalog) and
// any customer's (customer_article_numbers). Read by the article register
// (and so ArticlePicker and the command palette) and the stock balances.
// `pattern` is ilikePattern(search). The order lists match the order's own
// supplier/customer instead (purchase/sales repositories).
export function articleSearchCondition(dbc: Db | Tx, pattern: string): SQL {
  return or(
    ilike(articles.articleNumber, pattern),
    ilike(articles.name, pattern),
    exists(
      dbc
        .select({ one: sql`1` })
        .from(articleSuppliers)
        .where(and(eq(articleSuppliers.articleId, articles.id), ilike(articleSuppliers.supplierArticleNumber, pattern)))
    ),
    exists(
      dbc
        .select({ one: sql`1` })
        .from(customerArticleNumbers)
        .where(and(eq(customerArticleNumbers.articleId, articles.id), ilike(customerArticleNumbers.customerArticleNumber, pattern)))
    )
  )!;
}

export interface ArticleSearchMatch {
  kind: "supplier" | "customer";
  number: string;
  partner: string;
}

// Why a hit matched when it was not on our number or benämning: the first
// supplier's article number (huvudleverantören first, then by name), else the
// first customer's — so a picker can say "Lev. art.nr 4711 · Bultgrossisten".
// Null when our own number or benämning matched. Only for a select with more
// than one table (the register's list joins units): drizzle renders a column
// in a single-table select without its table name, and the subqueries below
// would then capture `id`.
export function articleSearchMatchSql(pattern: string): SQL<ArticleSearchMatch | null> {
  return sql<ArticleSearchMatch | null>`case
    when ${articles.articleNumber} ilike ${pattern} or ${articles.name} ilike ${pattern} then null
    else coalesce(
      (select json_build_object('kind', 'supplier', 'number', asup.supplier_article_number, 'partner', s.name)
         from ${articleSuppliers} asup join ${suppliers} s on s.id = asup.supplier_id
         where asup.article_id = ${articles.id} and asup.supplier_article_number ilike ${pattern}
         order by asup.is_primary desc, s.name, asup.id limit 1),
      (select json_build_object('kind', 'customer', 'number', can.customer_article_number, 'partner', c.name)
         from ${customerArticleNumbers} can join ${customers} c on c.id = can.customer_id
         where can.article_id = ${articles.id} and can.customer_article_number ilike ${pattern}
         order by c.name, can.id limit 1)
    ) end`;
}
