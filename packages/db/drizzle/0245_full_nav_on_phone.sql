-- Mobildelen (2026-12-06, the user's choice): a phone always opens Nav's
-- mobile part (/mobil); "Får öppna hela Nav på telefonen" lets the account
-- open the rest of Nav there too. Off for every existing account — an admin
-- ticks it under System → Användare. The web enforces it; the API's rules
-- are the same on every device.
ALTER TABLE "users" ADD COLUMN "full_nav_on_phone" boolean DEFAULT false NOT NULL;
