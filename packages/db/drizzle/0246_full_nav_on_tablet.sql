-- Surfplattan (2026-12-06, the user's choice): a tablet opens Nav's mobile
-- part (/mobil) in a larger format; "Får öppna hela Nav på surfplattan" lets
-- the account open the rest of Nav there too. Ticked for every account that
-- exists now — tablets showed all of Nav until today, so nothing changes for
-- them — and off for accounts created from now on (the column's default).
-- The stamp terminal opens on a tablet whatever the setting says. The web
-- enforces it; the API's rules are the same on every device.
ALTER TABLE "users" ADD COLUMN "full_nav_on_tablet" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "users" SET "full_nav_on_tablet" = true;
