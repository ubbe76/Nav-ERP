import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ZodTypeAny } from "zod";
import { sql } from "drizzle-orm";
import { db } from "@navet/db";
import {
  listAbcQuerySchema,
  listAccountsQuerySchema,
  listArticlesQuerySchema,
  listAuditLogQuerySchema,
  listBankFilesQuerySchema,
  listCustomersQuerySchema,
  listDeviationsQuerySchema,
  listEmailLogQuerySchema,
  listExchangeRatesQuerySchema,
  listFixedAssetsQuerySchema,
  listInquiriesQuerySchema,
  listInvoiceScansQuerySchema,
  listInvoicesQuerySchema,
  listManufacturingOrdersQuerySchema,
  listOpenInvoicesQuerySchema,
  listOpenSupplierInvoicesQuerySchema,
  listPaymentBatchesQuerySchema,
  listPaymentsQuerySchema,
  listPriceListsQuerySchema,
  listPurchaseInvoiceBasisQuerySchema,
  listPurchaseOrdersQuerySchema,
  listSalesOrdersQuerySchema,
  listShipmentsQuerySchema,
  listStockBalancesQuerySchema,
  listStockBatchesQuerySchema,
  listStockCountsQuerySchema,
  listStockLocationRegisterQuerySchema,
  listStockTransactionsQuerySchema,
  listSupplierInvoicesQuerySchema,
  listSupplierPaymentsQuerySchema,
  listSuppliersQuerySchema,
  listTimeReportsQuerySchema,
  listVerificationsQuerySchema,
} from "@navet/shared";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";

// Sortering (Nav som program 2, förslag 4): every key every sortable list
// takes, both ways, is a query the database runs — an ORDER BY on an
// expression the list's query cannot sort by (a column outside GROUP BY, an
// alias) fails even without rows. The keys are read from the lists' own
// schemas, so a new key is covered the moment it is added. The orderings
// themselves are tested per list (list-sort*.test.ts).

// The lists as the web pages ask for them (their fixed params included).
const LISTS: { url: string; schema: ZodTypeAny }[] = [
  { url: "/purchase-orders", schema: listPurchaseOrdersQuerySchema },
  { url: "/suppliers", schema: listSuppliersQuerySchema },
  { url: "/inquiries", schema: listInquiriesQuerySchema },
  { url: "/invoice-scans", schema: listInvoiceScansQuerySchema },
  { url: "/open-supplier-invoices", schema: listOpenSupplierInvoicesQuerySchema },
  { url: "/purchase-invoice-basis", schema: listPurchaseInvoiceBasisQuerySchema },
  { url: "/supplier-invoices", schema: listSupplierInvoicesQuerySchema },
  { url: "/supplier-payments", schema: listSupplierPaymentsQuerySchema },
  { url: "/payment-batches", schema: listPaymentBatchesQuerySchema },
  { url: "/bank-files?direction=credit", schema: listBankFilesQuerySchema },
  { url: "/bank-files?direction=debit", schema: listBankFilesQuerySchema },
  { url: "/sales-orders?kind=order&withOutlook=true", schema: listSalesOrdersQuerySchema },
  { url: "/sales-orders?kind=quote", schema: listSalesOrdersQuerySchema },
  { url: "/customers", schema: listCustomersQuerySchema },
  { url: "/invoices", schema: listInvoicesQuerySchema },
  { url: "/open-invoices", schema: listOpenInvoicesQuerySchema },
  { url: "/payments", schema: listPaymentsQuerySchema },
  { url: "/price-lists", schema: listPriceListsQuerySchema },
  { url: "/shipments", schema: listShipmentsQuerySchema },
  { url: "/stock-counts", schema: listStockCountsQuerySchema },
  { url: "/stock/balances", schema: listStockBalancesQuerySchema },
  { url: "/stock/batches", schema: listStockBatchesQuerySchema },
  { url: "/planning/abc", schema: listAbcQuerySchema },
  { url: "/stock/locations/register", schema: listStockLocationRegisterQuerySchema },
  { url: "/stock/transactions", schema: listStockTransactionsQuerySchema },
  { url: "/articles?withAbc=true", schema: listArticlesQuerySchema },
  { url: "/fixed-assets", schema: listFixedAssetsQuerySchema },
  { url: "/accounts", schema: listAccountsQuerySchema },
  { url: "/exchange-rates/list", schema: listExchangeRatesQuerySchema },
  { url: "/verifications", schema: listVerificationsQuerySchema },
  { url: "/audit-log", schema: listAuditLogQuerySchema },
  { url: "/email-log", schema: listEmailLogQuerySchema },
  { url: "/manufacturing-orders", schema: listManufacturingOrdersQuerySchema },
  { url: "/time-reports", schema: listTimeReportsQuerySchema },
  { url: "/deviations", schema: listDeviationsQuerySchema },
];

function sortKeys(schema: ZodTypeAny): string[] {
  // A schema with a refine is wrapped (ZodEffects): its object is inside.
  const inner = (schema as unknown as { _def: { schema?: ZodTypeAny } })._def.schema ?? schema;
  const shape = (inner as unknown as { shape: Record<string, ZodTypeAny> }).shape;
  const sort = shape.sort as unknown as { unwrap: () => { options: string[] } };
  return sort.unwrap().options.filter((v) => !v.startsWith("-"));
}

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  await db.execute(sql`TRUNCATE user_settings, users, audit_log CASCADE`);
  app = buildApp();
  await app.ready();
  const email = `sortkeys-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: "correcthorsebattery", name: "Admin", role: "admin" });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: "correcthorsebattery" } });
  cookie = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
});
afterAll(async () => {
  await app.close();
  await db.execute(sql`TRUNCATE user_settings, users, audit_log CASCADE`);
});

describe("every sortable list runs every key both ways", () => {
  for (const { url, schema } of LISTS) {
    it(url, async () => {
      const keys = sortKeys(schema);
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        for (const value of [key, `-${key}`]) {
          const sep = url.includes("?") ? "&" : "?";
          const res = await app.inject({ url: `/api/v1${url}${sep}sort=${encodeURIComponent(value)}`, headers: { cookie } });
          expect([value, res.statusCode, res.statusCode === 200 ? "" : res.body.slice(0, 300)]).toEqual([value, 200, ""]);
        }
      }
    });
  }
});
