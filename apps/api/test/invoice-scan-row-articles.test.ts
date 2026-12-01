import { describe, expect, it } from "vitest";
import { matchInvoiceRows, type PurchaseOrderRowCandidate } from "../src/modules/purchase/service/invoice-scan/po-matching.js";
import { articleNumberWords, matchRowArticles, rowArticleKeys } from "../src/modules/purchase/service/invoice-scan/row-articles.js";

// Fakturaskanning — the articles of the rows (2026-12-01): the IO row
// matching keeps an article the document already named (an e-invoice's buyer
// item number), and rows no order row matched get theirs from the supplier's
// catalog or from our article number in the text. Pure; the made-up ids and
// numbers are test data.

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const ROW_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ROW_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const row = (over: Partial<{ description: string; quantity: number | null; unitPrice: number | null; supplierArticleNumber: string | null; articleId: string | null }> = {}) => ({
  description: "Plåt",
  quantity: 4,
  unitPrice: 250,
  supplierArticleNumber: null as string | null,
  articleId: null as string | null,
  ...over,
});
const orderRow = (over: Partial<PurchaseOrderRowCandidate>): PurchaseOrderRowCandidate => ({
  id: ROW_A,
  articleId: A,
  articleNumber: "ART-100",
  supplierArticleNumber: null,
  unitPrice: 250,
  openQuantity: 4,
  ...over,
});

describe("matchInvoiceRows with an article the document named", () => {
  it("takes only a free order row of that article", () => {
    const [matched] = matchInvoiceRows([row({ articleId: B })], [orderRow({ id: ROW_A, articleId: A }), orderRow({ id: ROW_B, articleId: B, articleNumber: "ART-200" })]);
    expect(matched).toMatchObject({ articleId: B, purchaseOrderRowId: ROW_B, confidence: "high" });
  });

  it("keeps the article when the order has no row for it — never another article's row on quantity and price", () => {
    const [matched] = matchInvoiceRows([row({ articleId: C, supplierArticleNumber: "PL-2" })], [orderRow({ supplierArticleNumber: "PL-2" })]);
    expect(matched).toMatchObject({ articleId: C, purchaseOrderRowId: null, confidence: "low" });
  });

  it("still matches a row without an article on the supplier's number, our number and quantity + price", () => {
    const rows = [row({ supplierArticleNumber: "pl 2", quantity: 1 }), row({ description: "Rör art-200", quantity: 1 }), row({ quantity: 3, unitPrice: 99 })];
    const matched = matchInvoiceRows(rows, [
      orderRow({ id: ROW_A, supplierArticleNumber: "PL-2" }),
      orderRow({ id: ROW_B, articleId: B, articleNumber: "ART-200" }),
      orderRow({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", articleId: C, articleNumber: "ART-300", unitPrice: 99, openQuantity: 3 }),
    ]);
    expect(matched.map((m) => m.articleId)).toEqual([A, B, C]);
  });
});

describe("articleNumberWords", () => {
  it("takes the words with a digit and at least three characters, trimmed of punctuation", () => {
    expect(articleNumberWords("Plåt 2 mm, 10 st · Ert art.nr ART-100. (Rör 25x2) 1200")).toEqual(["ART-100", "25X2", "1200"]);
    expect(articleNumberWords("Frakt")).toEqual([]);
  });
});

describe("rowArticleKeys", () => {
  it("loads for the rows without an article only, and never looks up the supplier's own number as ours", () => {
    const keys = rowArticleKeys([
      row({ description: "Plåt PL-2 · Ert art.nr ART-100", supplierArticleNumber: "pl-2" }),
      row({ description: "Rör ART-200", articleId: A, supplierArticleNumber: "R-9" }),
    ]);
    expect(keys).toEqual({ supplierNumbers: ["PL2"], words: ["ART-100"] });
  });
});

describe("matchRowArticles", () => {
  const catalog = [
    { articleId: A, supplierArticleNumber: "PL-2" },
    { articleId: B, supplierArticleNumber: "SAME-1" },
    { articleId: C, supplierArticleNumber: "same 1" },
  ];
  const register = [
    { articleId: A, articleNumber: "ART-100" },
    { articleId: B, articleNumber: "ART-200" },
    { articleId: C, articleNumber: "pl-2" },
  ];

  it("takes the supplier's article number from the catalog first", () => {
    const [matched] = matchRowArticles([row({ description: "Plåt ART-200", supplierArticleNumber: "pl 2" })], catalog, register);
    expect(matched!.articleId).toBe(A);
  });

  it("falls back to our article number in the text (case-insensitive) when the catalog names no single article", () => {
    const [matched] = matchRowArticles([row({ description: "Rör · Ert art.nr art-200", supplierArticleNumber: "SAME-1" })], catalog, register);
    expect(matched!.articleId).toBe(B);
  });

  it("never reads the supplier's own number as ours, and leaves a row naming two of our articles alone", () => {
    const matched = matchRowArticles(
      [row({ description: "Plåt PL-2", supplierArticleNumber: "PL-2" }), row({ description: "ART-100 eller ART-200" })],
      [],
      register
    );
    expect(matched.map((m) => m.articleId)).toEqual([null, null]);
  });

  it("keeps an article the row already has", () => {
    const [matched] = matchRowArticles([row({ description: "ART-100", articleId: C })], catalog, register);
    expect(matched!.articleId).toBe(C);
  });
});
