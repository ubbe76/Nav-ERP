import PDFDocument from "pdfkit";
import { FAKE_BUYER, FAKE_SUPPLIER } from "./invoice-pdf.js";

// Ordererkännanden test documents — generated with pdfkit so the text layer
// is real (what pdfjs reads in production). ALL DATA IS MADE UP: the
// supplier and buyer are invoice-pdf.ts's invented companies.

export interface OrderConfirmationPdfOptions {
  title?: string;
  seller?: { name: string; orgNumber?: string; address?: string; postalCode?: string; city?: string };
  // [label, value] rows printed label beside value; null leaves a row out.
  ourOrder?: string | null;
  supplierOrder?: string | null;
  date?: string | null;
  delivery?: string | null;
  labels?: Partial<Record<"ourOrder" | "supplierOrder" | "date" | "delivery", string>>;
  extraLines?: string[];
}

export function orderConfirmationPdf(opts: OrderConfirmationPdfOptions = {}): Promise<Buffer> {
  const seller = opts.seller ?? FAKE_SUPPLIER;
  const label = (key: keyof NonNullable<OrderConfirmationPdfOptions["labels"]>, fallback: string) => opts.labels?.[key] ?? fallback;
  const doc = new PDFDocument({ size: "A4", margin: 40, info: { Title: "Testordererkännande", Producer: "test", Creator: "test" } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));

  doc.font("Helvetica-Bold").fontSize(14).text(seller.name, 40, 40);
  doc.font("Helvetica").fontSize(10);
  if (seller.address) doc.text(seller.address, 40, 60);
  if (seller.postalCode && seller.city) doc.text(`${seller.postalCode} ${seller.city}`, 40, 74);
  if (seller.orgNumber) doc.text(`Org.nr ${seller.orgNumber}`, 40, 88);

  doc.font("Helvetica-Bold").fontSize(18).text(opts.title ?? "Ordererkännande", 340, 40);
  doc.font("Helvetica").fontSize(10);
  doc.text(FAKE_BUYER.name, 340, 80);
  doc.text(FAKE_BUYER.address, 340, 94);
  doc.text(`${FAKE_BUYER.postalCode} ${FAKE_BUYER.city}`, 340, 108);

  const fields: [string, string | null | undefined][] = [
    [label("supplierOrder", "Ordernummer:"), opts.supplierOrder === undefined ? "SO-77812" : opts.supplierOrder],
    [label("ourOrder", "Er order:"), opts.ourOrder ?? null],
    [label("date", "Datum:"), opts.date ?? null],
    [label("delivery", "Leveransdatum:"), opts.delivery ?? null],
  ];
  let y = 160;
  for (const [name, value] of fields) {
    if (value === null || value === undefined) continue;
    doc.text(name, 40, y);
    doc.text(value, 180, y);
    y += 16;
  }
  y += 20;
  doc.text("Artikel", 40, y);
  doc.text("Benämning", 120, y);
  doc.text("Antal", 360, y);
  doc.text("À-pris", 460, y);
  y += 16;
  doc.text("PL-200", 40, y);
  doc.text("Plåt 2 mm rostfri", 120, y);
  doc.text("10", 360, y);
  doc.text("250,00", 460, y);
  y += 30;
  for (const line of opts.extraLines ?? []) {
    doc.text(line, 40, y);
    y += 16;
  }
  doc.end();
  return done;
}
