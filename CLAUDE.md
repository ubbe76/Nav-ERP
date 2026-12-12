# CLAUDE.md

Detta är kontextfilen för Claude Code i det här projektet. Läs `docs/architecture.md` för fullständig kravspec innan du börjar implementera större features. Här står bara det som gäller hela kodbasen; reglerna för varje modul och funktion ligger i `.claude/rules/` och läses in automatiskt när du arbetar i filerna de gäller (listan sist).

## Projektöversikt

Ett öppet källkod-ERP för mindre/medelstora svenska tillverkande företag. Byggs av en person med daglig praktisk erfarenhet av affärssystem i tillverkande industri (inköp, tillverkning, lager, kalkyl).

**Mål:** Ett självhostat, Docker-baserat system som täcker kärnflödet artikel → lager → inköp/försäljning → tillverkningsorder → tidrapportering → kalkyl, utan onödig komplexitet kring t.ex. fleranvändarrättigheter, EDI och avancerad kapacitetsplanering.

## Teknikstack

- **Runtime:** Node.js (LTS) + TypeScript, strikt läge (`strict: true`)
- **Databas:** PostgreSQL 16
- **ORM:** Drizzle ORM (föredras över Prisma för direkt SQL-kontroll och enkla migrationer)
- **API:** REST via Fastify (enkelt, snabbt, bra TypeScript-stöd)
- **Frontend:** Next.js (App Router)
- **Auth:** Lucia eller enkel egen JWT-lösning — ingen överdriven rättighetsmodell i v1
- **Containerisering:** Docker + Docker Compose (tjänster: `postgres`, `api`, `web`, ev. `redis` senare)
- **Monorepo-struktur:** `apps/api`, `apps/web`, `packages/db` (delat Drizzle-schema + klient), `packages/shared` (delade typer/zod-scheman)

## Arkitekturprinciper

1. **Append-only händelseloggar för lager.** Aldrig UPDATE direkt på saldon — alla lagerförändringar går via `stock_transactions`, aktuellt saldo är en vy/aggregering; databasen vägrar UPDATE/DELETE på loggen (0208, NV001 — tester backdaterar via `editStockLog`). Varje skrivare löser platsen med `resolveStockLocation`, varje lagerminskning anropar `deactivateEmptyLocation`, `unit_cost` stämplas bara på inflöden, och läsare som menar användbart saldo (utan spärrade lagerplatser) går via `onHandByArticle` (`stock.md`).
2. **Explicita statusflöden.** Varje order/tillverkningsorder har en status-enum och tillståndsövergångar valideras i domänlagret, inte bara i UI. Statusmängder är vitlistor.
3. **Materialuttag kan styras av rutten.** En BOM-rad kan peka på en av artikelns egna operationer; vid frisläpp snapshotas kopplingen till TO:n. En ny TO frisläpps i sin egen create-transaktion, antal rapporteras inkrementellt och materialet dras enligt top-up-regeln (`manufacturing.md`).
4. **BOM är self-referencing.** En artikel kan vara både komponent och slutprodukt (viktigt för diskbänkskonfiguratorn — moduler/underrede).
5. **API:et ska vara integrationsvänligt** eftersom en extern produktkonfigurator (separat projekt) ska kunna skapa offert/order programmatiskt via REST-API:t med OAuth 2.0 (client credentials).
6. **Skippa medvetet i v1:** EDI, komplexa multivaluta-flöden, granulär fältnivårättighetsstyrning, inbyggd rapportgenerator. **Planeringen** är ett av huvudområdena (användaren 2026-11-26: "Det är där jag vill lägga stor del av kraften i Nav|ERP"), men den är per dag — ingen timplanering med klockslag och ingen automatisk optimering. Vyer och åtgärder byggs ovanpå de befintliga planeringsreglerna, aldrig som en andra schemaläggare (`production-planning.md`).
7. **Artikelmodulen följer etablerade svenska ERP-konventioner i uppbyggnad och arbetsflöde** — flikar på artikelkortet, vedertagna svenska begrepp (`article.md`).
8. **Webben ska klara framtida färgteman.** Varje färg är en temaberoende token i `apps/web/styles/tokens.css`; komponenter använder bara semantiska tokens — inga hex/rgb/hsl, inga `--neutral-*`, inga `var(--x, fallback)`. `theme-tokens.test.ts` vaktar, även WCAG AA och 3:1 för fältens kanter och modulfärgerna (`web-theme.md`).

## Kodkonventioner

- All kod och kommentarer på engelska, domänbegrepp får gärna ha svenska motsvarigheter i kommentarer där den svenska branschtermen är relevant (t.ex. `// MO = Manufacturing Order / tillverkningsorder`)
- Zod för all input-validering i API-lagret. Ett `z.coerce.number()` i ett body-schema slås in i `blankSafe(...)` (`""`/`null` blir 400, aldrig 0; `.nullable()`/`.optional()`/`.default()` utanför) och får `.max(numericMax(p, s))` efter kolumnen (ett positivt tal `.min(numericStep(s))`, inte `.positive()`) — `number-field-bounds.test.ts` kräver en övre gräns på varje tal i shared-schemana; Postgres 22003 är bara nätet, 400 `number-out-of-range` i den globala felhanteraren (`system.md`). **Zod 4** (sedan 2026-12-04): `.optional()`/`.nullable()` står efter en `.transform()`, inte före — annars blir nyckeln obligatorisk i den tolkade typen; `z.string().uuid()` kräver versions- och variantsiffran, så testernas påhittade id:n ska vara v4-formade (`11111111-1111-4111-8111-111111111111`); valideringsfelens `issues` har `origin` där zod 3 hade `type`.
- Varje modul (`apps/api/src/modules/<modul>`) har egen mapp med `routes/`, `service/`, `repository/`. Domänlogik (statusövergångar, lagertransaktioner, avrundning) i servicelagret, aldrig i route-handlers.
- **`Db | Tx`-mönstret:** hjälpare som ska kunna köras inne i en annan rutins transaktion tar `Db | Tx` och bor gärna i en lövfil (`resolveStockLocation`, `allocateVerificationNumber`, `VerificationPoster`, `replacePriceBreaks` …). Tvärmodulsläsning går via injicerade läsargränssnitt (`RegisterReferenceReader`, `StockBalanceReader`, `ArticleFileReader` …); där modulerna annars skulle bli cykliska binds läsaren sent i `app.ts` (`variantPriceRef`, `planReaderRef` …).
- **Rena beräkningsfiler:** regler som flera läsare delar bor i en ren fil utan DB-importer, med EN implementation som alla anropar (t.ex. `roundUpToMultiple`, `currency.ts`, `delivery-days.ts`, `article-overview.ts`). **Avrundning** till öre/decimaler är `round2`/`round4`/`roundToDecimals` i shared `money.ts` (halvt bort från noll som Postgres `round`, skuret till 15 signifikanta siffror) — aldrig en egen `Math.round(x * 100) / 100` eller `+ Number.EPSILON` (bröt över ~2 kr); webbens kopia i `lib/format.ts`, `delatgranskning.test.ts` vaktar. Webbspeglar av shared-filer kopieras byte för byte och vaktas av test — webben kan inte importera `@navet/shared`.
- **Härlett före lagrat:** öppna poster, aviseringar, ångrad följesedel, utgången offert, avvikelseminuter m.m. räknas fram ur raderna vid läsning i stället för att lagras som en status som kan glida isär.
- **Hemligheter krypteras i databasen** (0.8.33): API-nycklar och lösenord i `system_settings` och `plugins.webhook_secret` lagras med AES-256-GCM under `SECRETS_KEY` ur `.env`. Modulernas inställningsrepon skriver med `upsertSetting` och läser med `openSetting`/`openSettingRows` (`system/repository/secret-settings.ts`) — en hemlighet aldrig med en egen `insert(systemSettings)`; en ny hemlighet är en rad i `SECRET_SETTING_KEYS` — `secret-settings.test.ts` underkänner en hemlighetsliknande nyckel som saknas där (`system.md`).
- **Inga DB-transaktioner över HTTP.** Externa anrop (Sendify, B2Brouter, Riksbanken via `getRate`, SMTP) görs före eller efter transaktionen; reservera med en atomisk, ägarkontrollerad UPDATE och skriv resultatet efteråt.
- **Bakgrundsjobb** startas bara från `server.ts` (jobblistan, `scheduler.ts`), aldrig från `buildApp` — testerna får inga bakgrundsjobb. En körning åt gången via lease i `system_settings`.
- **Datum är Stockholmsdagar** (`stockholmToday`/`stockholmDateOf`/`stockholmInstant` i `system/service/delivery-days.ts`, `localDateOf`, `Intl.DateTimeFormat` med `Europe/Stockholm`), även om containern skulle köra UTC — aldrig processens zon (`toLocaleDateString` utan `timeZone`, lokala `getFullYear`/`getDate` …, `CURRENT_DATE`) och i SQL aldrig `::date` direkt på en `timestamptz` — `(${kolumn} AT TIME ZONE 'Europe/Stockholm')::date` (vakten ser inte kolumnens typ). API-sviten kör i UTC (`test/setup.ts`) och `process-time-zone.test.ts` vaktar `src` (webbens `app`/`components`/`lib` vaktas av `web-process-time-zone.test.ts` med samma skanner i `test/helpers/time-zone-guard.ts` — serverrendering i UTC mot webbläsarens zon ger hydreringsfel; `toDateTimeLocalValue` är medvetet webbläsarlokal); `docker-compose.yml` sätter `TZ: Europe/Stockholm` på `api` och `web` bara som extra säkring.
- **Id-vakten:** `rejectMalformedIds` (`apps/api/src/modules/system/middleware/reject-malformed-ids.ts`) körs efter `enforceAccess` i båda autentiserade scopen och gör en path-parameter som heter `:id`/`:…Id` men inte är ett uuid till 400 `validation-failed` — en ny path-parameter som inte är ett uuid får därför inte heta `id`/`…Id`.
- **Behörigheter:** varje modul registreras med `registerModule(..., { read, write })` i `app.ts`, enskilda rutter åsidosätter med `config: { access }` (namngivna regler i `auth/middleware/access-rules.ts`), och `enforceAccess` nekar en rutt utan regel — `permissions-coverage.test.ts` faller för en rutt utanför `registerModule`. Klientrutter (OAuth) behöver `config.clientScope`. En ny webbsida behöver en post i `apps/web/lib/pageAccess.ts` (`page-access.test.ts`), knappar döljs med `useCan`, länkar till andra moduler går via `GatedLink`. Priser är kontorsdata (`canSeePrices`). Detaljer i `permissions.md`.
- **Endast läsning:** `readOnlyGuard` vägrar allt utom GET/HEAD/OPTIONS för läskonton (403 `read-only-account`); en ny skrivande rutt som bara räknar och svarar får `config: { readOnlySafe: true }` — `read-only-account.test.ts` låser listan.
- **Bokföringsspärren:** bokförda verifikat och deras rader, låsta underlag och arkiverade fakturadokument är spärrade i Postgres (triggers, SQLSTATE `NV001` → 409 `bookkeeping-record-locked`). Ändra aldrig de tabellerna till att tillåta UPDATE/DELETE av låsta rader (`economy.md`).
- **Listmönstret:** alla obegränsade listendpoints tar `search`/filter/`limit`/`offset` (bas-zod i `packages/shared/src/list.ts`, per modul utökad med t.ex. `type`/`status`) och svarar med `{ rows, total }`. Repository:t bygger `where` en gång och kör rader + `count(*)` med samma villkor. Webbsidorna är URL-drivna (`?search=&page=`) via `ListToolbar`/`Pagination` i `apps/web/components/ui/ListControls.tsx`. Artikelval görs med den sökbara `ArticlePicker`-komboboxen (`apps/web/components/ui/ArticlePicker.tsx`, serversidig sökning, `excludeId`, `orderable`/`configurable`); övriga formulär-dropdowns (kunder, leverantörer, TO i terminalen, ordervalen i inleverans-/utleveransrutinerna) hämtar tills vidare `?limit=1000`.
- **Bekräftelser:** webben anropar aldrig `window.confirm` — Safari på iPhone kan sluta visa den och svarar då tyst Avbryt. Använd `confirmDialog(message, { confirmLabel?, danger? })` eller `confirmDelete(message)` ur `apps/web/lib/confirm.ts` (Promise<boolean>, appens dialog `ConfirmDialogHost` i `AppShell`; sidor utan AppShell monterar den själva). Vakten för osparade ändringar (`confirmLeave` i `lib/unsavedGuard.ts`) är därför också asynkron: länkklick stoppas alltid och navigeringen spelas upp igen med `router.push` efter **Lämna sidan**. Flera `useUnsavedGuard` på samma sida samsas (en mängd vakter, en lyssnare); en åtgärd som arbetar på det **sparade** dokumentet (e-postutskicket i `MailSection`) frågar `hasUnsavedDrafts()` först. `web-confirm-dialog.test.ts` underkänner varje `confirm(`-anrop utanför `lib/confirm.ts`.
- **Felmeddelanden:** ett fångat API-fel visas med `apiErrorMessage(err, reservtext)` (`apps/web/lib/errorMessages.ts` — felkoden blir svensk text, annars meddelandet), aldrig `err instanceof Error ? err.message : …` eller `setX(err.message)`, som visade API:ts engelska text. En rå `fetch` (multipart-uppladdning) som misslyckas kastar `apiErrorFromBody(res.status, body, reservtext)` (`lib/api.ts`), aldrig ett vanligt `Error` av kroppens text — felkoden försvann. `web-error-messages.test.ts` vaktar alla tre. Varje felklass i API:t (`class …Error`, med `this.name` som vinner) har en post i ordlistan `MESSAGES` — `serverMessage("…")` när servern redan skriver svensk text — och varje nyckel där måste vara en härledd kod eller en `code: "…"`-literal i API:t; `error-dictionary.test.ts` vaktar båda riktningarna.
- **Numeriska formulärfält:** `min` är webbläsarens *utgångspunkt för stegningen* (step base), och Firefox respekterar den även när `step="any"` — ett fält med `min="0.0001"` stegar därför 1 → 1.0001 → 2.0001. Därför: **antal `min="0" step="any"`**, **pris — à-pris och alla priser med fyra decimaler (numeric(14,4)), även standardkostnad — `step="any"`** och visning med `formatUnitPrice` (`lib/format.ts`, 2–4 decimaler; användarens val 2026-11-11 — med `step="0.01"` vägrade webbläsaren skicka ett förifyllt Kalkylpris som 245,8333), **belopp i öre (numeric(…,2)) och procent `step="0.01"`**, sex-decimalersfält som växelkurs `min="0" step="any"`. Aldrig ett brutet tal som `min` och aldrig `step` under 0.01. Nollor stoppas av servern (`z.coerce.number().positive()`), inte av `min`.
- **Tidsfält är tt:mm** (användarens val 2026-11-22): där en tid rapporteras eller anges (tidrapport, frånvaro, paus, ATF, TO-kortets Tid/Faktisk tid, resursens kapacitet per dag, Personal & löns inställningar) används `DurationInput` (`components/ui/DurationInput.tsx`) med **(tt:mm)** i etiketten. Reglerna bor i `lib/duration.ts`: siffror utan skiljetecken läses med de två sista som minuter och får kolonet medan man skriver (`withAutoColon`, användarens önskan 2026-11-25 — `130` visas 1:30; telefonens sifferknappsats har inget kolon; gäller alla fält med timmar och minuter i samma fält: även terminalens ATF-fält och klockslagen i `ClockInput`, där en eller två siffror är hela timmar), **en eller två siffror är minuter**, `:`/`.`/`,` skiljer och minuterna har alltid två siffror (`4,5` vägras), fältet skrivs om till t:mm när det lämnas. API:t behåller sina enheter — minuter, eller timmar med två decimaler via `hoursFromDuration(text, sparat)`, som skickar det sparade värdet när fältet visar det oförändrat. Ställtid/stycktid/cykeltid behåller min/sek/st/h med enheten i etiketten; listor och summor visar decimaltimmar. `web-duration.test.ts` vaktar (även att `pattern` och tolkningen är samma).
- **Datumfält är `DateInput`** (`components/ui/DateInput.tsx`, användarens val 2026-11-28): veckonummer, måndag först, helgdagarna markerade, och man kan skriva `v52` eller `+5`. Värdet är som förut `""` eller `YYYY-MM-DD` via `onValueChange`; `live={false}` på fält som navigerar vid varje ändring. Aldrig `type="date"` (`web-date-input.test.ts`). Detaljer i `system.md` (Datumväljaren).
- **Förifyllda fält:** när servern föreslår ett värde (à-pris, kurs, leverans-/färdigdatum, moms) gäller "manuellt vinner" — en touched-flagga och en request-sekvens så ett sent svar aldrig skriver över det användaren skrivit. Flaggan läses när svaret **landar** (en ref som speglar den, t.ex. `priceTouchedNow`), inte ur effektens closure: effekten avbryter före sekvensräknaren när flaggan slår om, så ett anrop som redan är på väg har kvar sin giltiga sekvens.
- **Publikt och privat:** repot är publikt. Det privata materialet ligger i det separata privata repot `private/` i arbetskopian (ignorerat av `.gitignore`): planer/specar (`docs/superpowers` är en symlänk dit), TODO-arkivet och e2e-testerna mot de riktiga exportfilerna från det tidigare affärssystemet (`private/api-tests/*.real-files.test.ts`, som `apps/api/vitest.config.ts` tar med när katalogen finns). Inga riktiga företags-, kund- eller leverantörsuppgifter, artikelnummer eller filsökvägar ur exporterna får hamna i det publika repot — testdata är påhittad.
- Migrationer: Drizzle Kit, aldrig manuell schemaändring i produktion.

## Tester

- Vitest för unit/integration. **OBS:** `apps/api`-testerna kör mot en riktig Postgres och **TRUNCATE:ar tabellerna** i databasen som `DATABASE_URL` pekar på. `apps/api/test/setup.ts` avbryter körningen om databasnamnet inte innehåller "test" (och `npm run test` defaultar till `erp_test`), men kringgå aldrig spärren — utan den raderas dev-datan, vilket redan har hänt en gång.
- `npm run test` kör mot den **separata testcontainern** `postgres-test` (port **5433**, `docker compose --profile test up -d postgres-test`): datan ligger i RAM (tmpfs) och `fsync`/`synchronous_commit`/`full_page_writes` är avstängda, så hela sviten tar minuter i stället för timmar. Containern töms vid omstart — global-setup migrerar upp en ny databas — och ska aldrig användas till annat än tester. Startas den inte får testerna ECONNREFUSED.
- **Sviten körs parallellt** (`TEST_WORKERS`, förval kärnor − 1, högst 4; `TEST_WORKERS=1` kör en fil i taget): varje arbetare kör mot en egen kopia `erp_test_w<n>` som global-setup klonar från den migrerade `erp_test` (`test/test-workers.ts`), så migreringarnas seedade rader finns i varje kopia. Testernas `TRUNCATE … CASCADE` genom `db.execute` körs som `DELETE` av samma tabeller utan triggrar (`test/helpers/fast-truncate.ts`, installerad i `setup.ts`; testdatabasernas tabeller har autovacuum avstängt så nya rader läggs sist som efter en TRUNCATE — en fråga vars ordning spelar roll ska ändå ha `ORDER BY`) och bcrypt har 4 rundor under vitest (`auth/service/bcrypt-rounds.ts`) — sviten gick från 40 till omkring 7 minuter. Fortfarande bara **en** vitest-process åt gången: global-setup klonar om arbetarnas databaser.
- **Testerna typkontrolleras:** `npm run typecheck:test` i `apps/api` (`tsconfig.test.json`: `src` + `test`, 4 GB heap — Nodes förvalda 2 GB räcker inte) körs i CI. Ett test som anropar en service direkt skickar indata genom `parsed(schema, …)` (`test/helpers/parsed.ts`, samma standardvärden som rutten ger), och ett obligatoriskt beroende som testet aldrig når är en kastande stubbe ur `test/helpers/unwired.ts` — aldrig en cast eller ett utelämnat argument.
- Tester som registrerar via `buildApp` skickar `app.setup.code.code` (engångskoden för första registreringen); tester som bygger `createAuthService` utan kod slipper kontrollen. Externa tjänster injiceras som fejkar (`test/helpers/fake-freight-provider.ts`, `fake-einvoice-provider.ts`, `MailTransportFactory`), fetch mot riksbank.se blockeras i `test/setup.ts`, och sandlådetesterna körs bara med sin nyckel i miljön.
- Skriv tester för statusflödesövergångar särskilt — de är projektets känsligaste logik.

## Användarmanualen

Användarmanualen ligger i `docs/manual/` (svenska, ett kapitel per fil) och renderas i appen på `/hjalp` (manifest i `apps/web/lib/manual.ts`, rendering med `marked` — rubriker får ankar-id via `slugifyHeading`). **Uppdatera motsvarande kapitel när en rutin eller inställning ändras — manualen committas i samma commit som funktionen.** Citera UI:ts faktiska knapp-/fält-/statusnamn ordagrant. Varje rutinsida har en kontextuell hjälpknapp (`apps/web/components/ui/HelpLink.tsx`, `chapter` + `anchor` = slugifierad rubrik) i topbaren — nya rutinsidor ska få en, och ankarna måste hållas i synk med kapitelrubrikerna (stämpelterminalen är medvetet undantagen).

## Regelfilerna i `.claude/rules/`

Varje fil har `paths:` i sin frontmatter och läses bara in när du läser en fil som matchar. Behöver du en regel utan att ha öppnat en matchande fil — läs filen direkt.

| Fil | Innehåll |
|---|---|
| `article.md` | artikelkortet, typer, nummerserier, kopiera, artikelfiler |
| `material.md` | material och densitet (fysisk/handel, leverantörens), Navs materiallista (ersatte FreeCAD 0244) och Återställ, viktfunktionerna och rörstandardernas hörnradier (EN 10219-2, EN 10210-2, EN 10305-5), Vikt per meter (som teoretisk vikt), material och form på artikeln, plåtdetalj och Läs in DXF, inköpsraden i kg, andra beteckningar (AISI, SS, UNS …) och Navs startlista |
| `stock.md` | lagerplatser, resolvern, flytt, tomma platser, kostnad på lagerraden |
| `purchase.md` | förfrågan, IO, inleverans och ångra, leverantörskatalog, staffel, leverantörsfaktura |
| `invoice-scan.md` | fakturaskanning: Fakturainkorgen, regeltolkning, konvertering till LF-utkast, inlärning, IO-matchning, AI-tolkning, e-postlådan |
| `sales.md` | offert/kundorder, OF-/KO-nummer, Förlorad, kunder och adresser, utleverans och ångra, samlingsfaktura |
| `order-dates.md` | önskat/bekräftat leveransdatum på order och rader, effektiva datum |
| `ledgers.md` | kund- och leverantörsreskontra, betalningar, `paid` som sidoeffekt |
| `manufacturing.md` | frisläpp, rapportering, top-up, delinleverans, ångra, materialbrist, ändra TO, terminalens lista |
| `scan.md` | skanning (EAN, lagerplatsens etikettkod, `GET /scan`), etiketter, skanningsfältet |
| `planning.md` | Inköpsförslag/Tillverkningsförslag (en beräkning, `area`), behovsberäkningen och cachen, Skapa ordrar, avrundning, artikelöversikt, färdigdatumsförslag |
| `costing.md` | kalkylens materialkällor (förkalkyl/efterkalkyl), efterkalkylen prissatt vid uttaget, pris vid tidpunkt, produkter i arbete per datum |
| `production-planning.md` | planerade veckor, kapacitet, Leveranstidskontroll och reservationen |
| `delivery-days.md` | fasta leveransdagar, transport- och arbetsdagar, datumintervallet |
| `configurator.md` | varianter, beställningsvara, konfigurerad TO, externt API |
| `timereport.md` | närvaro, stämpling, automatisk utstämpling, avvikelser och övertidsval, terminalkoden |
| `economy.md` | automatkontering, manuell bokföring, återkommande verifikat, rapporter, SIE, räkenskapsinformation |
| `vat.md` | momskoder, momsrapport och omföring, periodisk sammanställning, importmoms |
| `currency.md` | valuta på dokument och betalningar, kurser, priskedjan |
| `year-end.md` | anläggningsregister, avskrivningar, årsbokslut, produkter i arbete, valutaomvärdering |
| `banking.md` | betalfiler (pain.001), camt.054, utlandsbetalningar, bankavstämning |
| `shipping.md` | frakt via Sendify, bokning/avbokning, spårning, frakt på offert och faktura |
| `einvoice.md` | e-faktura via Peppol (UBL, B2Brouter, sändningsloggen) |
| `import.md` | importmallar, flerfilsimport, artikel-/pris-/enhets-/operations-/resursimport |
| `permissions.md` | behörighetsgrupper, Personal & lön, Endast läsning, inloggningsvakterna, API-klienter |
| `alerts.md` | aviseringarna och den dagliga sammanställningen |
| `mail.md` | e-post, e-postloggen, dokumentutskick, PDF-fällor |
| `messages.md` | meddelanden mellan användare, oläst härlett, terminalens anslagstavla, meddelanden till anställda |
| `register.md` | grunddata-registren, villkor på dokumenten, radering med kopplingsflytt |
| `reports.md` | orderförteckning, offertuppföljning, leveransprecision per motpart |
| `quality.md` | reklamationer och avvikelser, Avvikelseorsaker, genvägarnas `deviationId`, reklamationsrapporten |
| `system.md` | exempeldata, Kom igång, favoriter, installationsskripten för Linux, Mac, Proxmox VE och Synology och färdigbyggda images (`nav`, Macens bash 3.2), extern backup, talfältens gränser och `blankSafe` |
| `web-theme.md` | färgteman och tokens |
| `mobile.md` | mobildelen `/mobil` för telefon och surfplatta: enheten (proxy, DeviceGuard), Hela Nav per användare och enhet, ingen närvaro på telefon men Stämpla för arbeten (`requireAttendance`), terminalen på surfplattan, större format och listan bredvid ordern (`MobileSplit`), delade mobilkomponenter |

**En ny funktion** skriver sina fällor och invarianter i modulens regelfil (eller en ny fil med `paths:` och en rad i tabellen) — kort: det som inte syns i koden, varför det är byggt så, låsordningar och vilka test som vaktar. Designen och detaljerna hör hemma i specen. Rot-CLAUDE.md växer bara med det som gäller hela kodbasen.

## Vad Claude Code bör göra proaktivt

- Föreslå Drizzle-schema-ändringar som separata migrationer, aldrig skriva om hela schemat i onödan
- Fråga innan destruktiva databasoperationer
- Hålla domänlogik (statusövergångar, lagertransaktioner) i service-lagret, inte i route-handlers
- Skriva tester för statusflödesövergångar särskilt (dessa är projektets känsligaste logik)
