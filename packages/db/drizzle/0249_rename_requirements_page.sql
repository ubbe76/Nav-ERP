-- Inköpsförslag och Tillverkningsförslag (2026-12-12, the user: "Håll allt
-- lättöverskådligt"): Behovsberäkningen (/tillverkning/behovsberakning) is
-- replaced by two routines. Only Tillverkning could open the old page, so
-- what was saved for it — favorites, open tabs and the list's columns, sort
-- and filter (keyed on the page's path) — follows to Tillverkningsförslag.
-- The old address still redirects there; this keeps the saved names right.
-- user_settings.value is JSON.stringify text (no spaces); the groups'
-- default_favorites is jsonb, whose text form has a space after the colon.
UPDATE "user_settings"
SET "value" = replace(
  replace("value", '"/tillverkning/behovsberakning', '"/tillverkning/tillverkningsforslag'),
  '"title":"Behovsberäkning"',
  '"title":"Tillverkningsförslag"'
)
WHERE "key" IN ('favorites', 'open_tabs', 'list_columns') AND "value" LIKE '%"/tillverkning/behovsberakning%';
--> statement-breakpoint
UPDATE "permission_groups"
SET "default_favorites" = replace(
  replace("default_favorites"::text, '"/tillverkning/behovsberakning', '"/tillverkning/tillverkningsforslag'),
  '"title": "Behovsberäkning"',
  '"title": "Tillverkningsförslag"'
)::jsonb
WHERE "default_favorites"::text LIKE '%"/tillverkning/behovsberakning%';
