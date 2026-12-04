import { renderLabelsPdf, type LabelInput } from "../../mail/service/label-pdf.js";
import type {
  AbcClass,
  ArticleLabelsInput,
  CopiedArticlesListQuery,
  CopiedArticlesQuery,
  CopiedArticlesRemoveInput,
  CopiedArticlesSetInput,
  VariantOf,
} from "@navet/shared";
// Kopierat (#28): the cap error is the repository leaf's (its transaction
// throws it); re-exported so the routes import every article error from here.
import { CopiedArticlesTooManyError, type CopiedArticleRow } from "../repository/copied-articles.js";
export { CopiedArticlesTooManyError };
import { DuplicateArticleBarcodeError } from "../repository/article-barcode.js";
import {
  articleCopyPartAllowed,
  deriveLoadingMeters,
  toBaseQuantity,
  type ArticleCopyPart,
  type ArticleType,
  type CreateArticleDrawingInput,
  type CreateArticleGroupInput,
  type CreateArticleInput,
  type CreateArticleRevisionInput,
  type CreateArticleUnitInput,
  type CreateBomComponentInput,
  type CreateDrawingRevisionInput,
  type ListArticlesQuery,
  type UpdateArticleDrawingInput,
  type UpdateArticleGroupInput,
  type UpdateArticleInput,
  type BatchUpdateArticleRow,
  type UpdateArticleRevisionInput,
  type UpdateArticleUnitInput,
  type UpdateBomComponentInput,
  type UpdateDrawingRevisionInput,
} from "@navet/shared";
import type { Db, Tx } from "@navet/db";
import type { ArticleRepository } from "../repository/article.repository.js";
import type { DrawingFileRef, DrawingFileWithData } from "../repository/drawing-files.js";
import type { AuditWriter } from "../../system/repository/audit.repository.js";
import { isForeignKeyViolation, isUniqueViolation } from "../../system/service/db-errors.js";
import { DEFAULT_ARTICLE_SERIES_KEY, SeriesExhaustedError, formatSeriesNumber } from "../../system/service/number-series.js";
import { DEFAULT_SERIAL_SERIES_KEY } from "../../stock/service/serial-numbers.js";
import { COPIED_ARTICLES_MAX, ERROR_CODES, type ImportExportArticleSelection } from "@navet/shared";
import { codeFromName, errorBody } from "../../system/service/error-body.js";
import { assertModeAllowed } from "../../configurator/service/configurator-rules.js";
import { StockLocationNotFoundError } from "../../stock/service/stock.errors.js";
import { batchTrackableArticle, mentionsTracking, resolveTracking, type ArticleTracking } from "../../stock/service/batch-tracking.js";
import { ArticleNotBatchTrackableError, BatchTrackingDisabledError } from "../../stock/service/batch.errors.js";

// Only domain errors the web has a translation for are reported by code; any
// other error (a raw database error, a bug) must not leak its message.
const KNOWN_CODES: ReadonlySet<string> = new Set(Object.values(ERROR_CODES));
const isKnownCode = (code: string | undefined): boolean => code !== undefined && KNOWN_CODES.has(code);

export type BatchUpdateResult =
  | { id: string; ok: true; article: NonNullable<Awaited<ReturnType<ArticleRepository["findById"]>>> }
  | { id: string; ok: false; error: { code: string; message: string } };

export class BomCycleError extends Error {
  constructor(message = "Adding this component would create a circular BOM structure") {
    super(message);
    this.name = "BomCycleError";
  }
}

export class ArticleNotFoundError extends Error {
  constructor(id: string) {
    super(`Article ${id} not found`);
    this.name = "ArticleNotFoundError";
  }
}

// Produktkonfigurator: a template in mode `variants` (mall) is never put on
// a new order row — its variants are. Thrown by assertOrderableArticle from
// the sales/purchase/manufacturing services (→ 409 article-is-template).
export class ArticleIsTemplateError extends Error {
  // Default text is the variants-template refusal; purchase passes the beställningsvara text.
  constructor(public articleNumber: string, message = `${articleNumber} är en mall — välj en variant`) {
    super(message);
    this.name = "ArticleIsTemplateError";
  }
}

// The guard itself — pure, so the three order services share one rule. Runs
// on new rows only (quote/KO create + addRow, IO addRow, inquiry create +
// addRow, new TO incl. the KO row's Skapa TO); an existing row keeps working
// (quantity/price edits, inquiry → IO conversion) — the mode may have been set
// after the row was created. A to_order template is left to delprojekt 4.
export function assertOrderableArticle(article: { articleNumber: string; configuratorMode: "variants" | "to_order" | null }): void {
  if (article.configuratorMode === "variants") throw new ArticleIsTemplateError(article.articleNumber);
}

// Purchase side (IO rows, inquiry rows): neither template mode can be bought — a to_order
// template is made to order, never purchased (4b; stays until 4c decides otherwise).
export function assertPurchasableArticle(article: { articleNumber: string; configuratorMode: "variants" | "to_order" | null }): void {
  assertOrderableArticle(article);
  if (article.configuratorMode === "to_order") {
    throw new ArticleIsTemplateError(article.articleNumber, `${article.articleNumber} är en beställningsvara och kan inte köpas`);
  }
}

// "Kopiera från befintlig artikel": Beredning only goes to a manufactured
// article, Inköp only to a purchased/service one (articleCopyPartAllowed).
export class ArticleCopyPartNotAllowedError extends Error {
  constructor(part: ArticleCopyPart, type: ArticleType) {
    super(`The part "${part}" cannot be copied to a ${type} article`);
    this.name = "ArticleCopyPartNotAllowedError";
  }
}

// Streckkod (EAN, #4) is unique when set — as a GTIN, in any of its forms
// (gtinKey): 409 duplicate-article-barcode. The class lives in the write
// path's leaf (article-barcode.ts); re-exported so the routes import every
// article error from here. The exact-string index is the backstop.
export { DuplicateArticleBarcodeError };
const ARTICLE_BARCODE_UNIQUE = "articles_barcode_unique";
function throwIfBarcodeTaken(err: unknown, barcode: string | null | undefined) {
  if (isUniqueViolation(err, ARTICLE_BARCODE_UNIQUE)) throw new DuplicateArticleBarcodeError(barcode ?? "");
}

// Material och form: the material was deleted between the check and the
// write (the delete locks it FOR UPDATE; the FK fails after it) — the same
// 400 as an unknown material.
function throwIfMaterialGone(err: unknown) {
  if (isForeignKeyViolation(err, "articles_material_id_materials_id_fk")) throw new InvalidReferenceError("Unknown material");
}

export class DuplicateArticleNumberError extends Error {
  constructor(articleNumber: string) {
    super(`An article with number "${articleNumber}" already exists`);
    this.name = "DuplicateArticleNumberError";
  }
}

// A referenced register row (article group / package type) that does not
// exist. Surfaced as 400 — without this check the FK violation became a 500.
export class InvalidReferenceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidReferenceError";
  }
}

// Material och form: a material that is not active cannot be newly chosen
// (one deactivated after it was chosen may stay, like a blocked location).
export class ArticleMaterialInactiveError extends Error {
  constructor() {
    super("Materialet är inaktivt och kan inte väljas.");
    this.name = "ArticleMaterialInactiveError";
  }
}

// Spärrad lagerplats (0185): the article's Lagerplats CHANGED to a blocked
// place — the resolver would skip it anyway, so choosing one is a mistake.
// An unchanged value goes through (Allmänt always sends the field), and a
// place blocked later may stay. 400.
export class DefaultLocationBlockedError extends Error {
  constructor() {
    super("Lagerplatsen är spärrad och kan inte väljas som artikelns lagerplats");
    this.name = "DefaultLocationBlockedError";
  }
}

// Tjänster lagerförs inte (stock.md): an article becomes a Tjänst only
// without stock — on no place, blocked ones included. Otherwise its balance
// would stand in the log forever, invisible to every routine that skips
// services (the user's choice 2026-11-11: refuse, adjust to 0 first). 409.
export class ArticleHasStockError extends Error {
  constructor() {
    super("Artikeln har lagersaldo — justera saldot till 0 innan den görs till tjänst");
    this.name = "ArticleHasStockError";
  }
}

export class BomComponentNotFoundError extends Error {
  constructor(id: string) {
    super(`BOM component row ${id} not found`);
    this.name = "BomComponentNotFoundError";
  }
}

export class ArticleGroupNotFoundError extends Error {
  constructor(id: string) {
    super(`Article group ${id} not found`);
    this.name = "ArticleGroupNotFoundError";
  }
}

export class DuplicateArticleGroupError extends Error {
  constructor(field: "code" | "name", value: string) {
    super(
      field === "code"
        ? `An article group with code ${value} already exists`
        : `An article group named ${value} already exists`
    );
    this.name = "DuplicateArticleGroupError";
  }
}

// One node in the structure tree served by GET /articles/:id/bom-tree.
// quantity/bomRowId are null on the root (the article itself has no BOM row).
export interface BomTreeNode {
  articleId: string;
  articleNumber: string;
  name: string;
  isPhantom: boolean;
  quantity: string | null;
  bomRowId: string | null;
  // "Kalkyl" on the row that brought the node in (false for the root).
  costingOnly: boolean;
  children: BomTreeNode[];
}

export class ArticleFileNotFoundError extends Error {
  constructor(id: string) {
    super(`Article file ${id} not found`);
    this.name = "ArticleFileNotFoundError";
  }
}

// A file already on another drawing revision can't be taken — upload a
// copy instead (one revision, one file).
export class DrawingFileNotLooseError extends Error {
  constructor(id: string) {
    super(`Article file ${id} already belongs to another drawing revision`);
    this.name = "DrawingFileNotLooseError";
  }
}

export class InvalidFileTypeError extends Error {
  constructor(contentType: string) {
    super(`Unsupported file type "${contentType}" — only PDF, JPEG, PNG and DXF are allowed`);
    this.name = "InvalidFileTypeError";
  }
}

// A drawing revision's file is a drawing: PDF, JPEG or PNG, never a DXF.
export class DrawingRevisionFileTypeError extends Error {
  constructor() {
    super("A drawing revision's file must be a PDF, JPEG or PNG — a DXF stays a loose file");
    this.name = "DrawingRevisionFileTypeError";
  }
}

// Drawings are PDF/JPEG/PNG: the formats the printout/merge step can render.
export const ALLOWED_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;
// A loose file may also be a DXF (Plåtdetalj, 2026-12-04): the flat pattern
// the card reads its area from and a laser supplier cuts by. It rides along
// in the mails like any loose file (and to the lego supplier), but never in
// the TO printout or the terminal, and it is never a drawing revision's file.
// Stored under this type whatever the browser called it.
export const DXF_CONTENT_TYPE = "application/dxf";
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

// The type an uploaded file is stored as, or null when it is not allowed.
// A DXF is known by its name and its first bytes (browsers send anything
// from image/vnd.dxf to application/octet-stream for it): an ASCII DXF
// begins with group code 0 (or a 999 comment), a binary one with its
// sentinel.
export function articleFileContentType(filename: string, contentType: string, data: Buffer): string | null {
  if (/\.dxf$/i.test(filename.trim())) {
    const head = data.subarray(0, 64).toString("latin1");
    const looksLikeDxf = head.startsWith("AutoCAD Binary DXF") || /^\s*(0|999)\s*\r?\n/.test(head);
    return looksLikeDxf ? DXF_CONTENT_TYPE : null;
  }
  return (ALLOWED_FILE_TYPES as readonly string[]).includes(contentType) ? contentType : null;
}

// Narrow reader for cross-module use: order rows entered in an alternative
// unit resolve their factor snapshot here — same pattern as
// RegisterReferenceReader/StockBalanceReader.
export interface ArticleUnitReader {
  resolveUnitSelection(
    articleId: string,
    unitId: string | null | undefined
  ): Promise<{ unitId: string | null; unitFactor: number | null }>;
}

// Narrow reader for cross-module use (TO printout, order email attachments)
// — same pattern as RegisterReferenceReader/StockBalanceReader.
// filesWithData: the files in force (loose + the drawings' active
// revisions'), for the order mails. drawingFilesWithData: the ONE rule with
// an order's snapshot and an operation's chosen drawings (drawing-files.ts)
// — the TO printout and the lego mail.
export interface ArticleFileReader {
  listFiles(articleId: string): Promise<{ id: string; filename: string; contentType: string; sizeBytes: number }[]>;
  filesWithData(articleIds: string[]): Promise<{ id: string; filename: string; contentType: string; data: Buffer }[]>;
  drawingFilesWithData(ref: DrawingFileRef): Promise<DrawingFileWithData[]>;
}

export class ArticleRevisionNotFoundError extends Error {
  constructor(id: string) {
    super(`Article revision ${id} not found`);
    this.name = "ArticleRevisionNotFoundError";
  }
}

export class ArticleDrawingNotFoundError extends Error {
  constructor(id: string) {
    super(`Article drawing ${id} not found`);
    this.name = "ArticleDrawingNotFoundError";
  }
}

export class DuplicateRevisionError extends Error {
  constructor(revision: string) {
    super(`Revision "${revision}" already exists`);
    this.name = "DuplicateRevisionError";
  }
}

export class DuplicateDrawingNumberError extends Error {
  constructor(drawingNumber: string) {
    super(`Drawing number "${drawingNumber}" already exists on this article`);
    this.name = "DuplicateDrawingNumberError";
  }
}

// Narrow reader for document printing (offert/orderbekräftelse/IO/förfrågan):
// the active article revision plus drawing numbers with their active revision.
export interface ArticleRevisionReader {
  activeRevisionInfo(
    articleIds: string[]
  ): Promise<Map<string, { revision: string | null; drawings: { drawingNumber: string; revision: string | null }[] }>>;
}

export class RoutingOperationMismatchError extends Error {
  constructor() {
    super("The routing operation does not belong to this article");
    this.name = "RoutingOperationMismatchError";
  }
}

// A "Kalkyl" operation is priced into the pre-calculation but never
// snapshotted onto a manufacturing order, so material tied to it would
// silently fall through to final completion. The manufacturing side refuses
// the other direction (OperationHasLinkedMaterialError).
export class CostingOnlyOperationLinkError extends Error {
  constructor() {
    super("The routing operation is a Kalkyl operation and cannot draw material");
    this.name = "CostingOnlyOperationLinkError";
  }
}

// --- Units (enheter) ---

// The unit is not usable here: unknown in the register, or not the article's
// base unit / one of its alternative units.
export class InvalidUnitError extends Error {
  constructor(message = "The unit is not one of the article's units") {
    super(message);
    this.name = "InvalidUnitError";
  }
}

export class BaseUnitConflictError extends Error {
  constructor() {
    super("The base unit cannot be added as an alternative unit");
    this.name = "BaseUnitConflictError";
  }
}

export class DuplicateArticleUnitError extends Error {
  constructor() {
    super("The article already has this alternative unit");
    this.name = "DuplicateArticleUnitError";
  }
}

export class ArticleUnitNotFoundError extends Error {
  constructor(id: string) {
    super(`Article unit row ${id} not found`);
    this.name = "ArticleUnitNotFoundError";
  }
}

// Changing the base unit would silently change what every factor means.
export class BaseUnitLockedError extends Error {
  constructor() {
    super("The base unit cannot be changed while the article has alternative units");
    this.name = "BaseUnitLockedError";
  }
}

export class ArticleUnitInUseError extends Error {
  constructor() {
    super("The unit is the article's purchase or sales unit and cannot be removed");
    this.name = "ArticleUnitInUseError";
  }
}

// A series-issued number that collides with one typed by hand meanwhile is
// retried with the next free number this many times.
const ARTICLE_NUMBER_UNIQUE = "articles_article_number_unique";
const ARTICLE_NUMBER_RETRIES = 5;

// Påslag per varugrupp (#16): the group's two price markups as the audit
// entry records them — numbers, null = inherits the company's.
function groupMarkups(row: { generalMarkupPercent: string | null; materialMarkupPercent: string | null } | null) {
  return {
    generalMarkupPercent: row?.generalMarkupPercent == null ? null : Number(row.generalMarkupPercent),
    materialMarkupPercent: row?.materialMarkupPercent == null ? null : Number(row.materialMarkupPercent),
  };
}

// `audit` is optional so the many tests that build the service with the
// repository alone keep compiling; app.ts wires the real writer. Only the
// varugrupp's markups write to it (article_group / markups_changed).
// ABC-klassning (#10, etapp 2): the class per article, derived for the whole
// register by the planning module (abc.ts) and bound late in app.ts — the
// article module must not depend on planning. Absent (the fixtures) ⇒ every
// article's abcClass is null and the abcClass filter matches nothing.
// The article as getArticle/listArticles return it: abcClass is only there
// when it was asked for (withAbc or the abcClass filter), so it is optional
// in the type — one shape for both branches instead of a union a caller has
// to narrow.
type ArticleRow = NonNullable<Awaited<ReturnType<ArticleRepository["findById"]>>>;
type ArticleListRow = Awaited<ReturnType<ArticleRepository["list"]>>["rows"][number];
type WithAbc<T> = T & { abcClass?: AbcClass | null };

export interface AbcClassReader {
  abcClassByArticle(): Promise<ReadonlyMap<string, AbcClass>>;
}

// Variant av … (the card, GET /articles/:id?withVariantOf=true): the stocked
// variant's template and choices, null for any other article. Served by the
// configurator and bound late in app.ts like the ABC reader — the article
// module must not depend on the configurator. Absent (the fixtures) ⇒ null.
export interface VariantOfReader {
  variantOf(articleId: string): Promise<VariantOf | null>;
}

export function createArticleService(
  repo: ArticleRepository,
  audit: AuditWriter = { log: async () => {} },
  readers: { abc?: AbcClassReader; variantOf?: VariantOfReader } = {}
) {
  const abcClasses = async (): Promise<ReadonlyMap<string, AbcClass> | null> => (readers.abc ? readers.abc.abcClassByArticle() : null);
  // article_group / markups_changed — only when a price markup actually
  // changed (the dialog always sends both fields). Kundpriser and prislistor
  // are logged the same way: the markup is the same kind of pricing policy.
  async function logGroupMarkups(
    groupId: string,
    before: ReturnType<typeof groupMarkups>,
    after: ReturnType<typeof groupMarkups>,
    userId: string | null
  ) {
    if (
      before.generalMarkupPercent === after.generalMarkupPercent &&
      before.materialMarkupPercent === after.materialMarkupPercent
    ) {
      return;
    }
    await audit.log({ entityType: "article_group", entityId: groupId, action: "markups_changed", detail: { before, after }, userId });
  }

  // A group (or an article) may only point at an article number series.
  async function assertArticleNumberSeries(key: string | null | undefined) {
    if (key && !(await repo.findArticleNumberSeries(key))) throw new InvalidReferenceError("Unknown article number series");
  }

  // A BOM row may only point at one of its OWN article's routing operations —
  // otherwise the material would be tied to a step that never runs on this MO.
  // An ordinary row may not link to a "Kalkyl" operation either: the operation
  // never reaches the MO, so the material would silently fall through to
  // final reporting. A "Kalkyl" ROW never reaches the MO itself, so its link
  // is harmless and allowed (Monitor's file carries one); un-flagging the row
  // re-runs this check with the row's current link.
  async function assertOperationBelongsToArticle(operationId: string, articleId: string, rowCostingOnly: boolean) {
    const operation = await repo.findRoutingOperationById(operationId);
    if (!operation || operation.articleId !== articleId) throw new RoutingOperationMismatchError();
    if (operation.costingOnly && !rowCostingOnly) throw new CostingOnlyOperationLinkError();
  }

  // A chosen Lagerplats must exist (404 StockLocationNotFoundError, mapped
  // once in app.ts — the FK violation was a 500) and may not be a Spärrad
  // lagerplats (0185, DefaultLocationBlockedError).
  async function assertChoosableLocation(locationId: string) {
    const place = await repo.findLocationFlags(locationId);
    if (!place) throw new StockLocationNotFoundError(locationId);
    if (place.blocked) throw new DefaultLocationBlockedError();
  }

  // Material och form: an unknown material is the same 400 as the other
  // registers (the FK violation would be a 500), an inactive one 400 of its own.
  async function assertChoosableMaterial(materialId: string) {
    const active = await repo.materialActive(materialId);
    if (active === null) throw new InvalidReferenceError("Unknown material");
    if (!active) throw new ArticleMaterialInactiveError();
  }

  // A default purchase/sales unit must be the base unit or one of the
  // article's alternative units — anything else would have no factor.
  async function assertUsableDefaultUnit(articleId: string, baseUnitId: string, unitId: string) {
    if (unitId === baseUnitId) return;
    if (!(await repo.findArticleUnit(articleId, unitId))) throw new InvalidUnitError();
  }

  // The register filters that are not columns — ABC-klassning (#10) and
  // Kopierat (#28) — as the id list `repo.list`/`repo.listIds` restrict to,
  // so `total` follows them. Both given: the intersection, in Kopierat's
  // order (listIds re-orders by article number anyway). `onlyIds`
  // undefined = no restriction; [] = nothing matches (the caller short-
  // circuits). `classes` is undefined when the rows need no abcClass, null
  // when asked for but no reader is wired. The ONE place both filters are
  // resolved — listArticles and setCopiedArticles(query) share it.
  async function restrictingIds(
    query: CopiedArticlesQuery,
    userId: string | undefined
  ): Promise<{ onlyIds: string[] | undefined; classes: ReadonlyMap<string, AbcClass> | null | undefined }> {
    const byAbc = (query.abcClass?.length ?? 0) > 0;
    const classes = byAbc || query.withAbc === true ? await abcClasses() : undefined;
    let onlyIds: string[] | undefined;
    if (byAbc) {
      const wanted = new Set<AbcClass>(query.abcClass);
      onlyIds = classes ? [...classes].filter(([, c]) => wanted.has(c)).map(([id]) => id) : [];
    }
    if (query.copied) {
      // The list is the session user's; without one (a caller outside a
      // request) nothing is copied.
      const copied = userId ? await repo.listCopiedArticleIds(userId) : [];
      if (onlyIds === undefined) {
        onlyIds = copied;
      } else {
        const abc = new Set(onlyIds);
        onlyIds = copied.filter((id) => abc.has(id));
      }
    }
    return { onlyIds, classes };
  }

  return {
    async createArticle(input: CreateArticleInput) {
      // "Kopiera från": the type rules first (no database needed), then the
      // source must exist.
      const copy = input.copyFrom;
      for (const part of copy?.parts ?? []) {
        if (!articleCopyPartAllowed(part, input.type)) throw new ArticleCopyPartNotAllowedError(part, input.type);
      }
      const source = copy ? await repo.findById(copy.articleId) : null;
      if (copy && !source) throw new ArticleNotFoundError(copy.articleId);
      // Referenced registers are validated up front so a bad id becomes a
      // 400 instead of surfacing as an FK violation (500) — the importer and
      // the configurator both depend on clean semantics here.
      if (input.groupId && !(await repo.articleGroupExists(input.groupId))) {
        throw new InvalidReferenceError("Unknown article group");
      }
      if (input.articleCodeId && !(await repo.articleCodeExists(input.articleCodeId))) {
        throw new InvalidReferenceError("Unknown article code");
      }
      if (input.packageTypeId && !(await repo.packageTypeExists(input.packageTypeId))) {
        throw new InvalidReferenceError("Unknown package type");
      }
      if (input.materialId) await assertChoosableMaterial(input.materialId);
      // "Lagerplats sätts *** automatiskt" — an article always carries a
      // default location from birth; *** is created on first use. The base
      // unit falls back the same way, to the register's "st" unit.
      if (input.defaultLocationId) await assertChoosableLocation(input.defaultLocationId);
      const defaultLocationId = input.defaultLocationId ?? (await repo.getOrCreateFallbackLocationId());
      let unitId = input.unitId;
      if (unitId) {
        if (!(await repo.findUnitById(unitId))) throw new InvalidUnitError("Unknown unit");
      } else {
        unitId = await repo.getOrCreateDefaultUnitId();
      }
      // Without a copy, alternative units can't exist yet, so defaults may
      // only be the base unit. Copying Information onto the source's base
      // unit brings the source's alternative units along — those are usable
      // defaults too.
      const usableDefaultUnits = new Set([unitId]);
      if (copy?.parts.includes("information") && source!.unitId === unitId) {
        for (const altUnit of await repo.listArticleUnits(source!.id)) usableDefaultUnits.add(altUnit.unitId);
      }
      for (const defaultUnit of [input.purchaseUnitId, input.salesUnitId]) {
        if (defaultUnit && !usableDefaultUnits.has(defaultUnit)) throw new InvalidUnitError();
      }
      const { numberSeriesKey, articleNumber, ...fields } = input;
      const loadingMeters = deriveLoadingMeters(input.palletSpaces, input.loadingMeters) ?? undefined;
      const insert = async (number: string) => {
        const created = await repo.create({ ...fields, articleNumber: number, loadingMeters, unitId, defaultLocationId });
        // The source was deleted between the check above and the transaction.
        if (!created) throw new ArticleNotFoundError(copy!.articleId);
        // Re-read joined so the response carries what the GET does (unit
        // codes, the varugrupp's vatRate).
        return (await repo.findById(created.id))!;
      };

      if (articleNumber !== undefined) {
        try {
          return await insert(articleNumber);
        } catch (err) {
          throwIfMaterialGone(err);
          // Same mapping updateArticle already has — a duplicate number on
          // POST was a raw 500 until the importer needed the 409.
          throwIfBarcodeTaken(err, input.barcode);
          if (isUniqueViolation(err)) throw new DuplicateArticleNumberError(articleNumber);
          throw err;
        }
      }

      // Artikelnummerserie: the one asked for, else the group's, else the
      // default. The claimed number was free when it was issued; a number
      // typed by hand on another article in between makes the insert
      // collide, and the next free number is taken instead (bounded).
      const key =
        numberSeriesKey ?? (input.groupId ? await repo.articleGroupNumberSeries(input.groupId) : null) ?? DEFAULT_ARTICLE_SERIES_KEY;
      for (let attempt = 0; ; attempt++) {
        const issued = await repo.claimArticleNumber(key);
        if (issued === null) throw new InvalidReferenceError("Unknown article number series");
        try {
          return await insert(issued);
        } catch (err) {
          throwIfBarcodeTaken(err, input.barcode);
          if (!isUniqueViolation(err, ARTICLE_NUMBER_UNIQUE)) throw err;
          if (attempt >= ARTICLE_NUMBER_RETRIES) throw new SeriesExhaustedError(key);
        }
      }
    },

    // Ny artikel: the article number series with the number each would
    // issue right now (a preview — nothing is reserved).
    async listArticleNumberSeries() {
      const rows = await repo.listArticleNumberSeries();
      return Promise.all(
        rows.map(async (row) => ({
          key: row.key,
          name: row.name,
          prefix: row.prefix,
          isDefault: row.key === DEFAULT_ARTICLE_SERIES_KEY,
          nextArticleNumber: await repo.previewArticleNumber(row),
        }))
      );
    },

    // Artikelkortets Serienummerserie (0215): the serial number series with
    // the number each would issue next — a preview: nothing is reserved, and
    // a number already on the article is stepped over when it is claimed.
    async listSerialNumberSeries() {
      const rows = await repo.listSerialNumberSeries();
      return rows.map((row) => ({
        key: row.key,
        name: row.name,
        prefix: row.prefix,
        digits: row.digits,
        isDefault: row.key === DEFAULT_SERIAL_SERIES_KEY,
        nextSerialNumber: formatSeriesNumber(row.prefix, row.nextNumber, row.digits),
      }));
    },

    // Etiketter (#4): the labels as a PDF, each article `copies` times in a
    // row. Unknown ids are left out; none known is a 404.
    async renderArticleLabels(input: ArticleLabelsInput) {
      const found = await repo.labelArticles([...new Set(input.articleIds)]);
      if (found.length === 0) throw new ArticleNotFoundError(input.articleIds[0]!);
      const labels: LabelInput[] = found.flatMap((a) =>
        Array.from({ length: input.copies }, () => ({ kind: "article" as const, articleNumber: a.articleNumber, name: a.name, barcode: a.barcode }))
      );
      return renderLabelsPdf(labels, input.format, input.start);
    },

    // `withAbc` (the card, GET /articles/:id?withAbc=true): its ABC class
    // too (null outside the classification's selection or without a reader)
    // — one whole classification per read, so it is opt-in: the
    // configurator and other modules call getArticle many times per request.
    // `withVariantOf` (the card too): the configurator's Variant av … —
    // opt-in for the same reason.
    async getArticle(
      id: string,
      opts: { withAbc?: boolean; withVariantOf?: boolean } = {}
    ): Promise<(WithAbc<ArticleRow> & { variantOf?: VariantOf | null }) | null> {
      const article = await repo.findById(id);
      if (!article) return null;
      if (!opts.withAbc && !opts.withVariantOf) return article;
      const [classes, variantOf] = await Promise.all([
        opts.withAbc ? abcClasses() : undefined,
        opts.withVariantOf ? (readers.variantOf?.variantOf(id) ?? null) : undefined,
      ]);
      return {
        ...article,
        ...(opts.withAbc ? { abcClass: classes?.get(id) ?? null } : {}),
        ...(opts.withVariantOf ? { variantOf: variantOf ?? null } : {}),
      };
    },

    // ABC-klassning: the class per row from ONE classification, only when
    // asked for (`withAbc`, or the abcClass filter, which needs it) — the
    // ArticlePicker searches this list on every keystroke. The abcClass and
    // Kopierat (`copied=true`, #28) filters become an id list for the
    // repository so `total` follows them; see restrictingIds. `userId` is
    // the session user whose Kopierat applies — the routes pass it, the
    // other callers (fixtures, tests without the filter) leave it out.
    async listArticles(query: ListArticlesQuery, userId?: string): Promise<{ rows: WithAbc<ArticleListRow>[]; total: number }> {
      const { onlyIds, classes } = await restrictingIds(query, userId);
      if (onlyIds?.length === 0) return { rows: [], total: 0 };
      const page = await repo.list(query, { onlyIds });
      if (classes === undefined) return page;
      return { ...page, rows: page.rows.map((row) => ({ ...row, abcClass: classes?.get(row.id) ?? null })) };
    },

    // --- Kopierat (#28): the user's own working list of articles ---

    // `details` adds the articles themselves (the page Kopierat); the ids are
    // always there, in the list's order either way.
    async listCopiedArticles(
      userId: string,
      query: CopiedArticlesListQuery = {}
    ): Promise<{ count: number; articleIds: string[]; articles?: CopiedArticleRow[] }> {
      if (query.details) {
        const rows = await repo.listCopiedArticleRows(userId);
        return { count: rows.length, articleIds: rows.map((row) => row.id), articles: rows };
      }
      const articleIds = await repo.listCopiedArticleIds(userId);
      return { count: articleIds.length, articleIds };
    },

    // `articleIds` in the order to keep, or `query` = every hit of the
    // register's search and filters (the SAME where as listArticles, via
    // restrictingIds + repo.listIds — never a copy of the conditions). The
    // cap, the ordering and the add/replace semantics are the repository's
    // (copied-articles.ts); over the cap nothing is written.
    async setCopiedArticles(userId: string, input: CopiedArticlesSetInput): Promise<{ count: number; added: number }> {
      let articleIds: readonly string[];
      if (input.articleIds !== undefined) {
        articleIds = input.articleIds;
      } else {
        const { onlyIds } = await restrictingIds(input.query!, userId);
        articleIds = onlyIds?.length === 0 ? [] : await repo.listIds(input.query!, { onlyIds });
        // Every hit is a distinct, existing article, so more than the cap
        // can never fit — refuse here, before the repository binds one
        // parameter per id (a register of more than 65 535 articles would
        // otherwise hit Postgres' parameter limit as a 500). Outside the
        // lock on purpose: the result can only be over the cap.
        if (articleIds.length > COPIED_ARTICLES_MAX) {
          const count =
            input.mode === "replace"
              ? articleIds.length
              : new Set([...(await repo.listCopiedArticleIds(userId)), ...articleIds]).size;
          throw new CopiedArticlesTooManyError(count);
        }
      }
      return repo.setCopiedArticles(userId, articleIds, input.mode);
    },

    // The import exports' article selection (#35): Kopierat, article number
    // from/to (byte order), varugrupp, type and active only — resolved by the
    // register's own where (restrictingIds + repo.listIds, as Kopiera alla
    // träffar), never a copy of the conditions. null = no selection, the
    // whole register; the ids come in article number order otherwise.
    async selectArticleIds(selection: ImportExportArticleSelection, userId: string | undefined): Promise<string[] | null> {
      const range =
        selection.articleNumberFrom !== undefined || selection.articleNumberTo !== undefined
          ? [{ from: selection.articleNumberFrom, to: selection.articleNumberTo }]
          : undefined;
      const restricted =
        selection.copied === true ||
        range !== undefined ||
        selection.groupId !== undefined ||
        selection.type !== undefined ||
        selection.activeOnly === true;
      if (!restricted) return null;
      const { onlyIds } = await restrictingIds({ copied: selection.copied === true }, userId);
      if (onlyIds?.length === 0) return [];
      return repo.listIds(
        { type: selection.type ? [selection.type] : undefined, groupId: selection.groupId, articleNumberRanges: range, activeOnly: selection.activeOnly === true },
        { onlyIds }
      );
    },

    async removeCopiedArticles(userId: string, input: CopiedArticlesRemoveInput): Promise<{ count: number }> {
      return repo.removeCopiedArticles(userId, input.articleIds);
    },

    async clearCopiedArticles(userId: string): Promise<{ count: 0 }> {
      return repo.clearCopiedArticles(userId);
    },

    // `userId` is only read by the händelselogg below (Prognosstyrd); the
    // batch editor and the fixtures leave it out.
    async updateArticle(id: string, input: UpdateArticleInput, userId: string | null = null) {
      const article = await repo.findById(id);
      if (!article) throw new ArticleNotFoundError(id);

      if (input.groupId && !(await repo.articleGroupExists(input.groupId))) {
        throw new InvalidReferenceError("Unknown article group");
      }
      if (input.articleCodeId && !(await repo.articleCodeExists(input.articleCodeId))) {
        throw new InvalidReferenceError("Unknown article code");
      }
      // Same 400 as createArticle — the FK violation was a 500.
      if (input.packageTypeId && input.packageTypeId !== article.packageTypeId && !(await repo.packageTypeExists(input.packageTypeId))) {
        throw new InvalidReferenceError("Unknown package type");
      }
      // Only a changed material is tried, like the Lagerplats below.
      if (input.materialId && input.materialId !== article.materialId) await assertChoosableMaterial(input.materialId);
      // Only a changed Lagerplats is tried: the kept one exists (FK), and a
      // place blocked after it was chosen may stay.
      if (input.defaultLocationId && input.defaultLocationId !== article.defaultLocationId) {
        await assertChoosableLocation(input.defaultLocationId);
      }

      if (input.unitId !== undefined && input.unitId !== article.unitId) {
        if (!(await repo.findUnitById(input.unitId))) throw new InvalidUnitError("Unknown unit");
        if ((await repo.countArticleUnits(id)) > 0) throw new BaseUnitLockedError();
      }
      const baseUnitId = input.unitId ?? article.unitId;
      if (input.purchaseUnitId) await assertUsableDefaultUnit(id, baseUnitId, input.purchaseUnitId);
      if (input.salesUnitId) await assertUsableDefaultUnit(id, baseUnitId, input.salesUnitId);

      // Pallplatser → flakmeter, but never over a flakmeter the user already has.
      let effective = input;
      if (input.palletSpaces !== undefined && input.loadingMeters === undefined && article.loadingMeters === null) {
        const derived = deriveLoadingMeters(input.palletSpaces, undefined);
        if (derived !== undefined) effective = { ...input, loadingMeters: derived };
      }
      const write = async (ex?: Db | Tx) => {
        try {
          await repo.update(id, effective, ex);
        } catch (err) {
          throwIfMaterialGone(err);
          throwIfBarcodeTaken(err, input.barcode);
          if (isUniqueViolation(err)) throw new DuplicateArticleNumberError(input.articleNumber ?? "");
          throw err;
        }
      };
      // Produktkonfigurator: a template article may not change into a type (or
      // become a phantom) its mode does not allow (ConfiguratorModeNotAllowedError).
      // The check and the write run in ONE transaction holding the article row
      // FOR UPDATE, which the template writers (createTemplate/updateTemplate/
      // createVariants) read FOR SHARE — so a mode that is set between the
      // check and the write is impossible, and vice versa. The row is locked
      // whenever the patch mentions type/isPhantom (not only when the unlocked
      // read above says they change): the comparison is made against the LOCKED
      // row, so a concurrent change can never slip past as "unchanged". A patch
      // without those fields writes as before.
      //
      // Batchstyrd (#8) is decided under the same lock, whenever the patch
      // mentions it (or the type/phantom, which may make the article one that
      // cannot be batchstyrd): the stock writers read the flag FOR KEY SHARE
      // (trackedArticleIds) and the draws hold the article FOR NO KEY
      // UPDATE, so the change waits for them and they for it.
      let trackingChange: { before: ArticleTracking; after: ArticleTracking } | null = null;
      // Serienummer skapas decides whether the stock is lagerspårat and the
      // Serienummerserie where the numbers come from — both are changed under
      // the same lock as Spårning.
      let assignedAtChange: { before: "receipt" | "delivery"; after: "receipt" | "delivery" } | null = null;
      if (
        input.type !== undefined ||
        input.isPhantom !== undefined ||
        mentionsTracking(input) ||
        input.serialAssignedAt !== undefined ||
        input.serialSeriesKey !== undefined
      ) {
        await repo.transaction(async (tx) => {
          const locked = await repo.lockArticle(tx, id);
          if (!locked) throw new ArticleNotFoundError(id);
          const typeChanges = input.type !== undefined && input.type !== locked.type;
          const phantomChanges = input.isPhantom !== undefined && input.isPhantom !== locked.isPhantom;
          // On: only an article that can carry a batch, and only while the
          // system setting is on (read FOR SHARE and held to the commit —
          // the setting cannot be switched off past this article). Off: always
          // allowed (beslut 10) — the batches stay in the log, are no longer
          // asked for or shown, and are there again if the flag comes back.
          // An article that becomes a Tjänst or a phantom loses the tracking.
          // The request's `tracking`/`batchTracked` are resolved against the
          // LOCKED row by the one rule (resolveTracking).
          const trackable = batchTrackableArticle({ type: input.type ?? locked.type, isPhantom: input.isPhantom ?? locked.isPhantom });
          const wanted = resolveTracking(locked.tracking, input);
          if (input.serialSeriesKey !== undefined) await repo.assertSerialSeries(tx, input.serialSeriesKey);
          if (input.serialAssignedAt !== undefined && input.serialAssignedAt !== locked.serialAssignedAt) {
            assignedAtChange = { before: locked.serialAssignedAt, after: input.serialAssignedAt };
          }
          const asksOn = input.tracking !== undefined ? input.tracking !== "none" : input.batchTracked === true;
          if (asksOn && !trackable) throw new ArticleNotBatchTrackableError();
          const tracking: ArticleTracking = trackable ? wanted : "none";
          if (tracking !== "none" && locked.tracking === "none" && !(await repo.batchTrackingEnabled(tx))) throw new BatchTrackingDisabledError();
          // The alias never reaches the UPDATE; the resolved sort does.
          const { batchTracked: _alias, tracking: _sent, ...withoutTracking } = effective;
          void _alias;
          void _sent;
          effective = withoutTracking;
          if (tracking !== locked.tracking) {
            trackingChange = { before: locked.tracking, after: tracking };
            effective = { ...effective, tracking };
          }
          if (typeChanges || phantomChanges) {
            const mode = await repo.configuratorModeFor(id, tx);
            if (mode) assertModeAllowed({ type: input.type ?? locked.type, isPhantom: input.isPhantom ?? locked.isPhantom }, mode);
          }
          // Tjänst only without stock — read under the row lock taken above,
          // which waits for a stock writer that already wrote a row (its FK
          // holds the article until commit); a writer that has not yet asked
          // for the type waits for this transaction (stockedArticleIds) and
          // sees Tjänst. stocked-article.ts has the rule.
          if (typeChanges && input.type === "service" && (await repo.articleHoldsStock(tx, id))) {
            throw new ArticleHasStockError();
          }
          await write(tx);
        });
      } else {
        await write();
      }
      // Prognosstyrd (#10) is logged on the article: switching it on or off
      // changes what the behovsberäkning plans for, which the log should
      // explain afterwards. The other planning fields are not logged (as
      // before) — only this flag turns a whole demand source on or off.
      // Batchstyrd (#8) is logged the same way: it changes how every stock
      // movement of the article is booked from here on.
      const batchChange = trackingChange as { before: ArticleTracking; after: ArticleTracking } | null;
      const assignedChange = assignedAtChange as { before: "receipt" | "delivery"; after: "receipt" | "delivery" } | null;
      // Serienummer skapas is logged for the same reason, on its own row.
      if (assignedChange) {
        await audit.log({
          entityType: "article",
          entityId: id,
          action: "updated",
          detail: {
            articleNumber: article.articleNumber,
            before: { serialAssignedAt: assignedChange.before },
            after: { serialAssignedAt: assignedChange.after },
          },
          userId,
        });
      }
      if (batchChange) {
        await audit.log({
          entityType: "article",
          entityId: id,
          action: "updated",
          detail: {
            articleNumber: article.articleNumber,
            // Between Ingen and Batch the entry is the one it always was
            // (batchTracked); a change that involves Serienummer names the sort.
            ...(batchChange.before !== "serial" && batchChange.after !== "serial"
              ? { before: { batchTracked: batchChange.before === "batch" }, after: { batchTracked: batchChange.after === "batch" } }
              : { before: { tracking: batchChange.before }, after: { tracking: batchChange.after } }),
          },
          userId,
        });
      }
      if (input.forecastControlled !== undefined && input.forecastControlled !== article.forecastControlled) {
        await audit.log({
          entityType: "article",
          entityId: id,
          action: "updated",
          detail: {
            articleNumber: article.articleNumber,
            before: { forecastControlled: article.forecastControlled },
            after: { forecastControlled: input.forecastControlled },
          },
          userId,
        });
      }
      // Re-read joined so the response carries unit codes like the GET.
      return repo.findById(id);
    },

    // Inline editing in the register: each row goes through updateArticle in
    // its own transaction, so one rejected row never blocks the others.
    // Results come back in request order.
    async updateArticlesBatch(rows: BatchUpdateArticleRow[]): Promise<{ results: BatchUpdateResult[] }> {
      const results: BatchUpdateResult[] = [];
      for (const { id, ...patch } of rows) {
        try {
          results.push({ id, ok: true, article: (await this.updateArticle(id, patch))! });
        } catch (err) {
          if (err instanceof Error && isKnownCode(codeFromName(err.name))) {
            const { error, code } = errorBody(err);
            results.push({ id, ok: false, error: { code: code!, message: error } });
          } else {
            console.error("updateArticlesBatch: unexpected error for article", id, err);
            results.push({ id, ok: false, error: { code: "unexpected", message: "Kunde inte spara raden" } });
          }
        }
      }
      return { results };
    },

    // --- Alternative units (alternativa enheter) ---

    async listArticleUnits(articleId: string) {
      if (!(await repo.findById(articleId))) throw new ArticleNotFoundError(articleId);
      return repo.listArticleUnits(articleId);
    },

    async addArticleUnit(articleId: string, input: CreateArticleUnitInput) {
      const article = await repo.findById(articleId);
      if (!article) throw new ArticleNotFoundError(articleId);
      if (!(await repo.findUnitById(input.unitId))) throw new InvalidUnitError("Unknown unit");
      if (input.unitId === article.unitId) throw new BaseUnitConflictError();
      if (await repo.findArticleUnit(articleId, input.unitId)) throw new DuplicateArticleUnitError();
      return repo.addArticleUnit(articleId, input.unitId, input.quantityPerBase);
    },

    async updateArticleUnit(articleId: string, rowId: string, input: UpdateArticleUnitInput) {
      const row = await repo.updateArticleUnit(articleId, rowId, input.quantityPerBase);
      if (!row) throw new ArticleUnitNotFoundError(rowId);
      return row;
    },

    async removeArticleUnit(articleId: string, rowId: string) {
      const article = await repo.findById(articleId);
      if (!article) throw new ArticleNotFoundError(articleId);
      const row = await repo.findArticleUnitRow(articleId, rowId);
      if (!row) throw new ArticleUnitNotFoundError(rowId);
      if (row.unitId === article.purchaseUnitId || row.unitId === article.salesUnitId) {
        throw new ArticleUnitInUseError();
      }
      await repo.deleteArticleUnit(articleId, rowId);
    },

    // Resolves a row-level unit choice for an article: null/base unit → no
    // snapshot, alternative unit → its snapshotted factor. Shared by BOM rows
    // here and order rows in purchase/sales (via ArticleUnitReader).
    async resolveUnitSelection(articleId: string, unitId: string | null | undefined) {
      if (!unitId) return { unitId: null, unitFactor: null };
      const article = await repo.findById(articleId);
      if (!article) throw new ArticleNotFoundError(articleId);
      if (unitId === article.unitId) return { unitId: null, unitFactor: null };
      const altUnit = await repo.findArticleUnit(articleId, unitId);
      if (!altUnit) throw new InvalidUnitError();
      return { unitId, unitFactor: Number(altUnit.quantityPerBase) };
    },

    async updateStandardCost(id: string, standardCost: number) {
      const article = await repo.findById(id);
      if (!article) throw new ArticleNotFoundError(id);
      return repo.updateStandardCost(id, standardCost);
    },

    // Narrow sibling of updateStandardCost, for the costing module's "Sätt
    // försäljningspris". Deliberately not routed through updateArticle: that
    // would make costing depend on the whole UpdateArticleInput shape and its
    // unit validation, for a single numeric field.
    async updateSalesPrice(id: string, salesPrice: number) {
      const article = await repo.findById(id);
      if (!article) throw new ArticleNotFoundError(id);
      return repo.update(id, { salesPrice });
    },

    // Each row carries its component's drawings with the active revision and
    // its file (the Beredning's structure rows link them).
    async getBom(parentArticleId: string) {
      const rows = await repo.getBomComponents(parentArticleId);
      const drawings = await repo.currentDrawingsByArticle([...new Set(rows.map((r) => r.componentArticleId))]);
      return rows.map((row) => ({ ...row, componentDrawings: drawings.get(row.componentArticleId) ?? [] }));
    },

    // Full structure tree for the article card's Beredning view. Unlike
    // explodeBom this preserves the hierarchy as authored: nothing is merged
    // and phantom articles appear as their own nodes with children.
    async getBomTree(articleId: string): Promise<BomTreeNode> {
      const root = await repo.findById(articleId);
      if (!root) throw new ArticleNotFoundError(articleId);

      const walk = async (parentId: string, path: Set<string>): Promise<BomTreeNode[]> => {
        if (path.has(parentId)) {
          throw new Error(`Cyclic BOM detected at article ${parentId} — this should be impossible`);
        }
        const nextPath = new Set(path).add(parentId);

        const rows = await repo.getBomComponents(parentId);
        return Promise.all(
          rows.map(async (row) => ({
            articleId: row.componentArticleId,
            articleNumber: row.componentArticleNumber,
            name: row.componentName,
            isPhantom: row.componentIsPhantom,
            quantity: row.quantity,
            bomRowId: row.id,
            costingOnly: row.costingOnly,
            children: await walk(row.componentArticleId, nextPath),
          }))
        );
      };

      return {
        articleId: root.id,
        articleNumber: root.articleNumber,
        name: root.name,
        isPhantom: root.isPhantom,
        quantity: null,
        bomRowId: null,
        costingOnly: false,
        children: await walk(articleId, new Set()),
      };
    },

    async createArticleGroup(input: CreateArticleGroupInput, userId: string | null = null) {
      await assertArticleNumberSeries(input.numberSeriesKey);
      await repo.resolveDimensions({ costCenterId: input.defaultCostCenterId });
      if (await repo.findArticleGroupByCode(input.code)) throw new DuplicateArticleGroupError("code", input.code);
      if (await repo.findArticleGroupByName(input.name)) throw new DuplicateArticleGroupError("name", input.name);
      const row = await repo.createArticleGroup(input);
      await logGroupMarkups(row.id, groupMarkups(null), groupMarkups(row), userId);
      return row;
    },

    async updateArticleGroup(id: string, input: UpdateArticleGroupInput, userId: string | null = null) {
      await assertArticleNumberSeries(input.numberSeriesKey);
      // Read once when either the Kostnadsställe or a markup is sent: the
      // former is validated against it, the latter audited against it.
      const markupsSent = input.generalMarkupPercent !== undefined || input.materialMarkupPercent !== undefined;
      const current =
        input.defaultCostCenterId !== undefined || markupsSent ? await repo.findArticleGroupById(id) : null;
      // Kostnadsställe (förval): a new choice must be active; the kept one may stay.
      if (input.defaultCostCenterId !== undefined) {
        if (!current) throw new ArticleGroupNotFoundError(id);
        await repo.resolveDimensions({ costCenterId: input.defaultCostCenterId }, { existing: { costCenterId: current.defaultCostCenterId, projectId: null } });
      }
      // A group may of course keep its own code/name, so conflicts only
      // count when they sit on a different row.
      const byCode = await repo.findArticleGroupByCode(input.code);
      if (byCode && byCode.id !== id) throw new DuplicateArticleGroupError("code", input.code);
      const byName = await repo.findArticleGroupByName(input.name);
      if (byName && byName.id !== id) throw new DuplicateArticleGroupError("name", input.name);

      const row = await repo.updateArticleGroup(id, input);
      if (!row) throw new ArticleGroupNotFoundError(id);
      if (markupsSent) await logGroupMarkups(id, groupMarkups(current), groupMarkups(row), userId);
      return row;
    },

    // Quantity/unit and the operation link are editable — swapping the
    // component is remove + add, so the cycle check in addBomComponent stays
    // the single validation point.
    async updateBomComponent(parentArticleId: string, rowId: string, input: UpdateBomComponentInput) {
      const existing = await repo.findBomComponentRow(parentArticleId, rowId);
      if (!existing) throw new BomComponentNotFoundError(rowId);

      // The link and the Kalkyl flag are checked together as the row WILL be:
      // a new link against the row's (possibly new) flag, and a row losing its
      // flag against the link it keeps.
      const effectiveLink = input.routingOperationId !== undefined ? input.routingOperationId : existing.routingOperationId;
      const effectiveCostingOnly = input.costingOnly ?? existing.costingOnly;
      if (effectiveLink && (input.routingOperationId !== undefined || input.costingOnly !== undefined)) {
        await assertOperationBelongsToArticle(effectiveLink, parentArticleId, effectiveCostingOnly);
      }

      // The unit the incoming quantity is expressed in: the newly chosen unit
      // when the PATCH sets one, otherwise the row's current unit.
      let unitPatch: { unitId?: string | null; unitFactor?: number | null } = {};
      let effectiveFactor = existing.unitFactor !== null ? Number(existing.unitFactor) : null;
      if (input.unitId !== undefined) {
        const selection = await this.resolveUnitSelection(existing.componentArticleId, input.unitId);
        unitPatch = selection;
        effectiveFactor = selection.unitFactor;
      }

      const row = await repo.updateBomComponent(parentArticleId, rowId, {
        ...unitPatch,
        quantity: input.quantity !== undefined ? toBaseQuantity(input.quantity, effectiveFactor) : undefined,
        routingOperationId: input.routingOperationId,
        position: input.position,
        costingOnly: input.costingOnly,
      });
      if (!row) throw new BomComponentNotFoundError(rowId);
      return row;
    },

    async removeBomComponent(parentArticleId: string, rowId: string) {
      const row = await repo.deleteBomComponent(parentArticleId, rowId);
      if (!row) throw new BomComponentNotFoundError(rowId);
    },

    async listArticleGroups() {
      return repo.listArticleGroups();
    },

    // --- Attached files (ritningar) ---

    async listFiles(articleId: string) {
      if (!(await repo.findById(articleId))) throw new ArticleNotFoundError(articleId);
      return repo.listFiles(articleId);
    },

    // drawingRevisionId: the upload is that drawing revision's file (a file
    // it had is replaced); otherwise a loose file as before.
    async addFile(
      articleId: string,
      file: { filename: string; contentType: string; data: Buffer },
      drawingRevisionId: string | null = null
    ) {
      if (!(await repo.findById(articleId))) throw new ArticleNotFoundError(articleId);
      const contentType = articleFileContentType(file.filename, file.contentType, file.data);
      if (contentType === null) throw new InvalidFileTypeError(file.contentType);
      if (drawingRevisionId && !(await repo.findArticleDrawingRevision(articleId, drawingRevisionId))) {
        throw new ArticleRevisionNotFoundError(drawingRevisionId);
      }
      if (drawingRevisionId && contentType === DXF_CONTENT_TYPE) throw new DrawingRevisionFileTypeError();
      return repo.addFile({
        articleId,
        filename: file.filename,
        contentType,
        sizeBytes: file.data.length,
        data: file.data,
        drawingRevisionId,
      });
    },

    // One of the article's loose files becomes the drawing revision's file.
    async linkDrawingRevisionFile(articleId: string, drawingId: string, revisionId: string, fileId: string) {
      if (!(await repo.findDrawing(articleId, drawingId))) throw new ArticleDrawingNotFoundError(drawingId);
      if (!(await repo.findDrawingRevision(drawingId, revisionId))) throw new ArticleRevisionNotFoundError(revisionId);
      const result = await repo.linkFileToDrawingRevision(articleId, revisionId, fileId);
      if (result.kind === "not-found") throw new ArticleFileNotFoundError(fileId);
      if (result.kind === "not-loose") throw new DrawingFileNotLooseError(fileId);
      if (result.kind === "not-drawing") throw new DrawingRevisionFileTypeError();
    },

    async drawingFilesWithData(ref: DrawingFileRef) {
      return repo.drawingFilesWithData(ref);
    },

    async downloadFile(articleId: string, fileId: string) {
      const row = await repo.findFile(articleId, fileId);
      if (!row) throw new ArticleFileNotFoundError(fileId);
      return row;
    },

    async deleteFile(articleId: string, fileId: string) {
      const row = await repo.deleteFile(articleId, fileId);
      if (!row) throw new ArticleFileNotFoundError(fileId);
    },

    async filesWithData(articleIds: string[]) {
      return repo.filesWithData(articleIds);
    },

    // --- Artikelrevisioner ---

    async listPriceHistory(articleId: string) {
      if (!(await repo.findById(articleId))) throw new ArticleNotFoundError(articleId);
      return repo.listPriceHistory(articleId);
    },

    async listRevisions(articleId: string) {
      if (!(await repo.findById(articleId))) throw new ArticleNotFoundError(articleId);
      return repo.listRevisions(articleId);
    },

    async createRevision(articleId: string, input: CreateArticleRevisionInput) {
      if (!(await repo.findById(articleId))) throw new ArticleNotFoundError(articleId);
      try {
        return await repo.createRevision(articleId, input);
      } catch (err) {
        if (isUniqueViolation(err)) throw new DuplicateRevisionError(input.revision);
        throw err;
      }
    },

    async updateRevision(articleId: string, revisionId: string, input: UpdateArticleRevisionInput) {
      try {
        const row = await repo.updateRevision(articleId, revisionId, input);
        if (!row) throw new ArticleRevisionNotFoundError(revisionId);
        return row;
      } catch (err) {
        if (isUniqueViolation(err)) throw new DuplicateRevisionError(input.revision ?? "");
        throw err;
      }
    },

    async deleteRevision(articleId: string, revisionId: string) {
      const row = await repo.deleteRevision(articleId, revisionId);
      if (!row) throw new ArticleRevisionNotFoundError(revisionId);
    },

    // --- Ritningsnummer & ritningsrevisioner ---

    async listDrawings(articleId: string) {
      if (!(await repo.findById(articleId))) throw new ArticleNotFoundError(articleId);
      return repo.listDrawings(articleId);
    },

    async createDrawing(articleId: string, input: CreateArticleDrawingInput) {
      if (!(await repo.findById(articleId))) throw new ArticleNotFoundError(articleId);
      try {
        return await repo.createDrawing(articleId, input);
      } catch (err) {
        if (isUniqueViolation(err)) throw new DuplicateDrawingNumberError(input.drawingNumber);
        throw err;
      }
    },

    async updateDrawing(articleId: string, drawingId: string, input: UpdateArticleDrawingInput) {
      try {
        const row = await repo.updateDrawing(articleId, drawingId, input);
        if (!row) throw new ArticleDrawingNotFoundError(drawingId);
        return row;
      } catch (err) {
        if (isUniqueViolation(err)) throw new DuplicateDrawingNumberError(input.drawingNumber);
        throw err;
      }
    },

    async deleteDrawing(articleId: string, drawingId: string) {
      const row = await repo.deleteDrawing(articleId, drawingId);
      if (!row) throw new ArticleDrawingNotFoundError(drawingId);
    },

    async createDrawingRevision(articleId: string, drawingId: string, input: CreateDrawingRevisionInput) {
      if (!(await repo.findDrawing(articleId, drawingId))) throw new ArticleDrawingNotFoundError(drawingId);
      try {
        return await repo.createDrawingRevision(drawingId, input);
      } catch (err) {
        if (isUniqueViolation(err)) throw new DuplicateRevisionError(input.revision);
        throw err;
      }
    },

    async updateDrawingRevision(
      articleId: string,
      drawingId: string,
      revisionId: string,
      input: UpdateDrawingRevisionInput
    ) {
      if (!(await repo.findDrawing(articleId, drawingId))) throw new ArticleDrawingNotFoundError(drawingId);
      try {
        const row = await repo.updateDrawingRevision(drawingId, revisionId, input);
        if (!row) throw new ArticleRevisionNotFoundError(revisionId);
        return row;
      } catch (err) {
        if (isUniqueViolation(err)) throw new DuplicateRevisionError(input.revision ?? "");
        throw err;
      }
    },

    async deleteDrawingRevision(articleId: string, drawingId: string, revisionId: string) {
      if (!(await repo.findDrawing(articleId, drawingId))) throw new ArticleDrawingNotFoundError(drawingId);
      const row = await repo.deleteDrawingRevision(drawingId, revisionId);
      if (!row) throw new ArticleRevisionNotFoundError(revisionId);
    },

    // For document printing (ArticleRevisionReader).
    async activeRevisionInfo(articleIds: string[]) {
      return repo.activeRevisionInfo(articleIds);
    },

    // A cycle — the component itself, or one whose structure already
    // contains the parent (A contains B, B contains C, then C → A) — is
    // refused by the repository, which checks and inserts in ONE transaction
    // under the structure lock (bom-write.ts). The check used to run here,
    // unlocked and before the INSERT's transaction, so two concurrent adds
    // A → B and B → A both passed.
    async addBomComponent(parentArticleId: string, input: CreateBomComponentInput) {
      const parent = await repo.findById(parentArticleId);
      if (!parent) throw new ArticleNotFoundError(parentArticleId);

      const component = await repo.findById(input.componentArticleId);
      if (!component) throw new ArticleNotFoundError(input.componentArticleId);

      if (input.routingOperationId) {
        await assertOperationBelongsToArticle(input.routingOperationId, parentArticleId, input.costingOnly ?? false);
      }

      // The quantity is entered in the chosen unit (one of the COMPONENT's
      // units) — stored in the component's base unit with the factor
      // snapshotted for display.
      const selection = await this.resolveUnitSelection(input.componentArticleId, input.unitId);
      // The same component may already sit on another row (migration 0176
      // dropped the unique (parent, component)) — allowed; the card warns
      // about it from the row list, nothing is refused here.
      const row = await repo.addBomComponent(parentArticleId, {
        ...input,
        quantity: toBaseQuantity(input.quantity, selection.unitFactor),
        unitId: selection.unitId,
        unitFactor: selection.unitFactor,
      });
      if (!row) throw new BomCycleError();
      return row;
    },

    // Is `candidateAncestorId` reachable by walking down from `articleId`'s BOM
    // tree (itself included)? One recursive query (bom-write.ts) — the
    // configurator's guard on a configurator row; addBomComponent checks the
    // same thing under the structure lock.
    async isDescendant(articleId: string, candidateAncestorId: string): Promise<boolean> {
      return repo.bomReaches(articleId, candidateAncestorId);
    },
  };
}

export type ArticleService = ReturnType<typeof createArticleService>;
