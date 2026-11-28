import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { bankFiles, db, inquiries, paymentBatches, suppliers } from "@navet/db";
import { buildApp } from "../src/app.js";
import { createAuthRepository } from "../src/modules/auth/repository/auth.repository.js";
import { createAuthService } from "../src/modules/auth/service/auth.service.js";
import { createAuditRepository } from "../src/modules/system/repository/audit.repository.js";
import { CAMT054_MESSAGE_TYPE } from "../src/modules/banking/repository/bank-file.repository.js";

// Sortering (Nav som program 2, förslag 4) for the purchase side's lists:
// suppliers, inquiries, Fakturainkorg, open items, Fakturaunderlag, supplier
// invoices, payments, payment batches and bank files. Made-up data, plain
// ASCII names (the test database sorts in the C collation). Lists that are
// heavy to seed get every key both ways on empty data (catches SQL errors)
// plus an order check where the data is cheap.

const authService = createAuthService(createAuthRepository(db), "unused", createAuditRepository(db));
const PASSWORD = "correcthorsebattery";
const TRUNCATE = sql`TRUNCATE bank_files, payment_batches, inquiries, supplier_invoices, supplier_payments, purchase_orders, suppliers, invoice_scans, user_settings, users, audit_log CASCADE`;

let app: ReturnType<typeof buildApp>;
let cookie: string;

beforeAll(async () => {
  app = buildApp();
  await app.ready();
});
beforeEach(async () => {
  await db.execute(TRUNCATE);
  const email = `admin-${crypto.randomUUID()}@example.com`;
  await authService.createUser({ email, password: PASSWORD, name: "Admin", role: "admin" });
  const res = await app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password: PASSWORD } });
  cookie = `session=${res.cookies.find((c) => c.name === "session")!.value}`;
});
afterAll(async () => {
  await app.close();
  await db.execute(TRUNCATE);
});

const get = (url: string) => app.inject({ url: `/api/v1${url}`, headers: { cookie } });

async function column(url: string, field: string) {
  const res = await get(url);
  expect(res.statusCode).toBe(200);
  return (res.json() as { rows: Record<string, unknown>[] }).rows.map((r) => r[field]);
}

// Every key, both ways, answers 200 (a bad ORDER BY would be a 500); an
// unknown key is a 400.
async function expectKeys(path: string, keys: string[]) {
  for (const key of keys) {
    for (const value of [key, `-${key}`]) {
      const res = await get(`${path}${path.includes("?") ? "&" : "?"}sort=${value}`);
      expect([value, res.statusCode]).toEqual([value, 200]);
    }
  }
  for (const bad of ["nope", "-", "--" + keys[0], "supplier name"]) {
    const res = await get(`${path}${path.includes("?") ? "&" : "?"}sort=${encodeURIComponent(bad)}`);
    expect([bad, res.statusCode]).toEqual([bad, 400]);
  }
}

describe("suppliers", () => {
  it("sorts on a column both ways, equal values in the list's own order (name)", async () => {
    await db.insert(suppliers).values([
      { supplierNumber: "L1", name: "Beta Steel AB", city: "Umea", currency: "SEK" },
      { supplierNumber: "L2", name: "Alfa Bolts AB", city: null, currency: "EUR" },
      { supplierNumber: "L3", name: "Gamma Wheels AB", city: "Lulea", currency: "SEK" },
    ]);
    expect(await column("/suppliers", "name")).toEqual(["Alfa Bolts AB", "Beta Steel AB", "Gamma Wheels AB"]);
    expect(await column("/suppliers?sort=-supplierNumber", "supplierNumber")).toEqual(["L3", "L2", "L1"]);
    // Empty city last both ways.
    expect(await column("/suppliers?sort=city", "name")).toEqual(["Gamma Wheels AB", "Beta Steel AB", "Alfa Bolts AB"]);
    expect(await column("/suppliers?sort=-city", "name")).toEqual(["Beta Steel AB", "Gamma Wheels AB", "Alfa Bolts AB"]);
    // Equal currency: then the list's order (name).
    expect(await column("/suppliers?sort=-currency", "name")).toEqual(["Beta Steel AB", "Gamma Wheels AB", "Alfa Bolts AB"]);
    await expectKeys("/suppliers", ["supplierNumber", "name", "city", "currency", "active"]);
  });

  it("the export takes the sort too", async () => {
    await db.insert(suppliers).values([
      { supplierNumber: "L1", name: "Beta Steel AB" },
      { supplierNumber: "L2", name: "Alfa Bolts AB" },
    ]);
    const csv = await get("/suppliers/csv?sort=-supplierNumber");
    expect(csv.statusCode).toBe(200);
    const lines = csv.body.trim().split("\n").slice(1);
    expect(lines.map((l) => l.match(/L\d/)?.[0])).toEqual(["L2", "L1"]);
  });
});

describe("inquiries", () => {
  it("sorts on a column both ways, newest number first without a sort", async () => {
    const [a, b] = await db
      .insert(suppliers)
      .values([
        { supplierNumber: "L1", name: "Beta Steel AB" },
        { supplierNumber: "L2", name: "Alfa Bolts AB" },
      ])
      .returning();
    await db.insert(inquiries).values([
      { inquiryNumber: "FO-1", supplierId: a!.id, status: "sent", expectedDeliveryDate: "2026-12-10" },
      { inquiryNumber: "FO-2", supplierId: b!.id, status: "draft", expectedDeliveryDate: null },
      { inquiryNumber: "FO-3", supplierId: a!.id, status: "draft", expectedDeliveryDate: "2026-12-01" },
    ]);
    expect(await column("/inquiries", "inquiryNumber")).toEqual(["FO-3", "FO-2", "FO-1"]);
    expect(await column("/inquiries?sort=supplierName", "inquiryNumber")).toEqual(["FO-2", "FO-3", "FO-1"]);
    expect(await column("/inquiries?sort=-expectedDeliveryDate", "inquiryNumber")).toEqual(["FO-1", "FO-3", "FO-2"]);
    expect(await column("/inquiries?sort=expectedDeliveryDate", "inquiryNumber")).toEqual(["FO-3", "FO-1", "FO-2"]);
    await expectKeys("/inquiries", ["inquiryNumber", "supplierName", "status", "expectedDeliveryDate"]);
    const csv = await get("/inquiries/csv?sort=-inquiryNumber");
    expect(csv.statusCode).toBe(200);
  });
});

describe("lists seeded only on empty data (every key both ways)", () => {
  it("Fakturainkorg", async () => {
    await expectKeys("/invoice-scans", ["scanNumber", "received", "source", "filename", "supplierName", "invoiceNumber", "grossAmount"]);
  });
  it("Öppna poster", async () => {
    await expectKeys("/open-supplier-invoices", ["registrationNumber", "supplierName", "dueDate", "grossAmount", "openAmount", "openAmountSek", "paymentBatch"]);
    expect((await get("/open-supplier-invoices/csv?sort=-dueDate")).statusCode).toBe(200);
  });
  it("Fakturaunderlag", async () => {
    await expectKeys("/purchase-invoice-basis", ["orderNumber", "supplierName", "receivedAt", "receivedValue", "invoiceRegistrationNumber"]);
    expect((await get("/purchase-invoice-basis/csv?sort=-receivedValue")).statusCode).toBe(200);
  });
  it("Leverantörsfakturor", async () => {
    await expectKeys("/supplier-invoices", ["registrationNumber", "invoiceNumber", "supplierName", "invoiceDate", "status", "grossAmount", "verificationDisplayNumber"]);
    expect((await get("/supplier-invoices/csv?sort=-grossAmount")).statusCode).toBe(200);
  });
  it("Betalningar", async () => {
    await expectKeys("/supplier-payments", ["paymentNumber", "paymentDate", "supplierName", "amount", "amountSek", "bankAccountNumber", "verificationDisplayNumber", "status"]);
    expect((await get("/supplier-payments/csv?sort=-amount")).statusCode).toBe(200);
  });
});

describe("payment batches and bank files", () => {
  it("sorts the batches (a grouped query) and takes every key", async () => {
    await db.insert(paymentBatches).values([
      { batchNumber: "BF-1", status: "draft", bankAccountNumber: "1930" },
      { batchNumber: "BF-2", status: "confirmed", bankAccountNumber: "1930" },
      { batchNumber: "BF-3", status: "draft", bankAccountNumber: "1930" },
    ]);
    expect(await column("/payment-batches?sort=-batchNumber", "batchNumber")).toEqual(["BF-3", "BF-2", "BF-1"]);
    // Status in the flow's order, so the confirmed one comes first reversed.
    expect((await column("/payment-batches?sort=-status", "batchNumber"))[0]).toBe("BF-2");
    await expectKeys("/payment-batches", ["batchNumber", "status", "itemCount", "totalAmount", "earliestExecutionDate", "exportedAt", "confirmedCount"]);
  });

  it("sorts the bank files, both directions of the page", async () => {
    const file = (filename: string, sha: string, bankCreatedAt: Date | null) => ({
      direction: "incoming" as const,
      messageType: CAMT054_MESSAGE_TYPE,
      filename,
      contentType: "text/xml",
      sizeBytes: 1,
      sha256: sha.padEnd(64, "0"),
      data: Buffer.from("x"),
      bankCreatedAt,
    });
    await db.insert(bankFiles).values([
      file("b.xml", "1", new Date("2026-11-02T10:00:00Z")),
      file("a.xml", "2", null),
      file("c.xml", "3", new Date("2026-11-01T10:00:00Z")),
    ]);
    expect(await column("/bank-files?sort=filename", "filename")).toEqual(["a.xml", "b.xml", "c.xml"]);
    expect(await column("/bank-files?sort=-filename&direction=credit", "filename")).toEqual([]);
    // Empty bank time last both ways.
    expect(await column("/bank-files?sort=bankCreatedAt", "filename")).toEqual(["c.xml", "b.xml", "a.xml"]);
    expect(await column("/bank-files?sort=-bankCreatedAt", "filename")).toEqual(["b.xml", "c.xml", "a.xml"]);
    for (const direction of ["credit", "debit"]) {
      await expectKeys(`/bank-files?direction=${direction}`, ["filename", "bankCreatedAt", "createdAt", "entries", "booked", "unhandled"]);
    }
  });
});
