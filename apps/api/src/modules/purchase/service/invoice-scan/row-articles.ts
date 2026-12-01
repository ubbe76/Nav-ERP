import { canon } from "./po-matching.js";

// Fakturaskanning — the article of an invoice row that no purchase order row
// gave one (2026-12-01, the user: rows matched to articles also without an
// order). Runs after the IO matching, on the rows still without an article:
// (1) the supplier's article number in the matched supplier's catalog
// (article_suppliers, compared as canon), (2) our own article number among
// the words of the row text (case-insensitive) — the AI writes "Ert art.nr …"
// into the text, as for order confirmations. A hit counts only when it names
// exactly one article; the row's confidence is not touched, the review shows
// the article and lets it be changed. Pure: the service loads the candidates.

export interface CatalogArticle {
  articleId: string;
  supplierArticleNumber: string;
}

export interface RegisterArticle {
  articleId: string;
  articleNumber: string;
}

interface ArticleRow {
  description: string;
  supplierArticleNumber: string | null;
  articleId: string | null;
}

// A word may be an article number when it has a digit and at least three
// characters — "2 mm" or "10 st" never look one up.
const MIN_WORD_LENGTH = 3;
const SEPARATORS = /[\s,;:()[\]{}·|"']+/u;
const EDGES = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

// The words of a row text that may be our article number, in upper case.
export function articleNumberWords(text: string): string[] {
  const words = text
    .split(SEPARATORS)
    .map((word) => word.replace(EDGES, "").toUpperCase())
    .filter((word) => word.length >= MIN_WORD_LENGTH && /\d/.test(word));
  return [...new Set(words)];
}

// What the service loads for the rows without an article: the supplier
// article numbers (canon) and the words of the texts (upper case). The
// supplier's own number is never looked up as ours.
export function rowArticleKeys(rows: readonly ArticleRow[]): { supplierNumbers: string[]; words: string[] } {
  const supplierNumbers = new Set<string>();
  const words = new Set<string>();
  for (const row of rows) {
    if (row.articleId !== null) continue;
    const supplierNumber = row.supplierArticleNumber ? canon(row.supplierArticleNumber) : "";
    if (supplierNumber !== "") supplierNumbers.add(supplierNumber);
    for (const word of articleNumberWords(row.description)) {
      if (canon(word) !== supplierNumber) words.add(word);
    }
  }
  return { supplierNumbers: [...supplierNumbers], words: [...words] };
}

export function matchRowArticles<R extends ArticleRow>(rows: R[], catalog: readonly CatalogArticle[], register: readonly RegisterArticle[]): R[] {
  const only = (ids: string[]): string | null => {
    const distinct = [...new Set(ids)];
    return distinct.length === 1 ? distinct[0]! : null;
  };
  return rows.map((row) => {
    if (row.articleId !== null) return row;
    const supplierNumber = row.supplierArticleNumber ? canon(row.supplierArticleNumber) : "";
    if (supplierNumber !== "") {
      const fromCatalog = only(catalog.filter((c) => canon(c.supplierArticleNumber) === supplierNumber).map((c) => c.articleId));
      if (fromCatalog) return { ...row, articleId: fromCatalog };
    }
    const words = new Set(articleNumberWords(row.description).filter((word) => canon(word) !== supplierNumber));
    const fromText = only(register.filter((a) => words.has(a.articleNumber.toUpperCase())).map((a) => a.articleId));
    return fromText ? { ...row, articleId: fromText } : row;
  });
}
