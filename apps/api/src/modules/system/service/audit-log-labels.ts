// Swedish labels for the audit trail's entityType/action vocabulary (see
// CLAUDE.md's "Bindande konventioner" for G1). Deliberately NOT the
// authority on what values exist — every writer across the modules logs its
// own entityType/action strings, and this file only has to keep up well
// enough that the CSV export and (mirrored, see apps/web/lib/types.ts) the
// admin page read nicely. An entry missing here just falls back to its raw
// string — never a hard error — because a new writer landing in another
// module/branch must never break the CSV.
export const AUDIT_ENTITY_TYPE_LABELS: Record<string, string> = {
  system: "System",
  api_client: "API-klient",
  // Payroll/timereport/economy (block A/B, the read side's original writers).
  absence: "Frånvaro",
  overtime_disposition: "Övertidsdisposition",
  payroll_period: "Löneperiod",
  payroll_attestation: "Löneattestering",
  attendance_session: "Stämpling",
  stamp_session: "Arbetsstämpling",
  time_report: "Tidrapport",
  accounting_period: "Bokföringsperiod",
  verification: "Verifikat",
  vat_code: "Momskod",
  // Sales/purchase (G1 Agent 1).
  sales_order: "Kundorder",
  sales_order_row: "Kundorderrad",
  invoice: "Faktura",
  delivery: "Följesedel",
  purchase_order: "Inköpsorder",
  purchase_order_row: "Inköpsorderrad",
  inquiry: "Förfrågan",
  supplier_invoice: "Leverantörsfaktura",
  supplier_payment: "Leverantörsbetalning",
  customer_payment: "Kundbetalning",
  price_list: "Prislista",
  customer_price: "Kundpris",
  // Påslag per nivå (#16): the varugrupp's and the customer's price markups.
  customer: "Kund",
  supplier: "Leverantör",
  article_group: "Varugrupp",
  material: "Material",
  // Manufacturing/stock-count/auth/system (G1 Agent 2).
  manufacturing_order: "Tillverkningsorder",
  // Byt resurs i beredningen (Resursens operationer).
  work_center: "Resurs",
  stock_count_session: "Inventering",
  user: "Användare",
  system_settings: "Inställningar",
  company_info: "Företagsinformation",
  number_series: "Nummerserie",
  // Bankfiler (ISO 20022).
  payment_batch: "Betalfil",
  bank_file: "Bankfil",
  bank_statement_entry: "Kontoutdragspost",
  bank_settings: "Bankinställningar",
  einvoice_settings: "E-fakturainställningar",
  // Fakturaskanning.
  invoice_scan: "Fakturainkorg",
  invoice_scan_settings: "Fakturaskanningsinställningar",
  // Ordererkännanden.
  order_confirmation: "Ordererkännande",
  theme: "Tema",
  plugin: "Tillägg",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  demo_data_created: "Exempeldata skapad",
  created: "Skapad",
  updated: "Ändrad",
  corrected: "Rättad",
  markups_changed: "Påslag ändrade",
  // Navs materiallista (0244); the FreeCAD labels name the rows written
  // before it replaced FreeCAD's library.
  library_imported: "Hämtat från Navs materiallista",
  library_reset: "Återställt till Navs materiallista",
  freecad_imported: "Hämtat från FreeCAD",
  supplier_density_set: "Leverantörens handelsdensitet satt",
  supplier_density_removed: "Leverantörens handelsdensitet borttagen",
  invoice_customer_changed: "Fakturakund ändrad",
  // Kopiera till kund / Kopiera till leverantör (2026-11-26).
  copied_from_supplier: "Kopierad från leverantör",
  copied_from_customer: "Kopierad från kund",
  vat_code_changed: "Momskod ändrad",
  onboarding_number_series_reviewed: "Nummerserier granskade",
  deleted: "Borttagen",
  // Fakturaskanning: a file arrived in the inbox / was turned into a
  // supplier invoice / was rejected / restored.
  received: "Mottagen",
  converted: "Leverantörsfaktura skapad",
  rejected: "Avvisad",
  restored: "Återställd",
  set: "Satt",
  cleared: "Rensad",
  attested: "Attesterad",
  unattested: "Attestering borttagen",
  locked: "Låst",
  unlocked: "Upplåst",
  booked: "Bokförd",
  reversal_created: "Omföring skapad",
  paxml_exported: "PAXml-export",
  confirmed: "Bekräftad",
  cancelled: "Avbruten",
  lost: "Förlorad",
  reopened: "Öppnad igen",
  // Skapa kundorder från offert: on the quote and on the new order.
  order_created: "Kundorder skapad",
  production_started: "Tillverkning startad",
  created_from_quote: "Skapad från offert",
  issued: "Utfärdad",
  released: "Frisläppt",
  // Skapa saknade halvfabrikat (pegging #9) on the parent TO.
  component_orders_created: "Halvfabrikat skapade",
  // Skapa det som saknas (KO → TO → inköp, etapp 1) on the kundorder.
  supply_created: "Det som saknas skapat",
  // Kundorderns ändringar följer med (KO → TO → inköp etapp 5) on the TO.
  quantity_reduced: "Antal minskat",
  sales_order_unlinked: "Kopplingen till kundordern borttagen",
  // Produktionsplanering: Flytta, Lås upp and the order within the day (#18).
  operation_moved: "Operation flyttad",
  operation_unlocked: "Operation upplåst",
  order_plan_unlocked: "Planeringen upplåst",
  run_order_changed: "Körordning ändrad",
  co_run: "Operationer samkörda",
  // Planera om strukturen: per TO, and one summary row on the plan.
  structure_replanned: "Strukturen omplanerad",
  started: "Startad",
  closed: "Stängd",
  // Inköpsorder: the last receipt (or a row change) left nothing to receive.
  closed_automatically: "Stängd automatiskt",
  order_confirmation_applied: "Ordererkännande inläst",
  rows_follow_confirmed: "Raderna följer orderns bekräftade datum",
  routing_switched: "Byt resurs i beredningen",
  completed: "Färdigrapporterad",
  posted: "Bokförd",
  delivered: "Levererad",
  row_added: "Rad tillagd",
  row_updated: "Rad ändrad",
  row_deleted: "Rad borttagen",
  file_added: "Underlag uppladdat",
  file_deleted: "Underlag borttaget",
  goods_received: "Gods mottaget",
  credit_created: "Kreditfaktura skapad",
  reminder_sent: "Påminnelse skickad",
  logo_updated: "Logotyp uppdaterad",
  sent: "Skickad",
  answered: "Besvarad",
  payment_reference_changed: "Betalningsreferens ändrad",
  supplier_changed: "Leverantör bytt",
  customer_changed: "Kund bytt",
  exported: "Exporterad",
  items_added: "Poster tillagda",
  item_updated: "Post ändrad",
  item_removed: "Post borttagen",
  item_confirmed: "Post bekräftad",
  item_rejected: "Post avvisad",
  item_returned: "Post returnerad",
  uploaded: "Uppladdad",
  entry_booked: "Post bokförd",
  booking_taken_over: "Bokning övertagen — transporten hör inte till försändelsen",
  booking_unknown: "Bokningen kan ha genomförts hos Sendify — kontrollera där",
  entry_ignored: "Post markerad som hanterad utanför Nav",
  entry_restored: "Post återställd",
  einvoice_sent: "E-faktura skickad",
  einvoice_failed: "E-faktura misslyckad",
  einvoice_not_sent: "E-faktura skickades inte",
  // Bankavstämningen: Ignorera poster / Ångra ignorering.
  ignored: "Ignorerad",
  unignored: "Ignorering ångrad",
  theme_created: "Tema skapat",
  theme_updated: "Tema ändrat",
  theme_deleted: "Tema borttaget",
  plugin_installed: "Tillägg installerat",
  plugin_updated: "Tillägg ändrat",
  plugin_paused: "Tillägg pausat",
  plugin_activated: "Tillägg aktiverat",
  plugin_key_rotated: "Ny API-nyckel",
  plugin_secret_rotated: "Ny webbhookshemlighet",
  plugin_uninstalled: "Tillägg avinstallerat",
  // Prognos (#10): own monthly quantities changed on an article.
  forecast_updated: "Prognos ändrad",
  default_favorites_changed: "Förvalda favoriter ändrade",
};

export function auditEntityTypeLabel(entityType: string): string {
  return AUDIT_ENTITY_TYPE_LABELS[entityType] ?? entityType;
}

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}
