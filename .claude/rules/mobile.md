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
  - "apps/web/lib/mobileStamp.ts"
  - "apps/web/lib/terminalPin.ts"
  - "apps/web/lib/stampSessions.ts"
  - "apps/web/lib/terminalOperations.ts"
  - "apps/web/components/ui/DateInput.tsx"
  - "apps/web/components/timereport/StampTerminal.tsx"
  - "apps/api/test/web-mobile-stamp.test.ts"
  - "apps/api/test/stamp-require-attendance.test.ts"
  - "apps/web/app/mobil/*/layout.tsx"
  - "apps/web/components/AppShell.tsx"
  - "apps/web/components/UserMenu.tsx"
  - "apps/web/components/system/UserForm.tsx"
  - "apps/web/lib/pageAccess.ts"
  - "apps/api/test/full-nav-on-phone.route.test.ts"
  - "packages/db/drizzle/0246_full_nav_on_tablet.sql"
---

# Mobildelen (/mobil)

Användarens idé 2026-12-06: att hålla hela Nav mobilvänligt var begränsande. Svaret blev ingen app i App Store utan en egen telefondel i Nav. Skissen ligger på claude.ai (privat), besluten i minnet `mobildel`. Ingen spec.

## Användarens beslut

1. **Ingen närvarostämpling på telefonen.** Stämpelterminalen öppnas aldrig där, inte heller med Hela Nav. **Arbeten stämplas däremot på telefonen** (användaren samma dag: "Jag vill ha stämpelterminal även på mobil. Är man inte instämplad som närvarande får man en varning som säger det i stället, och man får inte stämpla arbeten."), i mobildelens egen **Stämpla** — se nedan.
2. **En telefon öppnar alltid mobildelen.**
3. **Resten av Nav per användare:** kryssrutan **Får öppna hela Nav på telefonen**, kolumnen `users.full_nav_on_phone` (migration 0245, av som förval, alla roller).
4. **Med i första versionen:** utleverans, att skapa och ändra inköpsorder, och Rapportera (tid och antal i efterhand).
5. **Surfplattan** (samma dag, "Gör liknande upplägg även för surfplattor", tre svar):
   - Den öppnar också mobildelen, i **större format**: rutinerna i fler kolumner och listan bredvid ordern (`MobileSplit`).
   - Egen kryssruta **Får öppna hela Nav på surfplattan**, `users.full_nav_on_tablet` (migration 0246). Kolumnen har false som förval, men migrationen kryssade i den för alla konton som fanns.
   - **Stämpelterminalen öppnas alltid på en surfplatta**, med närvaro. Ett terminalkonto hamnar direkt där.
6. **Tillverkningsorder** (2026-12-09, "Man får ingen bra översikt som det är nu", två svar):
   - **Översikt med Rapportera:** lista och kort, bara läsning och utan priser. Kortet har knapparna Rapportera och Stämpla; status, Förbruka och färdigdatum görs på datorn.
   - **En skannad TO öppnar kortet**, inte längre Rapportera direkt.

## Ramen

- **EN regelfil, rena `lib/mobile.ts`** (`web-mobile.test.ts`):
  - **Enheten** är `phone | tablet | desktop`.
    - `deviceOfUserAgent`: iPhone/Android Mobile, respektive iPad/Android utan Mobile.
    - `deviceOfScreen`: grov pekare som huvudpekare. Kortsida under 600 är telefon, annars surfplatta. Mus eller styrplatta ger dator, även en iPad med styrplatta.
    - **En iPad i Safari begär datorwebbplatsen som förval och säger Mac.** Proxyn ser den alltså som dator, och bara skärmkollen efter laddningen (`DeviceGuard`) fångar den. Det ger ett ögonblick av datorsidan vid inloggningen.
  - `deviceMayOpen(device, path, account)`:
    - Dator: allt.
    - Alltid öppna på telefon och surfplatta: `/mobil`, inloggningen och `/ingen-behorighet`. Den sista måste vara med, annars snurrar en nekad enhet runt.
    - `/hjalp` och `/mina-installningar` är **inte** alltid öppna. De visade hela Navs ram med menyer på telefonen, som om hela Nav var öppet (användaren 2026-12-06). Mobildelen har egna sidor: `/mobil/hjalp` (manualens kapitel, länkarna mellan kapitlen skrivs om av `mobileManualHtml`) och `/mobil/installningar` (Tema och Byt lösenord, samma komponenter som datorsidan). `mobilePathFor` leder dit.
    - `/tillverkning/terminal`: aldrig på telefon, alltid på surfplatta.
    - Allt annat kräver **enhetens** flagga (`fullNavAllowedOn`) **och** valet i kakan `nav-hela-nav`. Kakan är gemensam för enheterna och gäller per webbläsarsession.
  - `deviceLandingFor`: ett terminalkonto (`isTerminalAccount` i `pageAccess.ts`, terminalen och ingen kontorsmeny) på en surfplatta går till terminalen, annars till `mobilePathFor`.
  - `mobilePathFor` mappar en datoradress (IO, KO, artikel, inleverans, utleverans, flytta, rapportera, stämpelterminalen → Stämpla) till samma sak i mobildelen, annars startskärmen.
  - `mobileScanHref` säger vad en skanning öppnar.
- **Tre ställen frågar samma regler:**
  - `proxy.ts` gör det på user-agent före rendering och faller tillbaka till `/mobil` om `canOpen` nekar målet.
  - `DeviceGuard` (`components/PhoneGuard.tsx`) i AppShell gör det på skärmen efter laddningen, eftersom iPadens förval och telefonens Begär datorwebbplats skickar en datorsträng. Den gör en hel omladdning. `useDevice` säger vad skärmen är, för det en skärm visar: startskärmens ruta **Stämpelterminal** i stället för **Stämpla** på en surfplatta, **Öppna hela Nav** efter enhetens flagga och **Mobilvyn** i UserMenu.
  - `PhoneTerminalBlock` runt stämpelterminalen.
  - Det är bekvämlighet och ram, ingen säkerhetsgräns: API:ts regler är desamma på alla enheter. Undantaget är Stämplas `requireAttendance`, som servern prövar.
- **Större format** (`Mobile.module.css`, `@media (min-width: 760px) and (min-height: 560px)`, alltså inte en telefon på tvären):
  - Innehållet är en kolumn på högst 760 px i mitten. Huvudet och bottenraden följer den.
  - Rutorna och faktarutorna använder bredden.
  - Vilken enhet det är spelar ingen roll, bara skärmens storlek (även en dator som öppnar `/mobil`).
- **Listan bredvid ordern** (`MobileSplit`), i Inleverans, Utleverans, Inköpsorder, Kundorder, Tillverkningsorder och Artikel och saldo:
  - Sektionens `layout.tsx` renderar listan **en gång** i vänster ruta. Sektionens `page.tsx` är bara högersidans `MobileSplitEmpty` och får aldrig rendera listan igen (`web-mobile.test.ts`).
  - På en telefon visar CSS listan på sektionens adress och ordern under den (`data-at-root`).
  - Regeln för den breda skärmen måste vara lika specifik som telefonens (`.split[data-at-root] > …`). Förut vann telefonens regel, och listan försvann bredvid ordern.
  - **Listorna läser själva** (`useMobileDeliveryList` för Inleverans och Utleverans, de andra som förut), eftersom en layout inte får sökparametrarna och inte renderas om. Startläget läses ur adressen med `useSearchParams`.
  - Adressen skrivs bara när listan är sidan som visas (`useAtSectionRoot`). Bredvid en öppen order hade den annars stängt ordern.
  - `useOpenId` markerar den öppna ordern (`aria-current`).
  - Efter en ändring läser listan om sig (`useAfterApiWrite`). `apiFetch` skickar `API_WRITE_EVENT` efter varje lyckat anrop som inte är GET, och den extra sidan från **Visa fler** försvinner då.
- **Kakan:**
  - `/mobil/hela` (Öppna hela Nav) sätter sessionskakan `nav-hela-nav=1`. Den är inte httpOnly, eftersom DeviceGuard läser den.
  - **Båda route-handlarna omdirigerar med en relativ `Location`.** Bakom proxyn (Nginx Proxy Manager, Caddy) är requestens egen URL serverns, `localhost:3000`. `NextResponse.redirect(new URL(…, req.url))` skickade därför telefonen till `https://localhost:3000/mobil` (användaren 2026-12-06). `web-mobile.test.ts` vaktar.
  - `/mobil/tillbaka` (**Mobilvyn** i UserMenu, bara på en telefonskärm) tar bort den.
  - Kakan ensam öppnar ingenting. Proxyn kräver också enhetens flagga (`fullNavOnPhone`/`fullNavOnTablet`) i `/auth/me`.
- **Sidreglerna** (`pageAccess.ts`):
  - Varje mobilskärm har sin datorrutins regel.
  - `/mobil` (startskärmen) är `any` och nekar aldrig.
  - `module-nav-routes.test.ts` undantar hela `/mobil` (`NOT_IN_NAV_PREFIXES`).
- **`app/mobil/layout.tsx`** har ingen AppShell. Den monterar PermissionsProvider, WarehouseModeProvider, ReadOnlyBanner, `ConfirmDialogHost` (aldrig `window.confirm`) och NoticeHost.
- **Delade komponenter i `components/mobile/`:**
  - `MobileScreen`: sticky huvud med tillbaka, rubrik och en åtgärd, innehållet och en sticky bottenrad.
  - `MobileList`/`MobileRow`, `MobileFact`, `MobileNotice`.
  - `MobileStepper`: − fält + med enhet, `type="number"` med punktdecimal som datorrutinernas `Number(text)`, och "" i stället för 0.
  - `Mobile.module.css` innehåller bara tokens, och fälten har 16 px så att iOS inte zoomar. `.screen` sätter `--font-size-control: 16px`, så datorns fältkomponenter (Input, DateInput, DurationInput, väljarna) får det också.
  - **DateInput på pekskärm** är telefonens eget datumfält (`type="date"`). Safari på iPhone ger det en egen bredd efter värdet och centrerar texten, så i en smal kolumn gick Datum in över Tid (användarens skärmbild 2026-12-06). Klassen `.native` i `DateInput.module.css` tar bort det inbyggda utseendet (`appearance: none`, `min-width: 0`, vänsterställt värde).
- **Regler delas, aldrig kopior.** Mobilskärmarna använder datorrutinernas rena filer och hookar, till exempel `orderScan.ts`, `useOrderScan.ts`, `restSuggestion.ts`, `materialShortage.ts` och `stockLocations.ts`. Det som bara fanns inne i en datorkomponent bröts ut 2026-12-06. Dator och mobil ritar var sin presentation ovanpå samma kod:
  - **Inleverans:** `components/purchase/useGoodsReceipt.ts`. Den tar `openOrder(id)` och `onBooked`. Listans skanning följer med i `?scan=`.
  - **Utleverans:** `components/sales/useDeliveryRoutine.ts`. Den tar `openOrder(id)` och `onDelivered`.
  - **Inköpsorder:** `useNewPurchaseOrder` (i `NewPurchaseOrderForm.tsx`), `useAddPurchaseRow`/`usePurchaseRowEdit` (`usePurchaseRowForm.ts`) och den rena `lib/purchaseRowEdit.ts`.
  - **Flytta:** rena `lib/stockTransfer.ts`.
  - **Rapportera:** `lib/operationReport.ts` och `lib/useReportTimeSuggestion.ts`.
  - **Artikelns siffror:** rena `lib/articleStockFigures.ts`, som också artikelregistrets `ArticleSummary` använder.
  - **Listornas I dag, Veckan och Alla:** `lib/mobileDelivery.ts`. Inleveransens lista importerar den, och `lib/mobileReceiptList.ts` har bara det som är unikt för inleveransen.
  - **Testerna:** `web-mobile-*.test.ts`, `web-stock-transfer`, `web-article-stock-figures`, `web-purchase-row-edit` och `web-operation-report`.
- **Stämpla** (`/mobil/stampla`, sidregeln `terminal` som terminalen; rena `lib/mobileStamp.ts`, `web-mobile-stamp.test.ts`):
  - **Bara arbete:** ingen Kom, Gå hem, ATF, inga meddelanden och ingen utskrift vid instämpling. `web-mobile.test.ts` underkänner en närvaro- eller ATF-rutt i `MobileStamp.tsx`.
  - **Servern avgör närvaron:** varje instämpling skickar `requireAttendance: true` (`stampInSchema`). Utan öppen närvaro svarar `stampIn` 409 `not-present` i stället för att stämpla in närvaron (regel 5), och prövar igen under närvarons lås (`timereport.md`). Webbens varning (`presenceOf`: närvarande i dag, glömd sedan en tidigare dag, inte närvarande) är bara presentationen; en glömd närvaro rättas på terminalen. Stämpla ut kräver ingen flagga — utan närvaro visas inga arbeten att stämpla ut.
  - **Identifieringen är terminalens:** anställningsnummer (telefonen minns det i `localStorage`, aldrig koden) och terminalkoden med samma steg och bevistoken (`X-Terminal-Pin-Token`). Ett 403 `terminal-pin-required` (token ute efter 15 min, nollställd kod, inställningen påslagen sedan sidan laddades) visar kodsteget igen.
  - **Delat med terminalen** (ingen kopia): `findEmployeeByNumber`, `openedOnEarlierDay`, `splitSelection` och sorteringen i `lib/terminalOperations.ts`, `stampOutRequest` (Stämpla uts kontroll och kropp) i `lib/stampSessions.ts`, kodens texter och konstanter i `lib/terminalPin.ts`, restförslaget i `lib/restSuggestion.ts`. Materialbristens fråga är appens dialog (`runWithShortageConfirm`) — telefonen är personlig, terminalens skäl att fråga i steget gäller inte. Pallkortet blir en länk i beskedet (en telefons popup-spärr stoppar ett öppnat fönster).
- **Tillverkningsorder** (`/mobil/tillverkningsorder`, sidregeln `tillverkningsorder_las` som TO-listan; rena `lib/mobileManufacturingOrder.ts`, `web-mobile-manufacturing-order.test.ts`):
  - **Listan:** **Öppna** = planned/released/in_progress (Visa avslutade-regeln) sorterad på `dueDate`, **Alla** = API:ts egen ordning. Markeringarna Sen, Halvfabrikat sent, Material saknas/sent kommer med listraden.
  - **Kortet bara läser, det skriver aldrig** (testet underkänner `apiFetch` i kortet). Det gör datorkortets läsningar utan priser: ordern, operationerna och materialet. Täckningen (`/coverage`), ritningarna (`/revisions`) och legoinköpen läses med `.catch`, så ett fel lämnar bara den delen. Täcks av följer skrivbordets `CoveredByCell` (`materialCoverageLines`), i radens enhet.
  - **Rapportera och Stämpla** bara när `hasWorkableOperation`: frisläppt/pågår och en väntande operation som inte är lego (terminalens lista). Rapportera = `?to=` (en operation öppnas direkt), en operationsrad = `?to=&op=`. Stämpla = `/mobil/stampla?starta=1&to=`, som visar bara orderns operationer på alla resurser tills **Visa alla** (`StartScreen`s `orderId`). Ingen Stämpla på en surfplatta — där stämplar man på terminalen.
  - **Länkar dit:** `mobilePathFor` (`/tillverkning/ordrar[/:id]`), `mobileScanHref`, kundorderns avsnitt **Tillverkningsordrar** och artikelns På väg in och ut. En kundorderrad är redan en länk till artikeln, så TO:erna får en egen lista: en länk i en länk går inte.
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
