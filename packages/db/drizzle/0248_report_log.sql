-- Rapporteringslogg (2026-12-09, the user: "en egen rutin för att visa det
-- samlat … filtrera på datum etc."): every order's reports newest first and
-- by date. mo_reports had only (order, created_at) and (operation).
CREATE INDEX "mo_reports_by_created_at" ON "mo_reports" USING btree ("created_at");
