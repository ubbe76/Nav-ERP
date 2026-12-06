---
paths:
  - "apps/web/lib/mobile.ts"
  - "apps/web/app/mobil/**"
  - "apps/web/components/mobile/**"
  - "apps/web/components/PhoneGuard.tsx"
  - "apps/web/proxy.ts"
  - "apps/api/test/web-mobile.test.ts"
  - "apps/api/test/full-nav-on-phone.route.test.ts"
  - "docs/manual/mobilen.md"
  - "apps/web/components/purchase/useGoodsReceipt.ts"
  - "apps/web/components/purchase/usePurchaseRowForm.ts"
  - "apps/web/components/sales/useDeliveryRoutine.ts"
  - "apps/web/lib/stockTransfer.ts"
  - "apps/web/lib/articleStockFigures.ts"
  - "apps/web/lib/mobileDelivery.ts"
  - "apps/web/lib/mobileReceiptList.ts"
  - "apps/web/lib/purchaseRowEdit.ts"
---

# Mobildelen (/mobil)

Användarens idé 2026-12-06: att hålla hela Nav mobilvänligt var begränsande. Svaret blev ingen app i App Store utan en egen telefondel i Nav. Skissen ligger på claude.ai (privat), besluten i minnet `mobildel`. Ingen spec.

## Användarens beslut

1. **Ingen närvarostämpling på telefonen.** Stämpelterminalen öppnas aldrig där, inte heller med Hela Nav.
2. **En telefon öppnar alltid mobildelen.**
3. **Resten av Nav per användare:** kryssrutan **Får öppna hela Nav på telefonen**, kolumnen `users.full_nav_on_phone` (migration 0245, av som förval, alla roller).
4. **Med i första versionen:** utleverans, att skapa och ändra inköpsorder, och Rapportera (tid och antal i efterhand).

## Ramen

- **EN regelfil, rena `lib/mobile.ts`** (`web-mobile.test.ts`):
  - `isPhoneUserAgent`, `isPhoneScreen` (pekskärm med kortsida under 600 CSS-px) och `phoneMayOpen`:
    - Alltid öppna: `/mobil`, inloggningen, `/hjalp`, `/mina-installningar` och `/ingen-behorighet`. Den sista måste vara med, annars snurrar en nekad telefon runt.
    - Aldrig: `/tillverkning/terminal`.
    - Allt annat kräver kontots flagga **och** valet i kakan `nav-hela-nav`.
  - `mobilePathFor` mappar en datoradress (IO, KO, artikel, inleverans, utleverans, flytta, rapportera) till samma sak i mobildelen, annars startskärmen.
  - `mobileScanHref` säger vad en skanning öppnar.
- **Tre ställen frågar samma regler:**
  - `proxy.ts` gör det på user-agent före rendering och faller tillbaka till `/mobil` om `canOpen` nekar målet.
  - `PhoneGuard` i AppShell gör det på skärmen efter laddningen, eftersom Safaris Begär datorwebbplats skickar en datorsträng. Den gör en hel omladdning till mobildelen.
  - `PhoneTerminalBlock` runt stämpelterminalen.
  - Det är bekvämlighet och ram, ingen säkerhetsgräns: API:ts regler är desamma på alla enheter.
- **Kakan:**
  - `/mobil/hela` (Öppna hela Nav) sätter sessionskakan `nav-hela-nav=1`. Den är inte httpOnly, eftersom PhoneGuard läser den.
  - `/mobil/tillbaka` (**Mobilvyn** i UserMenu, bara på en telefonskärm) tar bort den.
  - Kakan ensam öppnar ingenting. Proxyn kräver också `fullNavOnPhone` i `/auth/me`.
- **Sidreglerna** (`pageAccess.ts`):
  - Varje mobilskärm har sin datorrutins regel.
  - `/mobil` (startskärmen) är `any` och nekar aldrig.
  - `module-nav-routes.test.ts` undantar hela `/mobil` (`NOT_IN_NAV_PREFIXES`).
- **`app/mobil/layout.tsx`** har ingen AppShell. Den monterar PermissionsProvider, WarehouseModeProvider, ReadOnlyBanner, `ConfirmDialogHost` (aldrig `window.confirm`) och NoticeHost.
- **Delade komponenter i `components/mobile/`:**
  - `MobileScreen`: sticky huvud med tillbaka, rubrik och en åtgärd, innehållet och en sticky bottenrad.
  - `MobileList`/`MobileRow`, `MobileFact`, `MobileNotice`.
  - `MobileStepper`: − fält + med enhet, `type="number"` med punktdecimal som datorrutinernas `Number(text)`, och "" i stället för 0.
  - `Mobile.module.css` innehåller bara tokens, och fälten har 16 px så att iOS inte zoomar.
- **Regler delas, aldrig kopior.** Mobilskärmarna använder datorrutinernas rena filer och hookar, till exempel `orderScan.ts`, `useOrderScan.ts`, `restSuggestion.ts`, `materialShortage.ts` och `stockLocations.ts`. Det som bara fanns inne i en datorkomponent bröts ut 2026-12-06. Dator och mobil ritar var sin presentation ovanpå samma kod:
  - **Inleverans:** `components/purchase/useGoodsReceipt.ts`. Den tar `openOrder(id)` och `onBooked`. Listans skanning följer med i `?scan=`.
  - **Utleverans:** `components/sales/useDeliveryRoutine.ts`. Den tar `openOrder(id)` och `onDelivered`.
  - **Inköpsorder:** `useNewPurchaseOrder` (i `NewPurchaseOrderForm.tsx`), `useAddPurchaseRow`/`usePurchaseRowEdit` (`usePurchaseRowForm.ts`) och den rena `lib/purchaseRowEdit.ts`.
  - **Flytta:** rena `lib/stockTransfer.ts`.
  - **Rapportera:** `lib/operationReport.ts` och `lib/useReportTimeSuggestion.ts`.
  - **Artikelns siffror:** rena `lib/articleStockFigures.ts`, som också artikelregistrets `ArticleSummary` använder.
  - **Listornas I dag, Veckan och Alla:** `lib/mobileDelivery.ts`. Inleveransens lista importerar den, och `lib/mobileReceiptList.ts` har bara det som är unikt för inleveransen.
  - **Testerna:** `web-mobile-*.test.ts`, `web-stock-transfer`, `web-article-stock-figures`, `web-purchase-row-edit` och `web-operation-report`.
- **En ändring i en av rutinerna görs i den delade koden**, inte i en av presentationerna, annars glider dator och mobil isär.
- **Medvetet bara på datorn:**
  - frakt (Boka transport), Byt leverantör, Bekräfta rader…, ordererkännanden och Ändra status manuellt
  - villkor, växelkurs, projekt, frakt och leveransadress på inköpsordern
  - enhetsbyte på en IO-rad
- **API-luckor som mobilen går runt:**
  - `GET /stock/locations/:id` saknas, så Lagerplats läser hela listan.
  - `TerminalOperation` har ingen enhet.
  - IO-listan säger inte om nästa leveransdatum är bekräftat. Kortet visar därför "delvis bekräftat" ur leverantörens bekräftelse.
- **Datorsidorna** behöver inte längre fungera i telefonbredd. Det som redan fungerar får ligga kvar.
