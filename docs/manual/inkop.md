# Inköp

Inköpsmodulen i Nav|ERP omfattar leverantörsregistret, inköpsförslag, förfrågningar (prisförfrågningar), inköpsorder med mottagning, fakturaunderlag, fakturainkorg och leverantörsfakturor.

## Översikt

Menyvalet **Inköp** öppnar modulens sida, där alla inköpsfunktioner ligger grupperade i ett rutnät:

- **Inköp** — **Inköpsförslag**, **Inköpsorder**, **Förfrågningar**, **Ordererkännanden** och **Inleverans**.
- **Leverantörsfakturor** — **Leverantörsfakturor**, **Fakturainkorg** och **Fakturaunderlag**.
- **Reskontra** — **Öppna poster** och **Betalningar**.
- **Register** — **Leverantörer** och **Grunddata**.

Knappen **+ Ny inköpsorder** leder till orderlistan där ordern registreras. Nyckeltal och bevakningslistor för hela verksamheten finns på **Översikt**, startsidan.

Inköpsorderlistan och orderkorten ligger under **Inköp → Inköpsorder** (`/inkop/ordrar`). Gamla länkar och bokmärken till ett orderkort på den tidigare adressen skickas vidare automatiskt.

## Leverantörer

**Inköp → Leverantörer** listar alla leverantörer med kolumnen **Lev.nr** först; sökrutan matchar leverantörsnummer, namn, kontaktperson och organisationsnummer. **+ Ny leverantör** registrerar **Leverantörsnummer** (valfritt — lämnas fältet tomt tilldelas nästa nummer automatiskt ur nummerserien, se [Nummerserier](/hjalp/system#nummerserier)), namn, vårt kundnummer, valuta (3 bokstäver, t.ex. SEK/EUR) och adress med postnummer/postort/**Land** — kontaktpersoner läggs upp på leverantörskortets flik **Kontakter**. Knappen **Importera** läser in leverantörer, kontakter och leveransadresser från exportfiler (se [Importera leverantörer](#importera-leverantorer)).

Klicka på leverantörens namn för att öppna **leverantörskortet** med fyra flikar:

- **Allmänt** — **Leverantörsnummer** (unikt internt nummer; kan skrivas över i efterhand, upptagna nummer avvisas — skrivs inte ut på några dokument), **Vårt kundnummer** (vårt kundnummer i leverantörens system — skrivs ut som "Vårt kundnummer hos er" på förfrågan och inköpsorder när det är ifyllt), namn, aktiv, adress, postnummer, postort, **Land** (ISO-2-kod, t.ex. "SE", "DE" eller "CN"; standardvärde "SE") och valuta. Landet avgör leverantörens förvalda momskod, se [Land och momskod](#land-och-momskod).
- **Adresser** — en lista med valbara **Leveransadresser** (**+ Ny leveransadress**), var och en med **Benämning** (t.ex. "Huvudlager"), adress, postnummer och postort. Knappen **Kopiera från adressen** i dialogen fyller i adressfälten från Allmänt-flikens adress (visas bara när en adress finns). En adress kan markeras som **Förvald**; max en adress åt gången är förvald, markeras en ny flyttas markeringen automatiskt. Till skillnad från kundkortets adressflik finns ingen fakturaadress här — leverantörens adress på Allmänt-fliken används som den.
- **Villkor & frakt** — organisationsnummer, VAT-nummer, **Momskod (förval)**, **Kostnadsställe (förval)** (när det finns kostnadsställen), leveransvillkor, betalningsvillkor, speditör och kundnummer hos speditör, samt förvalen **Frakt på vårt konto** och **E-post för inköpsorder** (se [Leverantörens förval på nya dokument](#leverantorens-forval-pa-nya-dokument)). Villkor och speditörer väljs ur registren under [Grunddata](/hjalp/grunddata) och visas med sitt namn, t.ex. "30 dagar netto". Här anges också leverantörens **Leveransdagar**, **Dagarna avser** och **Transportdagar**, se [Leveransdagar](#leveransdagar).
- **Kontakter** — flera kontakter per leverantör med namn, telefon, mobil, e-post och kommentar. En kontakt kan markeras som **Huvudkontakt** och visas då överst.

Uppe till höger på kortet finns **+ Ny förfrågan** och **+ Ny inköpsorder** — båda skapas med leverantören förvald.

### Kopiera till kund

När ni också säljer till en leverantör behöver den läggas upp som kund. **Kopiera till kund** uppe till höger på leverantörskortet skapar en ny kund med leverantörens uppgifter, så att du slipper skriva in dem igen. Knappen visas för den som får lägga upp kunder (behörigheten Försäljning).

- Kunden får leverantörens namn, adress (som besöksadress) med postnummer, postort och **Land**, organisationsnummer, VAT-nummer, kontaktperson, e-post, telefon, **Valuta** och **Språk**, alla kontakter (med huvudkontakten) och leveransadresserna. Leveransadresserna får leverantörens land.
- Det som bara gäller affärerna åt ena hållet följer inte med: villkoren (leverans- och betalningsvillkor, speditör och kundnummer hos speditör), leveransdagarna, **Vårt kundnummer**, **E-post för inköpsorder**, **Frakt på vårt konto**, momskod, kostnadsställe och betalningsuppgifterna. Fyll i det som behövs på det nya kundkortet, till exempel fakturaadressen och betalningsvillkoret.
- **Kundnummer** i dialogen är valfritt. Lämnas fältet tomt får kunden nästa nummer i nummerserien.
- Finns redan en kund med samma organisationsnummer eller samma namn nämner dialogen den, med en länk. Du kan ändå skapa en ny.

**Skapa kund** öppnar det nya kundkortet. Kopian är en engångskopia: ändringar på leverantören efteråt förs inte över till kunden, eller tvärtom. I [händelseloggen](/hjalp/system#handelselogg) står *Kopierad från leverantör* med leverantörens nummer och namn. Vägen åt andra hållet är **Kopiera till leverantör** på kundkortet, se [Kopiera till leverantör](/hjalp/forsaljning#kopiera-till-leverantor).

### Betalning

Fliken **Villkor & frakt** har sektionen **Betalning**. Där väljer du **Betalningssätt** — **Bankgiro**, **Plusgiro**, **Bankkonto**, **IBAN** eller **Utländskt kontonummer** — och fyller i uppgifterna för det valda sättet. Nav kontrollerar siffrorna (kontrollsiffran på bankgiro och plusgiro, IBAN-kontrollen) och sparar dem utan mellanslag och bindestreck. En leverantör utan betalningssätt kan inte betalas via betalfil. Fel visas under respektive fält när du klickar **Spara betalningsuppgifter**.

- **Bankkonto** (svenskt konto) tar **Clearingnummer** och **Kontonummer**. Clearingnummer i 8-serien (Swedbank) ska vara 5 siffror, t.ex. 8327-9; övriga banker har 4 siffror (*Clearingnumret ska vara 4 siffror (bara 8-serien, Swedbank, har 5)*). Ett konto i 8-serien skickas alltid som 15 siffror, så clearingnummer och kontonummer får tillsammans vara högst 15 siffror — annars stoppas det redan här i stället för vid exporten.
- **IBAN** gäller IBAN från alla länder, inte bara svenska. **BIC** är frivillig inom SEPA-området och krävs för IBAN i övriga länder (*BIC krävs för IBAN utanför SEPA-området*).
- **Utländskt kontonummer** är för konton i länder utan IBAN, t.ex. USA, Kanada och Australien. Fyll i **Kontonummer** (bokstäver och siffror, högst 34 tecken) och identifiera mottagarbanken med **BIC** och/eller ett nationellt bank-id: välj typen i **Bank-id (typ)** — *USA – ABA routing number*, *Kanada – CPA routing number*, *Australien – BSB*, *Storbritannien – sort code*, *Hongkong – bank code*, *Indien – IFSC*, *Nya Zeeland – bank/branch*, *Sydafrika – branch code* eller *Kina – CNAPS* — och skriv numret i **Bank-id**; hjälptexten under fälten säger hur många siffror just den typen har. Antingen BIC eller bank-id måste anges (*Ange BIC eller bank-id (t.ex. ABA routing number)*). **Bankens namn** behövs hos vissa banker (Nordea) när mottagarbanken bara anges med bank-id. Mottagare i SEPA-området betalas med IBAN (*Mottagare i SEPA-området betalas med IBAN*), och leverantörens **Land** får inte vara **SE** (*Ett utländskt kontonummer kräver att leverantörens land inte är Sverige*).

För en mottagare utomlands — ett IBAN som inte börjar med SE eller ett utländskt kontonummer — visas också två fält:

- **Avgiftsfördelning** — **Delade avgifter (SHA)** (förval; vi betalar vår banks avgifter och mottagaren sin) eller **Vi betalar alla avgifter (OUR)**. Valet gäller internationella betalningar. En betalning i EUR inom SEPA-området skickas alltid med SEPA-avgifter, oavsett valet, och Nordea tar bara delade avgifter till en bank inom EU/EES.
- **Betalningskod (Skatteverket)** — tre siffror, förval **101** (varuexport/varuimport). Koden skrivs i betalfilen för betalningar över 150 000 kr, som banken rapporterar till Skatteverket (KU81) — se [Utlandsbetalningar](#utlandsbetalningar).

En utländsk mottagare kräver dessutom **gatuadress** och **ort**, som fylls i på fliken **Allmänt** (fälten **Adress** och **Postort**; **Land** sätts där också). Saknas de visar sektionen *En utländsk mottagare kräver gatuadress och ort* och betalfilen kan inte exporteras. Sparar du betalningsuppgifter som bryter mot reglerna, eller ändrar adress eller land så att de gör det, avvisas ändringen med felet vid fältet — på fliken **Allmänt** visas samma text överst.

### Leverantörens förval på nya dokument

Tre uppgifter på leverantörskortet fylls i automatiskt på nya dokument till leverantören. De gäller alla sätt att skapa dokumentet — **+ Ny inköpsorder**, **Skapa ordrar** i Inköpsförslag, **Behöver beställas**, **Skapa inköpsorder** på tillverkningsorderns legooperation och **Skapa inköpsorder** från en förfrågan — och kan alltid ändras på dokumentet efteråt. En senare ändring på leverantörskortet rör inte dokument som redan finns.

- **Frakt på vårt konto** (fliken **Villkor & frakt**) — är förvalet påslaget får nya förfrågningar och inköpsordrar kryssrutan **Frakt på vårt konto** ifylld (se [Önskat leveransdatum](#onskat-leveransdatum) för vad den skriver ut). En inköpsorder som skapas från en förfrågan tar förfrågans val, inte leverantörskortets.
- **E-post för inköpsorder** (fliken **Villkor & frakt**) — adressen som inköpsordrar skickas till, till exempel leverantörens orderlåda. Är fältet tomt går ordern till huvudkontaktens e-post som förut, och saknas den till leverantörens **E-post**. Fältet gäller bara inköpsordrar; förfrågningar går till huvudkontakten.
- **Er referens** — en ny inköpsorder får namnet på leverantörens **Huvudkontakt** (fliken **Kontakter**) som **Er referens** när du inte anger något annat.

### Språk på leverantörens dokument

Fältet **Språk** på leverantörskortets flik **Allmänt** (och i dialogen **+ Ny leverantör**) är **Svenska** eller **Engelska** och styr språket på **förfrågan** och **inköpsorder** till leverantören. Förvalt är **Svenska**, och svenska dokument ser ut som förut. Vid **Engelska** skrivs etiketter, rubriker, villkor och enheter på engelska, artiklarna med sin **Benämning (engelska)** och **Extra benämning (engelska)** när de är ifyllda (annars den svenska texten), och tal med engelsk talskrivning (1,234.50); datum skrivs som förut. Språket gäller varje utskrift direkt — ett utskickat leverantörsdokument arkiveras inte. Ämne och meddelande i dialogen **Skicka via e-post** förifylls ur din e-postmall på leverantörens språk (se [E-postmallar](/hjalp/komma-igang#e-postmallar)), och förfrågans och inköpsordens kort visar texten **Dokument på engelska** vid knapparna när dokumentet skrivs på engelska. Leverantörsfakturor och interna dokument påverkas inte.

### Land och momskod

Leverantörens **Land** (fliken **Allmänt**) och **Momskod (förval)** (fliken **Villkor & frakt**) styr hur en ny leverantörsfaktura från leverantören beskattas — se [Momskod och omvänd moms](#momskod-och-omvand-moms). **Momskod (förval)** är en lista över aktiva momskoder för inköp. Lämnar du den på **Härleds ur landet** väljer Nav koden efter landet, och hjälptexten under fältet säger vilken: **Sverige** ger **Moms 25 %**, ett **annat EU-land** **Inköp varor från EU 25 %** (omvänd moms på EU-varor) och **övriga länder** **Inköp varor utanför EU (importmoms separat)**. Köper du tjänster från leverantören, eller varor med en annan momssats, väljer du en annan kod som förval här eller på fakturan. Ändrar du **Land** på en leverantör som bara fått ett automatiskt förval följer koden med; ett eget val ligger kvar. Står valutan på något annat än SEK men **Land** på **SE** varnar leverantörskortet — *Leverantören har annan valuta än SEK men land Sverige — kontrollera landet. Landet avgör momskoden på leverantörsfakturan (Sverige ger svensk moms, inte omvänd moms).* — eftersom det nästan alltid är en utländsk leverantör som fått förvalet. Leverantörer som lades upp innan landet fanns fick landet utläst ur sitt VAT-nummer och annars ur sitt IBAN (annars **SE**); kontrollera **Land** på dina utländska leverantörer.

### Leveransdagar

Vissa leverantörer levererar bara vissa veckodagar, eller skickar varor bara vissa dagar. Det anger du på leverantörskortets flik **Villkor & frakt**, och Nav använder det för att föreslå datum och varna när ett datum inte passar. Förslagen och varningarna är bara stöd — de spärrar aldrig något, och du kan alltid skriva ett eget datum.

Fälten på fliken **Villkor & frakt**:

- **Leveransdagar** — kryssrutorna **Mån**, **Tis**, **Ons**, **Tor**, **Fre**, **Lör** och **Sön**. Hjälptexten säger "Lämna tomt om alla dagar fungerar." Ingen dag vald betyder att leverantören saknar fasta dagar — alla arbetsdagar fungerar, och inga förslag eller varningar görs.
- **Dagarna avser** — väljer vad veckodagarna betyder: **Systemets förval (…)** (förvalets namn står inom parentes) eller ett av lägena **Ankomst till oss** respektive **Avsändning från leverantören**.
- **Transportdagar** — hur många arbetsdagar transporten tar. Tomt betyder systemets förval; platshållaren visar förvalet, t.ex. *Förval: 0*.

Spara med **Spara**. Förvalet för läge och transportdagar sätts för alla leverantörer under [System → Inställningar → Leveransdagar](/hjalp/system#leveransdagar); en leverantör kan avvika. Veckodagarna har inget förval.

**Så räknas datumen:**

- **Ledtid och transportdagar räknas i arbetsdagar** — måndag–fredag utom helgdagar i [helgdagsregistret](/hjalp/personal-tid#helgdagar). En helgdag med eget dagschema (en kortdag) räknas som arbetsdag. Ett förslag räknas aldrig från en lördag eller söndag: en beräkning "från i dag" startar på nästa arbetsdag.
- Läget **Ankomst till oss**: veckodagarna är de dagar varorna kan komma fram till oss. Förslaget är den första sådan dag som ligger efter leverantörens ledtid och transportdagar.
- Läget **Avsändning från leverantören**: veckodagarna är de dagar leverantören skickar. Ankomsten är avsändningsdagen plus transportdagarna.
- **Ledtiden** är leverantörskatalogens **Ledtid (dagar)** på artikelkortets Inköp-flik (se [Artiklar](/hjalp/artiklar#inkop)) — arbetsdagar tills leverantören kan skicka. Ledtid och transportdagar adderas.

**Var du ser det:**

- **Ny inköpsorder:** väljer du en leverantör med leveransdagar fylls **Önskat leveransdatum (valfritt)** i med den tidigast möjliga ankomstdagen från i dag. Ändrar du datumet själv rör förslaget det inte mer. Under fältet står leverantörens dagar, t.ex. "Levereras till oss mån, tor" eller "Leverantören skickar mån, tor · 2 transportdagar".
- **Inköpsorderkortet:** samma sammanfattning visas under huvudets datum. I **Lägg till rad** och på raden **+ Ny rad** föreslås tidigaste ankomst när artikeln väljs, med artikelns ledtid i leverantörskatalogen (plus leverantörens dagar och transportdagar). Förslaget fylls i radens **Önskat leveransdatum** bara om det är senare än orderns datum eller ordern saknar datum — annars följer raden ordern.
- **Varningar** visas under datumfälten på ny inköpsorder och på inköpsorderkortets huvud och rader, bara när leverantören har leveransdagar. I ankomstläget: "Leverantören levererar inte till oss på onsdagar." (på en helgdag: "Leverantören levererar inte till oss på helgdagar."). I avsändningsläget: "Datumet passar inte leverantörens avsändningsdagar (mån, tor + 2 transportdagar)."
- **Skapa ordrar** i [Inköpsförslag](#inkopsforslag) sätter inköpsordrarnas datum efter leverantörens dagar, se [Önskat leveransdatum](#onskat-leveransdatum).

En **förfrågan** får varken förslag eller varning. Leverantörsimporten läser inte fälten — de sätts på kortet.

## Importera alla leverantörsfiler

Fliken **Alla filer** på **Inköp → Leverantörer → Importera** (den första fliken) tar emot **alla leverantörsexporter på en gång** i stället för en fil per flik. Guiden har fyra steg: **Filer**, **Kolumner**, **Förhandsgranska** och **Resultat**. Mallar och kolumnförklaringar finns under [Importera leverantörer](#importera-leverantorer).

1. **Filer** — välj alla filer i filväljaren (flera kan markeras samtidigt). Varje fil läses in direkt och känns igen på sina kolumnrubriker: Villkor, Övrigt och Postadress (eller en äldre exports Lista-fil) som **Leverantörer**, Referenser som **Kontakter** och Leveransadress som **Leveransadresser**. En mall eller egen fil med bara leverantörsnumret och adresskolumner med rubrikerna **Adressrad 1** eller **Stad** räknas också som **Leveransadresser**, även när **Adressnamn** är borttagen. Leverantörsmallens egna rubriker är **Adress** och **Postort**. Besöksadress känns inte igen — Nav har ingen besöksadress — och visas som **Okänd fil – hoppas över**, liksom en prislista, en legoresursfil eller annan fil som inte hör till leverantörssidan. Listan visar radantal och igenkänd typ per fil; **Ta bort** plockar bort en fil.
2. **Kolumner** — ett kort per fil, sorterat i importordning: leverantörerna först (Villkor och Övrigt före Postadress, så att det juridiska namnet står kvar), sedan kontakter och sist leveransadresser. Typen kan ändras i fältet på kortet (välj **Hoppa över filen** för att lämna en fil utanför), kolumnmappningen ligger hopfälld under **Kolumner (…)** och filtypens egna val — t.ex. **Hoppa över rader som redan finns** — finns under den. **Förhandsgranska alla** granskar alla filer i ett svep.
3. **Förhandsgranska** — ett kort per fil med sammanfattningen (nya, uppdateras, hoppas över, fel, varningar). Varje fil visas som den kommer att se ut när de tidigare filerna har importerats: kontakter och leveransadresser till leverantörer som Villkor-filen skapar visas alltså som **Ny**, inte som fel. Inget sparas förrän du klickar **Importera alla**. En fil med fel stoppar förhandsgranskningen av filerna efter den — de visar "Förhandsgranskas när felen i filen ovan är rättade." tills felet är rättat. **Importera alla** är låst tills ingen fil har fel — rätta filen, ta bort den eller sätt den till Hoppa över filen.
4. **Resultat** — filerna importeras i ovanstående ordning, varje fil som en egen import (allt eller inget per fil). Misslyckas en fil stoppas körningen där: de redan importerade filerna står kvar, den misslyckade visar raderna som stoppade den, och de efterföljande visas som **ej importerad – stoppad av felet ovan**. Rätta felet och kör de återstående filerna igen — det som redan kommit in hoppas över eller uppdateras enligt filtypens regler. Guiderna varnar om du försöker lämna sidan eller byta flik medan en inläst fil väntar på import. Överhoppade rader visas per fil med **Spara som fil** och **Skriv ut**.

## Importera leverantörer

**Inköp → Leverantörer → Importera** öppnar en guide med fyra flikar. **Alla filer** tar emot alla leverantörsfiler på en gång (se [Importera alla leverantörsfiler](#importera-alla-leverantorsfiler)); **Leverantörer**, **Kontakter** och **Leveransadresser** tar en fil i taget och tar tillsammans in en fullständig leverantörsexport. Endast administratörer har åtkomst. Filer läses som CSV (semikolon, komma och tabb känns alla igen — även teckenkodningen identifieras automatiskt) eller Excel (.xlsx, bara det första bladet läses). Varje flik kör sin egen guide i fyra steg: **Fil**, **Kolumner**, **Förhandsgranska** och **Resultat**.

Mallen laddas ned med **Ladda ned mall** i fliken; kolumnerna förklaras i [Importmallar](/hjalp/importmallar#leverantorer) (kontakter: [Leverantörskontakter](/hjalp/importmallar#leverantorskontakter), leveransadresser: [Leverantörernas leveransadresser](/hjalp/importmallar#leverantorernas-leveransadresser)). **Exportera** bredvid ger det som redan finns i registret i samma kolumner, se [Exportera registren som importfiler](/hjalp/importmallar#exportera-registren-som-importfiler).

Leverantörsexporten består av flera separata filer. **Fliken Leverantörer** körs en gång per fil, alltid i den här ordningen:

Fliken **Alla filer** gör hela den här körningen av sig själv — se [Importera alla leverantörsfiler](#importera-alla-leverantorsfiler).

1. **Villkor** — skapar leverantörerna (matchning på leverantörsnummer; finns leverantören redan uppdateras den i stället) med kortnamn, betalningsvillkor, leveransvillkor och leveranssätt.
2. **Övrigt** — organisationsnummer, VAT-nummer och vårt kundnummer hos leverantören. Liksom Villkor mappar filen det korta "Namn" och måste därför köras före Postadress.
3. **Postadress** — ersätter kortnamnet med det juridiska namnet ("Postadress – Namn") och fyller i adress och land.

En äldre export har en enda **Lista**-fil i stället för Villkor och Övrigt — den körs först på samma sätt. Kör filerna efter varandra genom samma flik, utan att kryssa i **Hoppa över rader som redan finns** mellan körningarna — annars skrivs Övrigt- och Postadress-filernas fält aldrig in. Körs Villkor, Övrigt eller Lista i stället *efter* Postadress skriver kortnamnet över det juridiska namnet — sätt då kolumnen "Namn" till **Importera inte** i steget **Kolumner**. Kontakter och leveransadresser importeras efteråt, var för sig, på sina egna flikar (kräver att leverantörerna redan finns). Exportens Besöksadress-fil har ingen motsvarighet i Nav och hoppas över; någon fakturaadress finns inte på leverantörer.

1. **Fil** — välj filen med filväljaren, så läses den in direkt. Första raden ska innehålla kolumnrubriker. Max 10 000 rader per fil.
2. **Kolumner** — varje kolumn i filen mappas mot ett fält; kända rubriker föreslås automatiskt (se listorna nedan) och kolumner satta till **Importera inte** hoppas över. Kryssrutan **Hoppa över rader som redan finns** lämnar poster som redan finns helt orörda i stället för att uppdatera/skapa dem — se [Hoppa över befintliga rader](/hjalp/artiklar#hoppa-over-befintliga-rader). Klicka **Förhandsgranska** för att gå vidare.
3. **Förhandsgranska** — varje rad visas som **Ny**, **Uppdateras** eller **Hoppas över** tillsammans med eventuella fel och varningar. En ruta ovanför tabellen listar de register som kommer att skapas automatiskt (se nedan). Knappen **Importera** är låst tills alla fel är åtgärdade — rätta filen och börja om från steget **Fil**.
4. **Resultat** — visar hur många rader som skapades, uppdaterades och hoppades över, plus vilka register som skapades. De överhoppade listas i tabellen **Överhoppade rader**, som kan sparas som fil eller skrivas ut. **Klar** går tillbaka till leverantörsregistret.

### Fliken Leverantörer

Kolumner som känns igen automatiskt (exportfilens egna rubriker inom citattecken) och fältet de mappas mot:

- **Villkor-filen**: "Leverantör" → Leverantörsnummer, "Namn" → Namn (kortnamnet — ersätts av det juridiska namnet från Postadress), "Betalningsvillkor", "Leveransvillkor", "Leveranssätt" → Leveranssätt/speditör. Svarstid, Emballagevillkor, Betalningsplan och Rabatt saknar motsvarighet och lämnas omappade.
- **Övrigt-filen** (och en äldre exports **Lista**-fil): "Leverantör" → Leverantörsnummer, "Namn" → Namn (kortnamnet), "Organisationsnummer", "Momsreg.nr" → VAT-nummer, "Vårt kundnr" → Vårt kundnummer. Övriga kolumner (Leverantörsroll, Prioritet, Leverantörsgrupp, Webbsida, XML-valen m.fl.) saknar motsvarighet och lämnas omappade.
- **Postadress-filen**: "Leverantör" → Leverantörsnummer, "Postadress – Namn" → Namn, "Postadress – Adressrad 1/2/3" → Adress/Adressrad 2/Adressrad 3 (slås ihop till en adress med radbrytning; Adressrad 4 saknar motsvarighet), "Postadress – Postnummer" → Postnummer, "Postadress – Stad" → Postort. "Postadress – Land" och "Land" → Land (landskod med två bokstäver; tom cell ger **SE** på en ny leverantör). Den kortare kolumnen "Namn" mappas automatiskt bara i Villkor-, Övrigt- och Lista-filerna — i Postadress- och övriga filer lämnas den omappad så att det juridiska namnet aldrig skrivs över av misstag.

Övriga mappningsbara fält: Kontaktperson, E-post, E-post för inköpsorder, Telefon, Land, Valuta, Frakt på vårt konto (Ja/Nej), Betalningsvillkor, Leveransvillkor, Leveranssätt/speditör och Kundnummer hos speditör — de fyra sista fylls i på leverantörskortets flik **Villkor & frakt** och känns igen från rubriker som "Betalningsvillkor", "Leveransvillkor", "Leveranssätt"/"Speditör" och "Kundnummer hos speditör" (Villkor-filen eller en egen CSV). **Leverantörsnummer** är obligatoriskt (märkt *). Namn behövs bara för nya leverantörer — kolumnen kan lämnas omappad och cellen får vara tom vid uppdatering.

Regler att känna till:

- **Allt eller inget.** Innehåller filen ett enda radfel importeras ingenting — det som förhandsgranskningen visar som fel måste rättas i filen först. Varningar stoppar däremot aldrig importen.
- **Tomma celler skriver aldrig över.** Vid uppdatering lämnas fält med tom cell orörda; vid ny leverantör lämnas de tomma.
- **Valuta** versaliseras automatiskt ("eur" blir "EUR") och måste vara en kod på tre bokstäver — annars stoppas raden med felet "Ogiltig valutakod '…' — ange 3 bokstäver, t.ex. SEK". Tom valutakolumn ger **SEK** för nya leverantörer och rör inte befintliga.
- **Ogiltig e-postadress stoppar inte raden.** Adressen hoppas över med varningen "Ogiltig e-postadress '…' — fältet lämnades tomt", och fältet behåller sitt tidigare värde vid uppdatering.
- **Vårt kundnummer** fyller i vårt kundnummer hos leverantören på leverantörskortets flik **Allmänt** — det skrivs ut som "Vårt kundnummer hos er" på förfrågan och inköpsorder.
- Samma leverantörsnummer två gånger i filen ger fel på den andra raden.
- Numeriska leverantörsnummer räknar upp leverantörernas nummerserie, så nästa **+ Ny leverantör** får ett nummer ovanför det högsta importerade. Serien sänks aldrig, och leverantörsnummer med bokstäver importeras som de är utan att röra serien (se [Nummerserier](/hjalp/system#nummerserier)). Nollutfyllda nummer ("0001") behålls som de är.
- **Betalningsvillkor, Leveransvillkor och Leveranssätt skapas automatiskt** i respektive register om värdet i filen inte redan finns där (namn- eller kodmatchning, skiftlägesokänsligt) — förhandsgranskningen visar vilka som kommer att skapas. Ett betalningsvillkor av typen "30 dagar netto" får koden **30**, vilket styr förfallodatumberäkningen (se [Leverantörsreskontra](#leverantorsreskontra)); övriga skapade poster får koden av namnet versaliserat.

### Fliken Kontakter

Läser exportens **Referenser**-fil. Mappningsbara fält (filens rubrik inom citattecken där den skiljer sig från fältnamnet): Leverantörsnummer ("Leverantör"), Namn ("Referens – Namn"), Förvald, Telefon, Mobiltelefon, E-post, Anmärkning, Faxnummer (läggs till i Anmärkning som "Fax …", eftersom kontakter saknar ett eget faxfält). Leverantörsnummer och Namn är obligatoriska.

- Leverantören måste redan finnas i registret (importera fliken **Leverantörer** först) — annars blir raden ett radfel.
- En kontakt som redan finns hos leverantören (samma namn, skiftlägesokänsligt) hoppas över — kontakter uppdateras aldrig via import, bara skapas.
- Förekommer samma namn två gånger på samma leverantör i filen hoppas den senare raden över ("Kontakten förekommer flera gånger i filen") — den första raden vinner, även om raderna skiljer sig i telefon, e-post eller anmärkning.
- Bara en kontakt per leverantör kan vara **Förvald**. Har leverantören redan en huvudkontakt (eller har en tidigare rad i filen redan satt en) blir raden en varning i stället, och kontakten skapas som vanlig kontakt.

### Fliken Leveransadresser

Läser exportens **Leveransadress**-fil. Mappningsbara fält (filens rubriker "Leveransadress – …" känns igen automatiskt): Leverantörsnummer ("Leverantör"), Namn ("Leveransadress – Namn" — etiketten på adressen; saknas den blir den "Leveransadress"), Adressrad 1–3 (slås ihop som på leverantörsfliken), Postnummer, Stad. Leverantörsexporten saknar egna kolumner för postnummer och stad — de ligger i regel på Adressrad 3 och följer med i den sammanslagna adressen. "Leveransadress – Land" mappas inte.

- Leverantören måste redan finnas i registret.
- En rad utan adress (exporten skriver en rad per leverantör även när ingen leveransadress är registrerad) hoppas över, liksom en adress som är identisk med leverantörens egen adress. Saknar raden postnummer och stad jämförs bara adressraderna — så en rad som bara upprepar leverantörens postadress skapar ingen extra leveransadress.
- En adress som redan finns registrerad på leverantören hoppas också över.
- Kryssrutan **Sätt som förvald leveransadress** gör att en leverantör som ännu saknar en förvald adress får sin första importerade adress som förvald — aldrig en till om leverantören redan har en förvald sedan tidigare.

## Importera inköpspriser

Fliken **Inköpspriser** på **Artiklar → Importera** läser in artiklarnas leverantörskatalog (fliken **Inköp** på artikelkortet, se [Artiklar](/hjalp/artiklar#inkop)) från exporten **Prislista Inköp**. Mallen laddas ned med **Ladda ned mall** i fliken; kolumnerna förklaras i [Importmallar](/hjalp/importmallar#inkopspriser). **Exportera** bredvid ger det som redan finns i registret i samma kolumner, se [Exportera registren som importfiler](/hjalp/importmallar#exportera-registren-som-importfiler).

Två exportfiler läses med samma flik:

- **Prislista-Inköp (Lista)** — en rad per artikel och leverantör med rubrikerna **Förvald**, **Leverantör** (leverantörsnumret), **Lev. art.nr**, **Pris** och **Rabatt**, som alla känns igen automatiskt. **Förvald** = Ja gör leverantören till artikelns **huvudleverantör**.
- **Prislista-Inköp (stafflat)** — samma rader men en rad per **staffelsteg**: kolumnen **Gränsvärde antal** och en andra **Pris**-kolumn (guiden visar den som **Pris (2)** och mappar den till **Staffel: pris**). Grundpriset upprepas på varje rad. Filen saknar Förvald, så huvudleverantören lämnas orörd när den läses in.

Kolumner: **Artikelnummer** och **Leverantörsnummer** är obligatoriska; **Leverantörens artikelnummer**, **Pris**, **Rabatt (%)**, **Huvudleverantör (Förvald)**, **Ledtid (dagar)**, **Staffel: från antal (Gränsvärde)** och **Staffel: pris** är valfria. Ledtiden (hela dagar, 0 tömmer) är leverantörens ledtid på katalograden — exporten saknar kolumnen, men mallen och egna filer kan ha den; en köpt artikels ledtid kan också komma från artikelimportens Planering-fil. Namn, Ställpris och Prisdatum importeras inte.

Regler att känna till:

- Artikeln och leverantören måste redan finnas (leverantören matchas på **leverantörsnummer**, se [Importera leverantörer](#importera-leverantorer)).
- **Rabatten räknas in i priset.** Filens Pris är bruttopriset och Rabatt en procentsats på det; katalogen har inget rabattfält, så importen sparar nettopriset Pris × (1 − Rabatt/100) — för grundpriset och varje staffelsteg — och varnar på raden att rabatten bakats in. Tomt Pris ger en katalograd utan pris.
- **Staffeln ersätts som helhet** per artikel och leverantör när kolumnen Gränsvärde är mappad — den stafflade filen är en fullständig lista, så en leverantör utan staffelrader i filen får sin staffel rensad. Läser du den vanliga listan (utan Gränsvärde) rörs stegen inte alls. Ett gränsvärde på 1 eller lägre ignoreras med en varning (antal 1 är grundpriset), ett gränsvärde utan pris eller samma gränsvärde två gånger är ett fel.
- **Huvudleverantör**: när kolumnen Förvald är mappad blir raden med Ja huvudleverantör och en tidigare huvudleverantör avmarkeras; Nej eller en tom cell tar bort markeringen från en befintlig katalograd. Två Ja på samma artikel i filen är ett fel.
- **Valuta**: en ny katalograd får leverantörens valuta (som när raden läggs upp på artikelkortet), och priset tolkas i den; en befintlig katalograd behåller sin valuta.
- En leverantör som redan finns i artikelns katalog uppdateras (pris, artikelnummer, huvudleverantör och staffel); med **Hoppa över rader som redan finns** lämnas hela katalograden orörd, staffel inräknad. Se [Hoppa över befintliga rader](/hjalp/artiklar#hoppa-over-befintliga-rader).
- Förhandsgranskningen räknar rader; resultatet räknar katalograder — en artikel-leverantör med tre staffelsteg är fyra rader men en katalogpost.

## Inköpsförslag

**Inköp → Inköpsförslag** visar vad som behöver köpas och när — köpta artiklar och lego-operationer på tillverkningsordrar — och skapar inköpsordrarna och legoförfrågningarna. Förslagen räknas med samma beräkning som [Tillverkningsförslag](/hjalp/tillverkning#tillverkningsforslag), och reglerna står där: vad som räknas som behov och inkommande, [beställningspunkt och säkerhetslager](/hjalp/tillverkning#bestallningspunkt-sakerhetslager-orderkvantitet-och-avrundning), [prognos](/hjalp/tillverkning#prognos-som-behov), [tidsfasade förslag](/hjalp/tillverkning#tidsfasade-forslag) med senaste datum att beställa, och hur du väljer rader och ändrar antal ([Orderförslag och Skapa ordrar](/hjalp/tillverkning#orderforslag-och-skapa-ordrar)).

Inköpsförslag kräver rättigheten **Inköp** eller **Tillverkning**. Den som planerar produktionen kan alltså lägga materialbeställningarna — de skapas som **Utkast** som inköp sedan granskar och skickar. Att öppna, ändra och skicka inköpsordrarna kräver **Inköp**; utan den visas ordernumren i **Skapade ordrar** som vanlig text.

**Väntande tillverkningsförslag.** Står det till exempel *3 tillverkningsförslag är inte skapade än. Materialet till dem finns redan med här — skapa tillverkningsordrarna först.* ovanför listan, finns det förslag i Tillverkningsförslag som ännu inte blivit tillverkningsordrar. Materialet till dem är redan med här som härlett behov, men behovet blir skarpt först när tillverkningsordern finns. Länken **Öppna Tillverkningsförslag** tar dig dit.

### Köp och lego

Filtret **Köp och lego** / **Köp** / **Lego** i verktygsraden begränsar listan till antingen köpta artiklar eller [lego-rader](#lego-rader) (operationsbehov) — praktiskt eftersom lego-raderna alltid sorteras sist i listan.

### Skapa inköpsordrar

Markera raderna och klicka **Skapa ordrar**:

- Köpförslagen grupperas till **en inköpsorder per huvudleverantör**, i status **Utkast** med **Önskat leveransdatum** satt efter behovet och leverantörens [leveransdagar](#leveransdagar), ledtid och transportdagar (se [Önskat leveransdatum](#onskat-leveransdatum)) och à-pris från leverantörskatalogen — har huvudleverantören staffelsteg används steget för förslagets antal, annars grundpriset (se [Artiklar](/hjalp/artiklar#inkop)); listan i sig visar bara grundpriset, så orderradens à-pris kan vara lägre än det som stod i listan. Granska och skicka den från inköpsorderkortet som vanligt. En rad utan huvudleverantör kan inte väljas (**Saknar huvudleverantör**); lägg upp leverantören på artikelkortets Inköp-flik först.
- **Inköpens datum följer leverantören.** **Önskat leveransdatum** blir den senaste möjliga ankomsten **före** behovsdagen enligt leverantörens leveransdagar, men aldrig tidigare än den tidigast möjliga ankomsten med leverantörens ledtid (leverantörskatalogens **Ledtid (dagar)**) och transportdagar. Utan leveransdagar, ledtid och transportdagar blir det arbetsdagen före behovet. Hamnar leveransen efter behovet skapas ordern ändå, och en varning listas i resultatet efter **Skapa ordrar**, t.ex. "IO-1042 · ART-1: Leveransen (2026-11-02) kommer efter behovet (2026-10-21)". Kundorderns behov räknas här på avsändningsdagen, se [Leveransdagar](/hjalp/forsaljning#leveransdagar).

Inköpsorderraderna i kortet **Skapade ordrar** har, förutom **Ladda ner PDF** och **Skriv ut**, knappen **Maila**, som öppnar samma e-postdialog som inköpsorderkortet med leverantörens e-postadress förifylld (leverantörens huvudkontakt, annars leverantörens egen adress) — skickad order märks **Skickad**. Ordrarna skapas som **Utkast** och blir **Skickad** när de mejlas — **Bekräfta** inköpsordern på kortet när leverantörens ordererkännande har kommit. Kortet visar samma påminnelse. Skapades fler än en inköpsorder ger raden **Alla inköpsorder (n st)** ett dokument med alla.

### Lego-rader

- **Lego-rader** (märkta **Lego**, med tillverkningsorderns nummer och operation under artikeln) är operationsbehov, inte artikelbehov: varje ofärdig lego-operation på en tillverkningsorder som är Frisläppt eller Pågår föreslås med **orderantal minus redan beställt** (summan på ej makulerade inköpsorderrader mot operationen), utan kvittning mot lagersaldo. Förslagen grupperas till en inköpsorder i status **Utkast** per leverantör, med operationens styckpris som à-pris och ställpriset (ställpris + transportkostnad) på raden. Operationens priser är i kronor: har leverantören en annan valuta räknas de om till den med inköpsorderns kurs. En operation utan leverantör kan inte väljas (**Saknar leverantör**) — sätt leverantören på operationen i beredningen. Planerade tillverkningsordrar ger inga lego-rader (operationerna snapshotas först vid frisläpp). Samma inköpsorder kan skapas från TO-kortet, se [Legoinköp på TO-kortet](/hjalp/tillverkning#legoinkop-pa-to-kortet).
- **Lego-radernas datum räknas bakåt från tillverkningsorderns Planerat färdigdatum**, eftersom en lego-operation aldrig planeras på egen kapacitet. Operationen måste vara **tillbaka** från leverantören arbetsdagen innan operationerna efter den behöver börja för att bli klara till färdigdatumet: deras tid utan kapacitetshänsyn (minst en dag per operation, som i ledtiden) och systeminställningen **Kötid mellan operationer (dagar)** före var och en av dem. Är lego-operationen sist är det färdigdatumet. **Behovsdatumet** är när varorna måste vara **hos** leverantören: legoresursens **Ledtid (dagar)** + **Kötid (dagar)** före det. **Senaste datum** är legoresursens **Ledtid beställning (dagar)** före behovsdatumet. Exempel: färdigdatum fredag 4 december, lego-operationen sist, ledtid 15 + kötid 2 dagar, ledtid beställning 5 dagar ⇒ tillbaka 4 december, hos leverantören 11 november och beställ senast 4 november. Utan färdigdatum räknas behovsdatumet från tillverkningsorderns start.
- **Lego-inköpsorderns Önskat leveransdatum** blir dagen operationen måste vara tillbaka, men aldrig tidigare än den tidigaste möjliga återkomsten om ordern läggs idag (idag + ledtid beställning + ledtid + kötid, i arbetsdagar). Hinner den inte före behovet skapas ordern ändå, och en varning listas i resultatet, t.ex. "IO-1042 · ART-1: Leveransen (2026-12-09) kommer efter behovet (2026-12-04)". Leverantörens fasta leveransdagar och transportdagar läses inte för lego. Har ordern flera lego-rader får ordern det tidigaste datumet, och en rad med senare datum får sitt eget.

### Skapa förfrågan för lego

Bredvid **Skapa ordrar** finns knappen **Skapa förfrågan** — den agerar bara på de markerade **lego-raderna**; övriga markerade rader lämnas orörda (och knappen är inaktiv utan någon markerad lego-rad). Den öppnar en dialog med de valda operationerna listade och en lista med leverantörer att kryssa i, förvalda med operationernas egna leverantörer. Till skillnad från **Skapa ordrar**, som alltid bokar mot operationens huvudleverantör, skickas här en förfrågan **per ikryssad leverantör** — praktiskt för att jämföra pris mellan flera legoleverantörer (två förslag för samma artikel hamnar som två rader på leverantörens förfrågan). En förfrågan är inget beställt: raden ligger kvar i listan efteråt, nu med hänvisningen **Förfrågan FO-1024 (Skickad)** under sig (status ändras när förfrågan skickas eller besvaras). Flera förfrågningar står på samma rad, **Förfrågningar FO-1024 (Skickad), FO-1025 (Utkast)**; fler än tre visar de tre första och **+ 2 till**, som visar resten. Se [Legorader på förfrågan](#legorader-pa-forfragan) för hur raden drivs vidare.

Resultatet visas i kortet **Skapade förfrågningar**, med en rad per skapad förfrågan (FO-nummer, leverantör och antal rader), knapparna för att ladda ner/skriva ut PDF:en och **Maila** — precis som **Skapade ordrar**, fast förfrågningarna skapas som **Utkast** och att mejla en sätter den till **Skickad**.

## Förfrågningar (prisförfrågan)

**Inköp → Förfrågningar** är rutinen för att begära pris från en leverantör innan beställning. Varje förfrågan får ett eget nummer i FO-serien.

### Skapa och driva en förfrågan

1. **+ Ny förfrågan** (från listan eller leverantörskortet). Välj leverantör, ev. **Önskat leveransdatum** (skrivs ut på förfrågans PDF så leverantören ser när vi behöver varorna) och anteckning, och lägg rader med artikel, antal och enhet — **á-priset är valfritt** och lämnas normalt tomt. Enhetsvalet fungerar som på inköpsorderrader (förifylls med artikelns inköpsenhet, byte räknar om antal/pris) och följer med när förfrågan görs till inköpsorder. Förfrågan får automatiskt leverantörens **Leveransvillkor**, **Betalningsvillkor** och **Speditör** — de står i huvudet på förfrågningskortet och ändras direkt där (**Spara**, **Ångra ändringar** eller **Ctrl+S**, som på inköpsordern) tills förfrågan är beställd eller avbruten, och skrivs ut på PDF:en när de är satta. I huvudet finns också **Frakt på vårt konto**, som fungerar som på inköpsordern (se nedan) och följer med när förfrågan görs till order. Kryssrutan är ifylld från början när leverantören har förvalet **Frakt på vårt konto** (se [Leverantörens förval på nya dokument](#leverantorens-forval-pa-nya-dokument)).
2. Skicka förfrågan till leverantören: **Skicka via e-post** under rubriken **E-post** mejlar förfrågan som PDF-bilaga och sätter status **Skickad** automatiskt (se [Skicka dokument via e-post](#skicka-dokument-via-e-post)). Skickas den utanför systemet, klicka i stället **Skicka förfrågan** i knappraden överst på förfrågningskortet. Kortet visar förfrågans steg **Utkast**, **Skickad**, **Besvarad** och **Beställd**, och e-posten och PDF:en ligger på fliken **Dokument**. Rader läggs till direkt i radlistan med raden **+ Ny rad** (artikel, antal, enhet och ett valfritt á-pris; **Enter** lägger till), och en rad för en legooperation med ikonen **Fler fält…**, som öppnar dialogen **Lägg till rad**.
3. När svaret kommit: klicka **Markera besvarad** och fyll i priserna på raderna med **Ändra** (status **Besvarad**). Rader kan läggas till, ändras och tas bort ända tills förfrågan beställs.
4. Klicka **Gör till inköpsorder** — en ny inköpsorder skapas med raderna kopierade (rader utan pris får 0), förfrågan får status **Beställd** och länkas till ordern. Du hamnar direkt på inköpsordern. Är leverantörens valuta en annan än SEK får ordern dagens kurs (se [växelkursen](#inkopsorder)); saknas kurs för dagen skapas ingen order och förfrågan står kvar — lägg in kursen under [Ekonomi → Valutakurser](/hjalp/ekonomi#valutakurser) och försök igen. En förfrågan kan bara göras till inköpsorder en gång: klickar två personer samtidigt får den andra beskedet att förfrågan redan är beställd.
5. **Avbryt förfrågan** kan göras när som helst före beställning (status **Avbruten**) och frågar först. Medan en rad står öppen i **Ändra** är raden **+ Ny rad** och knapparna i knappraden (**Skicka förfrågan**, **Markera besvarad**, **Gör till inköpsorder**, **Avbryt förfrågan**) spärrade — spara eller avbryt raden först, annars hade förfrågan skickats eller blivit order med det sparade antalet. När raden sparas skickas bara det du ändrat: ett orört antal, en orörd enhet och ett orört á-pris skickas inte med.

Radlistan visar **Belopp** per rad (antal × á-pris) och summerar längst ned. Så länge någon rad saknar pris heter summan **Summa besvarade** och räknar bara de prissatta raderna; när alla rader har pris heter den **Summa**.

| Status | Betydelse |
|---|---|
| Utkast | Registrerad men inte skickad |
| Skickad | Skickad till leverantören |
| Besvarad | Leverantören har svarat; priser ifyllda |
| Beställd | Konverterad till inköpsorder (låst) |
| Avbruten | Avbruten (låst) |

### Legorader på förfrågan

En förfrågan kan ha samma artikel på flera rader (dialogen **Lägg till rad** och **Ny förfrågan** visar notisen *Artikeln finns redan på förfrågan — den läggs till som en egen rad.*), också två legooperationer på samma artikel. Precis som en inköpsorderrad (se [Lego-rader](#rader-och-statusflode) nedan) kan en förfrågansrad köpa en legooperation i stället för att vara en vanlig artikelrad. I dialogen **Lägg till rad** väljer fältet **Legooperation** vad raden gäller: **Ingen (vanlig rad)**, eller en av artikelns lego-operationer — antingen kopplad till en tillverkningsorder (t.ex. **TO-1024 · Op 20 · Ytbehandling**) eller, saknas en pågående TO, direkt mot beredningens operation för en ren prisförfrågan utan TO-koppling (**Op 20 · Ytbehandling (beredning)**). Valet fyller i **Ställpris** från operationen. Operationens ställpris är i kronor: har leverantören en annan valuta lämnas fältet tomt, och sparas raden utan ställpris räknas operationens ställpris om till leverantörens valuta med dagens kurs (finns ingen kurs blir raden utan ställpris). Ställpriset visas som en egen kolumn i radlistan och redigeras, liksom antal/enhet/á-pris, med radens **Ändra** — fältet finns bara på lego-rader. Radens belopp räknas som antal × á-pris + ställpris, precis som på inköpsordern.

Under artikelnamnet i radlistan visas en dämpad referensrad som visar vilken operation raden gäller, t.ex. **Lego för TO-1024 · Op 20 · Ytbehandling** för en rad kopplad till en tillverkningsorder; en TO-lös rad (kopplad direkt mot beredningen) visar en kortare referens utan ordernummer. Samma referens skrivs ut på förfrågans PDF tillsammans med **Ställpris: …**, samt **Nettovikt: … kg** när operationens **Visa nettovikt på legoinköpet** är ikryssad och artikeln har en vikt, och **Ytbehandling: … · Färg: …** när artikeln har värden i de fälten (se [Artiklar](/hjalp/artiklar#allmant)).

**Gör till inköpsorder** för en legorad som är kopplad till en tillverkningsorder tar med operationskopplingen och ställpriset till inköpsorderraden, så att [Inleverans](#inleverans) avrapporterar operationen som vanligt. En **TO-lös** legorad (en ren prisförfrågan mot beredningen) blir i stället en helt vanlig inköpsorderrad med ställpriset kvar — ingenting rapporteras mot någon operation vid inleveransen, och ordermejlet har ingen ritningskälla för raden (kryssa i **Bifoga ritningar** om ritningen ändå ska med). Har flera förfrågningar skickats till olika leverantörer för samma TO-operation (för att jämföra pris) är det bara den ena som ska göras till order — **Gör till inköpsorder** på båda ger två inköpsorderrader som var för sig avrapporterar operationen vid inleverans, och Inköpsförslag räknar då operationen som beställd två gånger.

När en legorad har fått ett pris visas knappen **Uppdatera beredningens legopris** — från status **Besvarad**, och även efter **Beställd**. Den skriver radens styckpris, ställpris och förfrågans leverantör till artikelns beredningsoperation, efter bekräftelsen "Skriv styckpris, ställpris och leverantör till beredningens operation Op 20?". Uppdateringen sker aldrig automatiskt — det är alltid ett medvetet klick. Beredningens legopriser är i kronor: har leverantören en annan valuta räknas priserna om med dagens kurs (10 EUR med kursen 11,50 blir 115 kr), och finns ingen kurs för dagen skrivs ingenting — felet *Ingen kurs för EUR … — ange kursen själv* ber dig lägga in kursen under [Ekonomi → Valutakurser](/hjalp/ekonomi#valutakurser).

## Inköpsorder

**Inköp → Inköpsorder** listar alla ordrar med sök och statusfilter. Du kan välja flera statusar samtidigt. Stängda, mottagna och avbrutna ordrar visas bara med **Visa avslutade**, se [Lista och kort](/hjalp/komma-igang#lista-och-kort). Statusfiltret har också **Sen**: ordrar som är utkast, skickade, bekräftade eller delvis mottagna där en rad med rest har ett ankomstdatum som har passerat (bekräftat leveransdatum före önskat) — samma urval som aviseringen [Försenade inköpsordrar](/hjalp/aviseringar). **Sen** är ingen egen status utan räknas fram när listan visas. På samma sätt visar **Kommer för sent för behovet** de öppna ordrar där någon rad kommer efter att det den täcker behövs, se [Till — vad raden täcker](#till-vad-raden-tacker). Filtret **Alla ordertyper** kan ställas på **Legoinköp** — ordrar med minst en [lego-rad](#rader-och-statusflode), alltså en rad som köper en operation på en tillverkningsorder — eller **Övriga inköp** (ordrar utan lego-rad). En order som blandar lego-rader och vanliga rader räknas som legoinköp. Kolumnen **Bekräftad av leverantör** visar om leverantören har bekräftat ordern, se [Bekräftat leveransdatum](#bekraftat-leveransdatum), och **Påmind** när leverantören senast fick en påminnelse och om vad, se [Påminn leverantören](#paminn-leverantoren). Sökningen träffar ordernumret, leverantören, artiklarna på orderns rader (även orderns leverantörs eget artikelnummer för dem, som står på följesedeln) och [Leverantörens ordernummer](#leverantorens-ordernummer). Exporten till CSV följer filtret. Ikonknappen efter ordernumret öppnar en [Inköpsorderöversikt](/hjalp/komma-igang#orderoversikterna) i en flyttbar panel.

### Skapa

**+ Ny inköpsorder** från listan eller leverantörskortet: välj leverantör, ev. **Önskat leveransdatum** (se [Önskat leveransdatum](#onskat-leveransdatum)), **Växelkurs** (kronor per en enhet av leverantörens valuta; valutan snapshotas från leverantören — för en leverantör i SEK är fältet låst till 1, för annan valuta visar det dagens kurs i grått och lämnas tomt används den), **Er referens** (leverantörens referens), **Vår referens**, **Frakt på vårt konto** och anteckning. **Er referens** förifylls med leverantörens huvudkontakt och **Frakt på vårt konto** med leverantörens förval när leverantören väljs — det du själv har skrivit eller kryssat i står kvar (se [Leverantörens förval på nya dokument](#leverantorens-forval-pa-nya-dokument)). Ordern får ett IO-nummer och skapas som **Utkast**.

Inköpsorder skapas också från kundordern och tillverkningsordern med **Skapa det som saknas** ([kundordern](/hjalp/forsaljning#skapa-det-som-saknas), [tillverkningsordern](/hjalp/tillverkning#skapa-det-som-saknas)): raderna för orderns material och legooperationer läggs på leverantörens äldsta inköpsorder i **Utkast** (inköp och lego var för sig) eller på en ny. Raden får sitt eget **Önskat leveransdatum** när det skiljer sig från orderns, och orderns revision räknas upp när rader läggs på ett befintligt utkast.

**Växelkursen på en order i annan valuta.** Skickas ingen kurs med när ordern skapas hämtar Nav dagens kurs för leverantörens valuta — Riksbankens dagskurs eller en egen kurs från [Ekonomi → Valutakurser](/hjalp/ekonomi#valutakurser), samma källa som leverantörsfakturans **Kurs**. En kurs du själv anger gäller alltid. Finns ingen kurs att hämta skapas ingen order: felet *Ingen kurs för EUR … — ange kursen själv* ber dig fylla i **Växelkurs**. Detsamma gäller **Gör till inköpsorder** från en förfrågan och **Skapa ordrar** i Inköpsförslag. Kursen är viktig eftersom [inleveransen](#inleverans) värderar lagret till á-priset × orderns kurs — en EUR-order med kursen 1 lägger varorna i lager till en bråkdel av sin kostnad. En order i **SEK** har alltid kursen 1; en annan kurs avvisas. Kursen kan ändras under **Ändra** i orderhuvudet så länge ordern får ändras.

En konfigurerbar mall i läget Variantartiklar (se [Artiklar](/hjalp/artiklar#varianter)) går inte att välja på inköpsorder- eller förfrågningsrader — artikelväljaren döljer den; köp i stället en av dess varianter.

Överst på orderkortet står var du är — **Inköp › Inköpsorder › IO-…** — och knappraden med orderns åtgärder, huvudåtgärden sist. Under den står ordernumret med status, **Rev** och valuta till höger, leverantörens namn som rubrik (klickbar till leverantörskortet) och orderns steg **Utkast**, **Skickad**, **Bekräftad**, **Delvis mottagen** och **Stängd** med det aktuella markerat (en avbruten order visar bara sin status, och en äldre order som står i **Mottagen** visar också det steget). Därunder ligger **orderhuvudet**, som du ändrar direkt på kortet så länge ordern är i status Utkast, Skickad, Bekräftad eller Delvis mottagen: **Önskat leveransdatum**, **Bekräftat leveransdatum**, **Leverantörens ordernummer**, **Er referens**, **Vår referens**, **Frakt på vårt konto**, de tre villkoren och **Anteckning**. **Leveransadress** har en egen **Ändra** (se nedan). **Växelkurs** (bara när ordern inte är i SEK) och **Projekt** ligger under **Fler uppgifter**, som är utfällt från början när något av dem är satt. När du har ändrat något visas raden *Osparade ändringar i huvudet* med **Ångra ändringar** och **Spara** (eller **Ctrl+S**); allt sparas i ett svep, och lämnar du sidan innan du sparat frågar Nav först. Valutan är låst till leverantörens valuta vid skapandet. Er referens och Vår referens skrivs ut på PDF:en när de är satta.

Under huvudet har kortet flikarna **Rader**, **Mottagning** (inleveranserna), **Avsändning** (bara när ordern har legorader eller avsändningar), **Dokument** (e-post och PDF), **Avvikelser** och **Historik**. Fliken du väljer står i adressen, så en omladdning eller en länk visar samma flik.

Orderhuvudet har också **Leveransadress** — dit leverantören ska leverera. Står där *Företagets leveransadress* används företagets egen adress. Knappen **Ändra** vid fältet (samma status som för orderhuvudet) öppnar dialogen **Leveransadress** med **Namn**, **Adress** (flera rader går bra), **Postnummer**, **Ort** och **Land**. Fälten kan fyllas för hand eller med en genväg: **Hämta från kundorder (KO-…)** — en knapp per kundorder som ordens legoraders tillverkningsordrar hör till, som visas när kundordern har en vald leveransadress — **Hämta från kund…** (välj kund och sedan en av kundens leveransadresser; namnet blir kundens namn) och **Använd företagets adress**, som rensar orderns egen adress. Adressen sparas som en kopia på ordern: ändrar kunden adress senare ändras inte inköpsordern. Ändringen följer revisionsfrågan som övriga huvudfält.

Vart godset ska bestäms alltid i samma ordning: orderns egen **Leveransadress**, annars företagets leveransadress (godsmottagning) i [Företagsinformation](/hjalp/system#foretagsinformation), annars företagets adress. **Leveransadress** skrivs alltid ut på inköpsorderns PDF (förfrågans PDF har ingen) och är också adressen under **Färdigt gods levereras till** på pallkortet för [Avsändning lego](#avsandning-lego). Landet skrivs bara ut när det inte är Sverige.

**Direktleverans till kund:** låt legoleverantören leverera färdiga varor direkt till kunden genom att sätta kundens adress som **Leveransadress** (**Hämta från kundorder (KO-…)**). Inleverera sedan legoraden som vanligt när leveransen är bekräftad — varorna hamnar i eget lager som färdiga varor — och gör utleveransen på kundordern, som ger följesedel och faktura. Inköpsordern flyttar alltså inte själva varorna till kunden; det gör utleveransen.

Under **Ändra** på orderhuvudet kan ordern få ett **Projekt** (visas i huvudet när det är satt). Det följer med till leverantörsfakturan när fakturaunderlaget hämtas från ordern, se [Kostnadsställe och projekt på fakturan](#kostnadsstalle-och-projekt-pa-fakturan).

Ordern får automatiskt leverantörens **Leveransvillkor**, **Betalningsvillkor** och **Speditör** (skapas ordern från en förfrågan tas villkoren från förfrågan i stället). De skrivs ut på PDF:en när de är satta.

### Önskat leveransdatum

**Önskat leveransdatum** talar om för leverantören när vi vill ha varorna. Datumet i orderhuvudet gäller hela ordern och skrivs ut på inköpsorderns PDF som **Önskat leveransdatum: …** under ordernumret. Ska en enskild rad komma ett annat datum sätter du radens eget datum:

- I **Lägg till rad** finns fältet **Önskat leveransdatum (valfritt)** — tomt betyder samma som ordern.
- På en befintlig rad redigeras datumet med **Ändra** (under benämningen); töm fältet så följer raden ordern igen.
- En rad med eget datum visar **Önskat leveransdatum …** under benämningen på orderkortet, och på PDF:en skrivs datumet ut under raden. Rader som följer orderns datum får ingen egen rad — orderns datum gäller för dem.

Radens datum (annars orderns) är också det datum inleveransen räknas på i [artikelöversikten](/hjalp/artiklar#artikeloversikt) och i [färdigdatumsförslaget](/hjalp/tillverkning#foreslaget-fardigdatum). Inköpsordrar som **Skapa ordrar** i [Inköpsförslag](#skapa-inkopsordrar) skapar får á-priset ur leverantörskatalogen — men bara när katalogradens valuta är densamma som orderns (leverantörens); ett katalogpris i en annan valuta används inte, raden får á-pris 0 och fylls i för hand, precis som när pris saknas. Är leverantören utländsk och ingen kurs finns för dagen skapas ingen order för den leverantören; artiklarna står kvar som förslag med felet *Ingen kurs för … — ange kursen själv* medan övriga ordrar skapas. De får också datumet satt automatiskt: arbetsdagen före varje artikels första otäckta behov, där ordern får det tidigaste och rader med ett senare behov får sitt eget datum. Har leverantören [leveransdagar](#leveransdagar), ledtid eller transportdagar följer datumet dem i stället: den senaste möjliga ankomsten **före** behovsdagen enligt leverantörens dagar, men aldrig tidigare än den tidigast möjliga ankomsten med ledtid och transportdagar. Hamnar leveransen efter behovet skapas ordern ändå och en varning listas i resultatet. Lego-inköpsordrar dateras efter tillverkningsorderns färdigdatum och legoresursens ledtider i stället, se lego-raderna under [Orderförslag och Skapa ordrar](/hjalp/tillverkning#orderforslag-och-skapa-ordrar).

Har leverantören [leveransdagar](#leveransdagar) fylls datumet i på **Ny inköpsorder** och i **Lägg till rad** med ett förslag, och ett datum som inte passar ger en varning (som aldrig spärrar).

I orderhuvudet finns även kryssrutan **Frakt på vårt konto**. Kryssa i den när företaget står för frakten — då skrivs företagets eget kundnummer hos den valda speditören ut bredvid speditören på inköpsorderns PDF ("Vårt kundnr: …"), så leverantören kan boka frakten på rätt konto. Kundnumren läggs upp per speditör under [Företagsinformation → Speditörer](/hjalp/system#foretagsinformation); finns inget kundnummer för orderns speditör skrivs inget extra ut. Kryssrutan är ifylld från början på en ny order när leverantören har förvalet **Frakt på vårt konto** (se [Leverantörens förval på nya dokument](#leverantorens-forval-pa-nya-dokument)).

### Bekräftat leveransdatum

När leverantören har bekräftat ordern fyller du i **Bekräftat leveransdatum** i orderhuvudet. Datumet gäller direkt på alla rader som inte har ett eget bekräftat datum — det är förifyllt på raderna.

**Bekräfta** i knappraden fyller i datumen åt dig när ingen har gjort det. Saknar orderhuvudet ett bekräftat leveransdatum får det orderns **Önskat leveransdatum**, och en rad med ett eget önskat datum får det som sitt bekräftade datum. Ett bekräftat datum som du redan har fyllt i, på ordern eller på en rad, ändras inte. Ordern får ingen ny revision, och i **Historik** står vilka datum som fylldes i. Har kortet osparade ändringar säger Nav till, eftersom datumen tas från det som är sparat. **Skicka via e-post** gör ett Utkast till **Skickad** men fyller inte i några datum, eftersom leverantören inte har svarat än.

Har några rader som inte är mottagna ett eget bekräftat datum när du sparar ett nytt datum i huvudet, frågar Nav om de ska följa orderns nya datum. Frågan anger hur många rader det gäller och deras datum.

### Till — vad raden täcker

På en öppen order (Utkast, Skickad, Bekräftad eller Delvis mottagen) står under varje rads benämning vad raden köps till:

- **Till TO-1050 → KO-1234 Kund AB · behövs 2026-11-24** — materialet till en tillverkningsorder, behövs när den startar. Pilen visar kundordern (eller kundordrarna) som tillverkningsordern i sin tur täcker, hela vägen upp genom halvfabrikaten; **lager** när den tillverkar till lager.
- **Till KO-1300 Kund CD · behövs 2026-12-03** — en handelsvara som går direkt till en kundorder, behövs den dag ordern ska skickas.
- **Till Op 20 på TO-1050 → … · behövs tillbaka 2026-11-24** — en lego-rad: operationen måste vara tillbaka från leverantören det datumet för att tillverkningsordern ska bli klar i tid.
- **Till negativt lagersaldo** — saldot är redan minus, raden fyller det först.
- **Till lager** — det raden köper utöver behoven.

Täcker raden flera behov står antalet per behov. **N dagar för sent** (markerat) betyder att raden kommer efter att behovet ska vara täckt — radens ankomstdatum är det bekräftade leveransdatumet, annars det önskade, och räknas i arbetsdagar.

Kopplingen sparas inte utan räknas fram när kortet visas, på samma sätt som [Täcks av](/hjalp/tillverkning#tacks-av-och-gar-till) på tillverkningsordern: lagret och de öppna inköps- och tillverkningsordrarna fördelas på behoven i datumordning. Därför kan den ändras när ett tidigare behov kommer in — då går raden dit i stället. Tas kundorderraden bort eller avbryts ordern kan en rad i **Utkast** som köptes till den tas bort samtidigt (se [När kundordern ändras](/hjalp/forsaljning#nar-kundordern-andras)); en skickad orders rader står kvar. Inköpsorderlistans statusfilter **Kommer för sent för behovet** visar de ordrar som har en sådan rad, och samma ordrar står i aviseringen **Inköp som kommer för sent för behovet** under [Aviseringar](/hjalp/aviseringar). På tillverkningsordern heter samma sak **Material sent**, och på kundordern gör den leveransen **i fara**.

### Teoretisk vikt och pris per kg

Stålhandeln prissätter och fakturerar plåt, rör och stång per kg, efter den teoretiska vikten. Har artikeln **Material och form** ifyllda (se [Material och form på artikeln](/hjalp/artiklar#material-och-form-pa-artikeln)) står det under radens benämning vad raden väger, till exempel *Teoretisk vikt 240 kg · 45,00 SEK/kg*:

- **Vikten** är antalet gånger artikelns vikt per grundenhet. Den räknas med **leverantörens handelsdensitet** för materialet. Saknar leverantören en egen används materialets handelsdensitet, och saknas den också används den fysiska densiteten. När vikten inte bygger på materialets handelsdensitet står densiteten i en parentes, till exempel *(leverantörens 7,93)* eller *(fysisk 7,80)*. Håll muspekaren över raden för att se vilken densitet som användes. Har artikeln en egen **Vikt per meter (kg/m)** — leverantörens tabellvärde — vägs raden med den i stället för med en densitet. En balk eller standardprofil vägs alltid så.
- **Priset per kg** är á-priset delat med vikten per enhet. Ett ställpris räknas inte in.
- **Teoretisk vikt för ordern** står under radlistan: summan för raderna som har en vikt, och hur många rader det gäller när inte alla har det.

I radens **Ändra** och i dialogen **Lägg till rad** finns fältet **Pris per kg**. Skriver du där leverantörens kilopris räknar Nav ut á-priset i radens enhet (fyra decimaler). Skriver du i stället ett á-pris visar fältet vilket kilopris det ger. Bredvid fältet står vikten per enhet och densiteten.

Ingen vikt visas när artikeln saknar form, när varken materialet har en densitet eller artikeln en Vikt per meter, eller när grundenheten inte har en vikt, till exempel förp eller l. En artikel per styck behöver dessutom en längd. En artikel som lagerförs i kg får heller ingen rad, eftersom antalet då redan är vikten. Vikten sparas inte på ordern utan räknas fram varje gång kortet visas. Ändras formen eller en densitet syns det därför direkt, också på äldre ordrar.

### Leverantörens ordernummer

Leverantörens eget nummer på ordern, som brukar stå på leverantörens orderbekräftelse, följesedel och faktura. Fyll i det i fältet **Leverantörens ordernummer** i orderhuvudet (högst 50 tecken) och spara. Fältet kan ändras så länge ordern är i status Utkast, Skickad, Bekräftad eller Delvis mottagen. Ändrar du bara det här fältet frågar Nav inte om en ny revision, eftersom numret är leverantörens svar och inte en ändring av beställningen.

Du kan också låta Nav fylla i det genom att läsa in leverantörens ordererkännande, se [Ordererkännanden](#ordererkannanden).

Numret används på flera ställen:

- **PDF:en.** Inköpsordern skriver ut numret som **Ert ordernummer**. Det är ju leverantörens eget ordernummer.
- **Listan.** Sökningen i **Inköp → Inköpsorder** träffar numret, och exporten har kolumnen **Leverantörens ordernummer**.
- **Fakturainkorgen.** Med **Matcha mot inköpsorder** hittar Nav inköpsordern när leverantörens ordernummer står på fakturan, se [Rader och inköpsorder](#rader-och-inkopsorder).
- **Byt leverantör.** Numret tas bort när du byter leverantör, se [Byt leverantör](#byt-leverantor).

- **Uppdatera raderna** tar bort radernas egna datum, så att de följer ordern.
- **Avbryt** låter raderna behålla sina datum. Huvudet sparas i båda fallen.
- Rader som redan är mottagna ändras aldrig.

Bekräftar leverantören rad för rad, eller kommer raderna olika dagar, använder du **Bekräfta rader…** i knappraden. Knappen finns när ordern är Skickad, Bekräftad eller Delvis mottagen och har rader kvar att ta emot. Dialogen listar de raderna med restantal och önskat leveransdatum, och du fyller i leverantörens datum per rad:

- **Som önskat** fyller i radens önskade leveransdatum, och **Alla som önskat** gör det på alla rader.
- Ett tomt fält betyder att raden följer orderns bekräftade datum. Töm fältet för att ta bort radens eget datum.
- **Spara** sparar bara raderna du har ändrat. Ordern får ingen ny revision, eftersom datumet är leverantörens svar och inte står på PDF:en.

En enskild rad kan också ändras med **Ändra** (fältet **Bekräftat leveransdatum**, med texten "Tomt = som ordern" under), och fältet finns i **Lägg till rad**.

Kolumnen **Bekräftat** i orderraderna visar radens bekräftade leveransdatum: radens eget, annars orderns. **Nej** (markerat) betyder att leverantören inte har bekräftat en rad som har något kvar att ta emot. En rad som är helt mottagen, och raderna på en mottagen, stängd eller avbruten order, visar – när de saknar datum.

Efter **Bekräfta** och **Bekräfta rader…** visar kortet rutan **Kommer för sent för behovet** när en rad nu kommer efter att det den täcker behövs, till exempel *Rad 2 (50-2003) kommer 2026-12-05 — behövs 2026-11-24 för TO-1050 (KO-1234, lovat 2026-12-04).* Rutan stoppar ingenting; den säger bara till, så att du kan be leverantören om ett tidigare datum eller planera om. Se [Till — vad raden täcker](#till-vad-raden-tacker).

Det bekräftade datumet går alltid före det önskade: [artikelöversikten](/hjalp/artiklar#artikeloversikt), [färdigdatumsförslaget](/hjalp/tillverkning#foreslaget-fardigdatum), inköps- och tillverkningsförslagen och [Leveranstidskontrollen](/hjalp/forsaljning#leveranstidskontroll) räknar varorna på radens bekräftade datum, annars orderns bekräftade, annars radens önskade, annars orderns önskade. Det bekräftade datumet skrivs inte ut på inköpsorderns PDF, eftersom det är leverantören som har lämnat det.

Kolumnen **Leveransdatum** i inköpsorderlistan och bevakningslistan på [Översikten](/hjalp/komma-igang#oversikten) visar **nästa leveransdatum**: det tidigaste datumet bland raderna som inte är fullt mottagna. Ordern visas alltså som sen så fort en rad är sen, även när resten kommer senare. Leveransprecisionsrapporten mäter fortfarande mot orderns **Önskat leveransdatum**.

Kolumnen **Bekräftad av leverantör** i inköpsorderlistan visar om leverantören har bekräftat ordern. Den räknas på raderna som återstår att ta emot, och en rad räknas som bekräftad när den har ett bekräftat leveransdatum, sitt eget eller orderns:

- **Ja**: alla de raderna är bekräftade.
- **Delvis**: några av raderna är bekräftade. Det kan till exempel vara en rad med eget bekräftat datum när ordern saknar ett.
- **Nej**: ingen av raderna är bekräftad.

Det är samma regel som kolumnen **Bekräftat** på orderkortet, så **Delvis** betyder att några rader där visar **Nej**.

**Delvis** och **Nej** är markerade, eftersom leverantören fortfarande är skyldig en bekräftelse. En order blir **Bekräftad** när du klickar **Bekräfta**, som också fyller i datumen, så ett **Utkast** och en **Skickad** order visar normalt **Nej**. En Bekräftad order kan ändå visa **Delvis** eller **Nej**, till exempel när ordern saknar önskat leveransdatum eller när ett bekräftat datum har tömts. Mottagna, stängda och avbrutna ordrar har inget kvar att vänta på och visar –. Exporten till CSV har samma kolumn.

Listan bredvid orderkortet visar samma sak på en tredje rad under varje öppen order, till exempel *Leverantören har bekräftat delvis* under *IO-1020 · lev 11-19* och statusen **Utkast**. **Delvis** och **Nej** är markerade även där.

På [Översikten](/hjalp/komma-igang#oversikten) visar kortet **Inleveranser denna vecka** båda sakerna under varje order: statusen och leverantörens bekräftelse, till exempel *Utkast · Leverantören har inte bekräftat* eller *Bekräftad · Leverantören har bekräftat delvis*. Aviseringen [Försenade inköpsordrar](/hjalp/aviseringar) inleder varje rad med orderns status, till exempel *Utkast · 3 dagar försenad · leveransdatum …*. Där syns direkt om en sen order aldrig blev skickad.

### Rader och statusflöde

Överst på orderkortet ligger en **knapprad** med de åtgärder som är möjliga i orderns aktuella status, och under orderhuvudet radlistan.

Medan en rad står öppen i **Ändra** är raden **+ Ny rad**, **Bekräfta**, **Ta emot leverans**, **Avbryt order** och **Ändra status manuellt** spärrade — spara eller avbryt raden först, annars hade ordern bekräftats och mejlats med det sparade antalet. **Avbryt order** frågar dessutom först (*Avbryta … ?*). När en rad sparas skickas bara det du ändrat: ett orört antal, en orörd enhet och ett orört á-pris skickas inte med, så att en ändrad enhetsfaktura på artikeln inte räknar om raden i onödan.

- Rader läggs till direkt i radlistan: sist står raden **+ Ny rad**. Sök artikel i fältet *+ Ny rad — sök artikel…*; markören hoppar till antalet, **Tab** går vidare till á-priset och **Enter** (eller **Lägg till**) lägger till raden och tömmer fältet för nästa (**Esc** tömmer raden). Inköpsenheten väljs i förväg, och föreslår artikelns ledtid hos leverantören ett senare datum än orderns får raden det som eget **Önskat leveransdatum** (texten under radlistan säger det). Ikonen **Fler fält…** öppnar dialogen **Lägg till rad** med artikeln vald, där radens egna önskade och bekräftade leveransdatum finns; dialogen tar artikel via artikelväljaren, antal, enhet och á-pris. **Á-priset förifylls** från orderns leverantör i artikelns leverantörskatalog (fliken Inköp på artikelkortet) så snart artikel och antal är valda, med hänsyn till leverantörens staffel: ändras antalet över ett staffelsteg räknas priset om. Kommer priset från ett staffelsteg står det under fältet (för **+ Ny rad** under radlistan), t.ex. *Staffelpris från 100 st* (antalet i artikelns grundenhet, som staffeln); skriver du ett eget pris försvinner raden. Ett á-pris du själv skrivit in ligger kvar även om antalet ändras ("manuellt vinner"). Samma artikel kan ligga på flera rader på ordern, till exempel när leverantören levererar delar av antalet olika dagar; dialogen visar då notisen *Artikeln finns redan på ordern — den läggs till som en egen rad.* men sparar ändå. Raderna har var sitt **Önskat leveransdatum** och **Bekräftat leveransdatum**, och staffelpriset räknas per rad (radens eget antal). Saknar leverantören pris för artikeln, eller har katalograden en annan valuta än ordern, lämnas fältet orört. Samma förifyllning gäller i **Ändra** på en befintlig rad när antalet ändras. Raderna kan ändras (**Ändra** — antal, enhet, á-pris och radens **Önskat leveransdatum** och **Bekräftat leveransdatum**, samt **Ställpris** på lego-rader, se nedan) och tas bort (**Ta bort** i radens meny **⋯**, där också **Avvikelse** finns) så länge ordern är i status Utkast, Skickad, Bekräftad eller Delvis mottagen. Antalet kan aldrig sättas under det som redan är mottaget, och en rad med mottaget gods kan inte tas bort. Har artikeln en **Avrundning** (Lager-fliken på artikelkortet) avrundas antalet uppåt till närmaste multipel i grundenheten när raden sparas — skriver du 12 på en artikel med Avrundning 5 blir raden 15; detsamma gäller förfrågningsrader. En konfigurerbar mall — i läget Variantartiklar eller Beställningsvara — visas inte i artikelväljaren på inköpsorder och förfrågan och kan inte köpas in (API:et svarar att artikeln är en mall respektive en beställningsvara). Se [Artiklar](/hjalp/artiklar#lager).
- **Enhet på raden:** dropdownen **Enhet** visar artikelns grundenhet och alternativa enheter (se [Artiklar](/hjalp/artiklar)) och förifylls med artikelns **Inköpsenhet**. Byter du enhet räknas ifyllt antal och à-pris om direkt (500 kg ⇄ 100 st vid faktorn 1 st = 5 kg); à-pris-etiketten visar `{valuta}/{enhet}` (`kr/{enhet}` i SEK, annars t.ex. `EUR/{enhet}` i orderns eller leverantörens valuta). Radantal och pris lagras alltid i grundenheten, men kortet och PDF:en visar raden i den valda enheten. PDF:en skriver antal och à-pris med upp till fyra decimaler (2,125 st à 1,4306 kr), beloppen med två. Lagersaldot förs alltid i grundenheten.
- Radens artikelnummer är en länk till artikelkortet i artikelregistret, liksom artikelnumren under **Inleveranser** och **Avsändningar** på flikarna **Mottagning** och **Avsändning** (för den som får öppna artiklar, annars vanlig text).
- Kolumnen **Belopp** visar radens värde (antal × á-pris) i orderns valuta. Beloppet är detsamma oavsett vilken enhet raden visas i. På en **lego-rad** (se nedan) läggs ställpriset till en gång i radens belopp och summan.
- **Moms** visas under radtabellen som **Netto**, **Moms … %** och **Totalt**, och samma belopp står sist på inköpsorderns PDF (där som **Summa exkl. moms**, **Moms … %** och **Summa inkl. moms**). Momsen avrundas till hela ören, så raderna går jämnt ihop (10,01 + 2,50 = 12,51). Momssatsen kommer från leverantörens **Momskod (förval)**, annars från koden som härleds ur leverantörens land (se [Land och momskod](#land-och-momskod)). Det är samma kod som en ny leverantörsfaktura förifylls med. En svensk momskod ger sin sats. Inköp från ett annat EU-land, utanför EU, med omvänd betalningsskyldighet eller momsfritt ger **0 %**, eftersom leverantören inte debiterar någon moms, och kortet säger det under raden. Koden läses när ordern visas eller skrivs ut. Ändras leverantörens momskod följer alltså även befintliga inköpsordrar med. Momsen bokförs inte förrän leverantörsfakturan attesteras.
- **Lego-rader** skapas av [Inköpsförslag](#lego-rader) eller med **Skapa inköpsorder** i operationens **⋯**-meny på tillverkningsorderns kort (se [Legoinköp på TO-kortet](/hjalp/tillverkning#legoinkop-pa-to-kortet)) och är knutna till en operation på en tillverkningsorder. **Önskat leveransdatum** blir dagen operationen måste vara tillbaka för att tillverkningsordern ska bli klar till sitt färdigdatum (se lego-raderna under [Orderförslag och Skapa ordrar](/hjalp/tillverkning#orderforslag-och-skapa-ordrar)). Raden visar **Lego för** tillverkningsordernumret, operationen och eventuellt **Ställpris** under benämningen. Ställpriset (och antal, enhet, á-pris) redigeras med radens **Ändra** — fältet visas bara på lego-rader, tomt sparas som inget ställpris. På PDF:en skrivs samma TO-referens och ställpris ut under raden, samt **Nettovikt** (artikelns vikt × antal) när operationens **Visa nettovikt på legoinköpet** är ikryssad. Vid **Skicka via e-post** bifogas legoradernas ritningar **alltid** (artikelns filer eller operationens uppladdade ritning, enligt operationens ritningsval) — kryssrutan **Bifoga ritningar** styr bara övriga rader. Inleverans av en lego-rad avrapporterar operationen automatiskt, se [Inleverans](#inleverans).
- Skicka ordern till leverantören med **Skicka via e-post** (se [Skicka dokument via e-post](#skicka-dokument-via-e-post)). När mejlet har gått blir ordern **Skickad**, så att det syns att den är skickad. Lägger du ordern på annat sätt, till exempel per telefon, kan du sätta **Skickad** med **Ändra status manuellt** (se nedan).
- **Bekräfta** ordern när leverantören har bekräftat den, till exempel med ett ordererkännande. Raderna blir då bekräftade enligt önskat leveransdatum, se [Bekräftat leveransdatum](#bekraftat-leveransdatum). Mejlet bekräftar aldrig ordern — det gör bara **Bekräfta**, från **Utkast** eller **Skickad**.
- Vid leverans: klicka **Ta emot leverans**, ange rad, lagerplats, antal och **Bokför per** (förifyllt med i dag, se [Inleverans](#inleverans)) i dialogen och klicka **Ta emot** — ett inleveranssaldo bokförs i lagret. Delleveranser stöds (status **Delvis mottagen** tills allt är mottaget). **När allt är mottaget stängs ordern automatiskt** och får status **Stängd**; i fliken **Historik** står *Stängd automatiskt*. Det gäller också när du sänker antalet på en rad så att inget återstår. Hela ordern rapporteras smidigast i rutinen [Inleverans](#inleverans), som nås direkt med knappen **Inleveransrutinen**.
- **Avbryt order** går att göra innan mottagning påbörjats. **Stäng order** behövs bara för en order som står i **Mottagen** — en äldre order från tiden innan ordrarna stängdes automatiskt, eller en som fått statusen med **Ändra status manuellt**.

| Status | Betydelse |
|---|---|
| Utkast | Rader kan läggas till och ändras; inte skickad, och kan inte tas emot förrän den är skickad eller bekräftad |
| Skickad | Mejlad till leverantören men inte bekräftad; mottagning kan ske; rader fortfarande redigerbara |
| Bekräftad | Bekräftad av leverantören (**Bekräfta**); mottagning kan ske; rader fortfarande redigerbara |
| Delvis mottagen | Några rader delvis mottagna |
| Mottagen | Allt mottaget — bara äldre ordrar och manuellt satt status; stängs med **Stäng order** |
| Stängd | Allt mottaget (stängs automatiskt) eller avslutad |
| Avbruten | Avbruten |

På en lego-rad står under benämningen *Lego för TO-… · Op …* och, när något har skickats, **Skickat** (se [Avsändning lego](#avsandning-lego)). Knappen **Avsändning** i knappraden (bara när ordern har legorader, är Utkast, Skickad, Bekräftad eller Delvis mottagen och du har rättigheten Inköp) öppnar rutinen med ordern förvald, och fliken **Avsändning** visar loggen med **Pallkort** och **Ångra…**.

### Ångra inleverans

Sektionen **Inleveranser** på inköpsorderkortets flik **Mottagning** listar varje inleverans som gjorts på ordern — med **Ta emot leverans** eller i rutinen [Inleverans](#inleverans) — senaste först: **Tid**, **Artikel**, **Antal** (i radens enhet), **Lagerplats** och vem som tog emot (**Av**). En inleverans som bokförts per ett tidigare datum visar det datumet under **Tid**, med **Registrerad** och registreringsdagen under. Ett ångrande registreras alltid i dag.

**Ångra** backar exakt den inleveransen, efter en bekräftelse. Direkt efter en inleverans — **Ta emot leverans** på kortet eller **Rapportera inleverans** i rutinen — visar Nav också en notis nere till höger, t.ex. *Inlevererat 4 st 1001.*, med **Ångra**: den backar just den inleveransen (i rutinen alla rader som togs emot, den sista först) utan någon extra fråga. Kan en av dem inte ångras står det i notisen hur många som hann ångras. Ångrandet går till så här:

- Varorna tas ut ur lager igen från den lagerplats de togs emot på. Finns de inte kvar där (de har förbrukats, flyttats eller levererats) vägras ångra och felmeddelandet visar hur mycket som finns kvar. Blir en tillfällig lagerplats tom städas den bort som efter vilket annat uttag som helst.
- Radens mottagna antal minskar och orderstatusen räknas om: en **Stängd** (eller **Mottagen**) order öppnas igen som **Delvis mottagen**, och när inget längre är mottaget blir ordern **Bekräftad** igen — eller **Skickad**, om den togs emot utan att ha bekräftats. Nästa inleverans som tar emot resten stänger den på nytt.
- På en **lego-rad** ångras samtidigt rapporteringen som inleveransen gjorde på tillverkningsordern: operationens antal dras av, materialet läggs tillbaka i lager och färdiga varor från en sista operation tas ut ur lager igen. Allt sker på en gång, eller inte alls. Är tillverkningsordern inte längre öppen (t.ex. **Stängd**) kan inleveransen inte ångras.

Knapparna **Etiketter** och **Pallkort** till höger om rubriken **Inleveranser** skriver ut inleveransetiketter och pallkort för alla inleveranser som inte är ångrade. Radens **⋯**-meny har **Skriv ut etikett** och **Skriv ut pallkort** för just den inleveransen. Etiketter och pallkort beskrivs under [Etiketter och pallkort vid inleverans](#etiketter-och-pallkort-vid-inleverans).

En ångrad inleverans ligger kvar i listan, överstruken och märkt **Ångrad** med tid och vem som ångrade. Ångra kräver samma behörighet som att ta emot leverans (Inköp) och går när ordern är **Delvis mottagen**, **Mottagen** eller **Stängd** — en stängd order öppnas igen. När allt på en rad är ångrat kan raden tas bort; de ångrade inleveranserna ligger då kvar i listan med artikeln **Borttagen rad**. Ångrade inleveranser räknas inte i artikelns **Inleveranslogg**, i lagervärderingens senaste inköpspris eller i leveransprecisionen.

Inleveranser som gjordes innan funktionen fanns (oktober 2026) finns också i listan och kan ångras. Undantaget är lego-inleveranser som gjordes innan tillverkningens rapporteringslogg fanns, eller vars avrapportering misslyckades.

### Byt leverantör

En order som ska läggas hos en annan leverantör behöver inte göras om. Knappen **Byt leverantör…** på orderkortet finns så länge ordern är **Utkast**, **Skickad** eller **Bekräftad** (och du har behörigheten Inköp) och gäller både vanliga inköpsordrar och legoinköpsordrar.

1. Välj leverantören under **Ny leverantör**. Nav visar direkt vad bytet innebär — inget sparas ännu.
2. Läs förhandsvisningen: **Valuta och kurs**, det som hämtas **Från den nya leverantören** och varje rad med nuvarande pris → nytt pris och varifrån priset kommer.
3. Spara med **Byt leverantör**.

**Priserna.** En rad där den nya leverantören har ett pris i leverantörskatalogen (artikelkortets flik **Inköp**, med staffel för radens antal) får det priset — raden är märkt *katalog*. Katalogpriset används bara när det är i orderns nya valuta. Övriga rader behåller sitt pris och är märkta **Se över priset**: *oförändrat* när valutan är densamma, *omräknat* när ordern byter valuta. En legorad läser aldrig katalogen; dess ställpris räknas om på samma sätt.

**Valutan.** Har den nya leverantören en annan valuta byter ordern valuta och får dagens kurs (samma källa som när en order skapas). Priser som inte kommer ur katalogen räknas om så att värdet i kronor är detsamma. Saknas dagens kurs visas fältet **Växelkurs** — ange kursen och välj **Förhandsvisa**. Har leverantörerna samma valuta behåller ordern sin kurs.

**Från den nya leverantören** hämtas, precis som på en ny order: **Leveransvillkor**, **Betalningsvillkor**, **Speditör**, **Frakt på vårt konto** och **Er referens** (leverantörens huvudkontakt). **Vår referens**, **Önskat leveransdatum** (på ordern och raderna), **Notering**, **Projekt**, **Leveransadress** och radernas antal och enheter ändras inte.

**Bekräftat leveransdatum tas bort**, både orderns och radernas egna — det var den gamla leverantörens löfte. Dialogen säger då *Bekräftat leveransdatum tas bort — den nya leverantören bekräftar sitt eget.* Fyll i datumet igen när den nya leverantören har bekräftat.

**Leverantörens ordernummer tas bort** av samma skäl. Dialogen säger *Leverantörens ordernummer (…) tas bort — det hör till den gamla leverantören.* I **Historik** finns det gamla numret kvar.

**En skickad eller bekräftad order går tillbaka till Utkast.** Dialogen säger *Ordern går tillbaka till Utkast. Meddela … att ordern inte gäller längre.* — Nav skickar inget till den gamla leverantören. Bekräfta och skicka sedan ordern till den nya leverantören som vanligt. Ordern behåller sitt nummer, **Rev** höjs med ett och bytet loggas i **Historik** som **Leverantör bytt**.

**När leverantören inte kan bytas.** Har något redan hänt med ordern hos den gamla leverantören visas orsaken i dialogen och **Byt leverantör** är avstängd:

- ordern har en inleverans — ångra den först (se [Ångra inleverans](#angra-inleverans)); en ångrad inleverans hindrar inte,
- ordern har en avsändning till legoleverantören — ångra avsändningen först (se [Avsändning lego](#avsandning-lego)),
- ordern är kopplad till en leverantörsfaktura, även ett utkast — ta bort kopplingen eller avbryt fakturan; en avbruten faktura hindrar inte,
- ordern hör till en avvikelse hos den nuvarande leverantören (en makulerad avvikelse hindrar inte),
- ordern är delvis mottagen, mottagen, stängd eller avbruten.

Har någon ändrat ordern, kursen eller katalogpriset efter att förhandsvisningen hämtades sparas inget: dialogen visar *Förhandsvisningen gäller inte längre — granska ändringarna igen.* tillsammans med den nya förhandsvisningen.

**Legoinköpsorder.** Tillverkningsorderns legooperation har kvar sin egen leverantör — den styr vart *kommande* legoinköp för operationen föreslås. Ändra den på tillverkningsordern om även de ska gå till den nya leverantören. En förfrågan som ordern skapades från ändras inte.

### Påminn leverantören

När leverantören inte har svarat på en inköpsorder, eller godset dröjer, skickar du en påminnelse med e-post. Det finns två sorters påminnelser:

| Påminnelse om | Gäller | Mejlet |
|---|---|---|
| **Ordererkännande** | En **Skickad** order — leverantören har inte bekräftat den | Ber leverantören bekräfta ordern och leveransdatum |
| **Leverans** | En **Skickad**, **Bekräftad** eller **Delvis mottagen** order med rader kvar att ta emot | Listar raderna som återstår med antal och leveransdatum, och märker de som är försenade |

Inköpsordern bifogas som PDF. Påminnelsen ändrar inte orderns status.

**På inköpsordern:** **Påminn leverantör…** öppnar en dialog där du väljer **Om ordererkännande** eller **Om leverans** (den som inte gäller ordern är avstängd). **Ämne** och **Meddelande** förifylls ur din e-postmall för påminnelsen, se [E-postmallar](/hjalp/komma-igang#e-postmallar), och **Mottagare** är inköpsorderns mottagare; du kan ändra allt och lägga till **Kopia**. I en påminnelse om leverans står `{rader}` kvar i meddelandet — där skriver Nav in raderna som återstår när mejlet skickas, som de står just då, till exempel *- 1002 Plåt 2 mm: 4 st, bekräftat leveransdatum 2026-12-05 (försenad)*. Tar du bort `{rader}` skickas ingen radlista. Efteråt står **Påmind 2026-12-08 · leverans** i orderns huvud, och påminnelsen syns i e-posthistoriken under fliken **Dokument** och som **Påminnelse skickad** i **Historik**.

**Flera på en gång:** i inköpsorderlistan kryssar du i ordrarna — valet står kvar när du bläddrar eller filtrerar — och väljer **Påminn om ordererkännande…** eller **Påminn om leverans…**. Dialogen visar vilka ordrar som påminns och vilka som hoppas över (till exempel en bekräftad order vid påminnelse om ordererkännande). Varje order får ett eget mejl med din e-postmall på leverantörens språk, till orderns mottagare. Är det fler påminnelser än gränsen **Varna vid fler påminnelser än** under [System → Inställningar](/hjalp/system#installningar) (förvalt 10) varnar dialogen, och knappen heter **Skicka 14 påminnelser ändå** — kontrollera urvalet innan du skickar. Påminnelserna skickas en i taget; går någon inte iväg (till exempel för att leverantören saknar e-postadress) visar dialogen vilka och varför, och de andra skickas ändå.

En påminnelse som inte gick iväg finns i [E-postloggen](/hjalp/system#e-postlogg) och kan skickas om därifrån.

### Manuell statusändring

Knappen **Ändra status manuellt** längst till höger i orderkortets knapprad låter dig sätta vilken status som helst, åt vilket håll som helst — även från Avbruten eller Stängd. Välj status i dialogen och klicka **Byt status**; en bekräftelsedialog visas eftersom ändringen hoppar över orderflödets regler. Statusbytet bokför **aldrig** lager — inleveranser som redan är bokförda ligger kvar, och inget tas emot av att sätta status Mottagen.

### Revision

Ordern har ett revisionsnummer (**Rev** i orderkortets huvud) som börjar på 1. Varje gång orderns innehåll sparas — ändringar i orderhuvudet (leveransdatum, växelkurs, referenser, anteckning, villkor) och på raderna (lägg till, ändra, ta bort) — ställs frågan **"Ska ordern få en ny revision?"**: **OK** räknar upp revisionen med 1, **Avbryt** sparar ändringen utan att revisionen ändras. Hela orderhuvudet sparas i ett svep, så frågan kommer en gång även om du ändrar flera fält samtidigt. Statusändringar, inleveranser och e-postutskick påverkar inte revisionen. Revisionen skrivs ut direkt efter ordernumret på inköpsorderns PDF (t.ex. **Inköpsorder IO-1024 / 2**), så leverantören ser vilken version av ordern de har; utskriften kan stängas av med inställningen **Visa orderns revision på dokument** (se [System](/hjalp/system)).

Sektionen **Historik** längst ner på orderkortet visar orderns egna händelser — se [Händelselogg](/hjalp/system#handelselogg).

## Ordererkännanden

Skickar leverantören ett **ordererkännande** (orderbekräftelse) som PDF eller foto läser Nav in det, föreslår vilken inköpsorder det hör till och fyller i leverantörens ordernummer och leveransdatum. Du granskar förslaget bredvid originalet och trycker **Bekräfta ordern** — först då ändras inköpsordern.

Det finns två vägar in:

- **Inköp → Ordererkännanden.** Dra och släpp filerna på uppladdningsytan eller klicka **Ladda upp filer** (PDF, JPEG eller PNG, högst 20 MB per fil och högst 20 åt gången). Nav letar upp leverantören och inköpsordern ur texten.
- **Läs in ordererkännande…** i knappraden på inköpsorderkortet (när ordern är Utkast, Skickad, Bekräftad eller Delvis mottagen). Du väljer filen och hamnar direkt på granskningen med den ordern vald. Finns samma fil redan tar Nav dig till den befintliga posten.
- **E-post.** Med en egen e-postlåda för ordererkännanden (System → Fakturaskanning, se [E-postlåda för ordererkännanden](/hjalp/system#e-postlada-for-ordererkannanden)) läses bifogade ordererkännanden in av sig själva, med källan **E-post**.

Varje fil får ett eget **OE**-nummer. Listan har flikarna **Att granska**, **Inlästa**, **Avvisade** och **Alla**, ett filter på **Källa** (**Uppladdad**, **Från inköpsordern**, **E-post**) och kolumnerna **Nr**, **Inkommen**, **Källa**, **Fil**, **Leverantör**, **Inköpsorder** (länk till ordern), **Lev. ordernr**, **Leveransdatum** och **Status** (**Ny**, **Tolkad**, **Inläst**, **Avvisad**).

### Vad som läses

Nav läser PDF:ens textlager och hittar leverantören, vårt ordernummer (t.ex. IO-1005, eller leverantörens "Er order"), leverantörens eget ordernummer, ordererkännandets datum och leveransdatumet. Står leveransen som en vecka, t.ex. "v. 49", blir datumet **fredagen** den veckan och fältet märks **Osäker — kontrollera mot originalet**. Foton och inskannade PDF utan textlager läses inte av reglerna — då visas bilden bredvid ett tomt förslag och du fyller i fälten för hand, eller trycker **Tolka med AI**.

**Tolka med AI.** När AI-tolkning är inställd för ordererkännanden (System → Fakturaskanning, **Läge för ordererkännanden**, se [AI-tolkning](/hjalp/system#ai-tolkning)) finns knappen **Tolka med AI** på granskningssidan. AI:n läser också raderna: leverantörens artikelnummer, antal, à-pris och leveransdatum per rad. Raderna kopplas till inköpsorderns rader på leverantörens artikelnummer, vårt artikelnummer eller antal och pris, och en rad som skiljer sig från ordern får **Ändra antal** / **Ändra pris** att kryssa i. Med läget **Automatiskt när reglerna inte räcker** tolkar AI:n av sig själv ett ordererkännande som är ett foto eller en inskannad PDF, eller där reglerna inte hittade inköpsordern eller leveransdatumet. Leverantören och inköpsordern matchas alltid här i Nav, och inget ändras på inköpsordern förrän du trycker **Bekräfta ordern**.

### Granska ett ordererkännande

Klicka på en post i listan. **Originalet** ligger till vänster och förslaget till höger. Fälten är:

- **Inköpsorder** — leverantörens öppna inköpsorder att välja bland, förvald till den som Nav föreslår. Byter du order visas den orderns rader. Hittades leverantören inte finns inget att välja; läs då in ordererkännandet från inköpsorderkortet i stället.
- **Leverantörens ordernummer** (högst 50 tecken) och **Bekräftat leveransdatum** — förifyllda ur ordererkännandet, annars ur ordern. Det du skriver skrivs aldrig över av **Tolka igen**.
- **Raderna** — **Artikel**, **Beställt**, **Mottaget**, **À-pris**, **Önskat** och **Bekräftat**. Ett datum du skriver på en rad gäller bara den raden; lämnar du fältet tomt följer raden ordern. När ordererkännandet har rader som hör till orderraderna visas dess antal, pris och datum bredvid (märkt **Erk.**). Skiljer sig antal eller pris kan du kryssa **Ändra antal** och **Ändra pris** per rad; omarkerat ändras inget.
- **Leverantörens pris och standardpriset** — får raden ett nytt pris (eller har den redan ordererkännandets pris) och skiljer sig det från leverantörens pris i artikelns leverantörskatalog eller från artikelns standardpris, visas en rad under orderraden. Där väljer du för varje orderrad för sig:
  - **Uppdatera leverantörens pris** skriver priset i leverantörskatalogen. Det är priset som gäller för radens antal som ändras: staffelsteget när ett steg gäller, annars grundpriset. Leverantörens pris ändras bara när katalogen har samma valuta som inköpsordern; annars, eller när leverantören inte finns i artikelns leverantörskatalog, står det varför.
  - **Uppdatera standardpris** skriver priset per grundenhet i kronor, omräknat med inköpsorderns kurs, som artikelns standardpris. Det kräver behörigheten **Artiklar** och gäller inte tillverkade artiklar, vars standardpris kommer från kalkylen.

  Inget är förvalt, och på en legorad visas inga av valen — dess pris hör till operationen.

Under förslaget kan kontrollerna som tolkningen gjorde visas, och ett fält som inte är säkert märks **Osäker — kontrollera mot originalet**. **Tolka igen** läser filen på nytt.

### Bekräfta ordern

**Bekräfta ordern** gör allt i en enda transaktion på den valda inköpsordern:

- skriver **Leverantörens ordernummer** och **Bekräftat leveransdatum** på ordern;
- sätter bekräftat datum på de rader du fyllt i, och rader utan datum får samma fyllning som vid **Bekräfta** (önskat datum blir bekräftat där inget redan är bekräftat);
- ändrar antal och pris på de rader du kryssat för — och bara då ökas ordens revision, en gång. Datum och nummer ger ingen ny revision. Antalet kan aldrig bli lägre än det som redan är mottaget;
- uppdaterar leverantörens pris och standardpriset där du kryssat för det. Båda syns sedan i artikelns prishistorik;
- sätter ordern till **Bekräftad** om rutan **Bekräfta ordern (status Bekräftad)** är ikryssad (förval). Är ordern redan Bekräftad eller Delvis mottagen behåller den sin status.

Det går alltså också på en redan bekräftad order, till exempel när leverantören skickar ett reviderat ordererkännande — de nyare datumen gäller. Kommer någon rad nu efter att det den täcker behövs, visar den inlästa posten rutan **Kommer för sent för behovet** med raderna (se [Till — vad raden täcker](#till-vad-raden-tacker)). Posten får status **Inläst** och visar vem som gjorde det och när, med länk till ordern. Ordern måste vara öppen; en stängd eller avbruten order nekas.

### Dokument på inköpsordern

Filen följer med inköpsordern: fliken **Dokument** har avsnittet **Ordererkännanden** med OE-numret (länk till granskningen), filnamnet (öppnar filen i en ny flik), datum och status.

### Avvisa, Återställ och Ta bort

**Avvisa…** flyttar ett ordererkännande som inte ska läsas in (fel mottagare, en dubblett) till **Avvisade**; du anger en **Orsak**. **Återställ** lägger tillbaka det under **Att granska**. **Ta bort** tar bort posten och filen för alltid och finns bara på avvisade ordererkännanden — ett inläst är inköpsorderns dokument.

## Inleverans

**Inköp → Inleverans** är rutinen för att rapportera mottagning av hela inköpsorder på en gång (en rad med en **tjänst** räknas upp på ordern men läggs aldrig i lager — [tjänster lagerförs inte](/hjalp/artiklar#artikeltyper)):

1. Välj order i fältet **Inköpsorder** — sök på ordernummer, leverantör, artikelnummer eller benämning (till nytta när följesedeln bara visar leverantörens artiklar, inte vårt IO-nummer); varje träffrad visar datum, status och antal restrader. Så länge ingen order är vald visas i stället tabellen **Mottagbara ordrar** under sökfältet — samtliga ordrar i status **Skickad**, **Bekräftad** eller **Delvis mottagen**, nyast först, klicka på ordernumret för att välja ("Inga ordrar väntar på inleverans." om listan är tom). Från inköpsorderkortet når du rutinen med ordern förvald via knappen **Inleveransrutinen**.
2. Välj **Lagerplats** (gäller hela rapporteringen). Väljer du en [spärrad lagerplats](/hjalp/lager#sparrade-lagerplatser) (märkt *(spärrad)*) hamnar godset i karantän och räknas inte förrän spärren släpps eller godset flyttats. **Bokför per** är förifyllt med i dag och gäller också hela rapporteringen, se nedan.
3. Radtabellen visar **Beställt** (totalt antal på raden), Enhet, **Mottaget** och **Rest** (beställt minus mottaget, det som återstår att leverera in) per rad — allt i radens enhet — och fältet **Ta emot nu** är förifyllt med restantalet — om inte rutan **Inleverans** under **Rest som förslag i antalsfältet** i [System → Inställningar](/hjalp/system#installningar) är omarkerad, då börjar fältet tomt. Justera antalen — rader som sätts till 0 eller lämnas tomma hoppas över; är alla tomma får du beskedet "Ingen rad har något antal att ta emot. Fyll i Ta emot nu." och ingenting bokförs. Antalet räknas om till grundenheten när saldot bokförs.
4. Klicka **Rapportera inleverans**. Varje rad bokförs som ett inleveranssaldo i lagret och orderstatusen uppdateras (**Delvis mottagen** tills allt är mottaget, därefter **Stängd**). Eventuella fel visas per rad.

En rad på en **serienummerstyrd** artikel (nummer vid inleverans) har fältet **Skriv eller skanna serienummer** med ett nummer per styck; alla krävs. Varje styck blir ett eget kvitto som kan ångras för sig — se [Serienummer](/hjalp/lager#serienummer). En batchstyrd rad har fältet **Utgångsdatum (valfritt)**. En rad på en **batchstyrd** artikel har även fältet **Batch** (skriv eller skanna leverantörens batchnummer; tomt blir inköpsorderns nummer) och knappen **Dela på flera batcher** för en rad som kommer i flera batcher — se [Batchnummer och spårbarhet](/hjalp/lager#batchnummer-och-sparbarhet).

Enstaka rader kan fortfarande tas emot direkt på inköpsorderkortet med **Ta emot leverans**.

### Etiketter och pallkort vid inleverans

Efter **Rapportera inleverans** visas raden **Skriv ut för det som togs emot:** med knapparna **Etiketter** och **Pallkort**. De gäller det som just togs emot, även när en annan rad gav ett fel. Knapparna försvinner när du väljer en annan order, skannar nästa leverans, rapporterar igen eller ångrar från notisen. Samma knappar finns i sektionen **Inleveranser** på inköpsorderkortets flik **Mottagning** (se [Ångra inleverans](#angra-inleverans)). Rader med en tjänst får ingen etikett.

**Etiketter** öppnar etikettdialogen med samma format som artikeletiketterna: **A4-ark (70 × 37 mm, 24 per ark)** med **Börja på etikett** eller **Etikettskrivare (100 × 50 mm)**, och **Antal per etikett**. Formatet du väljer kommer webbläsaren ihåg till nästa gång. Varje inleverans får en etikett:

- **Artikelnumret** står stort med det mottagna antalet och enheten bredvid. Under dem står benämningen.
- Under benämningen står **inköpsordern** och **leverantören**, **Mottagen** med datumet och **lagerplatsen**, och **batchen** (med utgångsdatum) eller **serienumret**.
- Artikelnumret står också som **streckkod** (Code 128) längst ner, så att etiketten kan skannas. Ett artikelnummer som inte kan bli en streckkod (å, ä, ö, eller för långt) får en QR-kod i hörnet.

En serienummerrad får en etikett per serienummer. Lagret skrivs ut framför lagerplatsen bara när **Flera lager** är påslaget.

**Pallkort** öppnar pallkortsdialogen med en ruta per inlevererad rad. Den fungerar som utleveransens: **Totalt antal**, **Antal kolli** och antal per kolli. Med flera rader hoppar **Antal kolli** 0 över raden. Pallkortet har rubriken **PALLKORT** och **INLEVERANS** och skrivs på övre halvan av arket så att det kan vikas. Det visar:

- **Artikelnummer**, **Benämning**, **Antal** och **Kolli 1 av 2**,
- **Leverantör** och **Inköpsorder**,
- **Lagerplats** och **Mottagen** (datum och tid, eller bara datumet för en inleverans per ett tidigare datum),
- **Mottagen av** och, när de finns, **Batch** och **Serienummer**.

Artikelnumret och inköpsordern får en streckkod eller QR-kod efter inställningen **Kod på pallkort** (se [Inställningar](/hjalp/system#installningar)). En serienummerinleverans hamnar på ett kort med numren i rutan **Serienummer**. En ångrad inleverans kan inte skrivas ut.

### Inleverans per ett tidigare datum

En leverans som kom men inte registrerades kan bokföras per dagen den kom. Välj den dagen i **Bokför per**. Fältet återgår till i dag när du väljer en annan order.

- **Lagret:** godset räknas in i lagervärderingen och bokslutets **Lagerförändring** per det datumet. Priset är inköpsorderns som vanligt.
- **Mottagen:** ordern räknas som mottagen det datumet i [leveransprecisionen](/hjalp/rapporter#leveransprecision), i artikelns **Inleveranslogg**, i [Fakturaunderlag](#fakturaunderlag) och i listan **Inleveranser** på ordern.

En **legorad** inlevereras alltid per i dag, eftersom inleveransen rapporterar operationen på tillverkningsordern. Har ordern legorader är **Bokför per** därför spärrat. En rad med en tjänst får datumet, men läggs inte i lager.

Datumet vägras på samma sätt som för en justering, se [Bokför per ett tidigare datum](/hjalp/lager#bokfor-per-ett-tidigare-datum).

### Skanna i inleveransen

Överst i rutinen finns skanningsfältet (**Skanna inköpsorder, artikel eller lagerplats…**) — skanna med handskanner eller med knappen **Kamera**, precis som på [Lager → Skanna](/hjalp/lager#skanna). På en telefon görs inleveransen i [mobildelen](/hjalp/mobilen#inleverans), med samma regler. Under fältet visas vad den senaste skanningen gjorde; en varning visas i rött (och telefonen vibrerar, där det går).

- **Inköpsordern** väljer ordern. Inköpsorderns PDF har ordernumret som streckkod uppe till höger (inställningen **Streckkod på inköpsorder** under [System → Inställningar](/hjalp/system#installningar), på som standard), så en utskriven order kan skannas direkt. En order som inte är **Skickad**, **Bekräftad** eller **Delvis mottagen** kan inte väljas ("IO-1006 kan inte tas emot — Utkast"). Har du redan räknat något på en annan order frågar rutinen först — **Byt order** släpper det räknade.
- **Lagerplatsens etikett** (LP-koden) väljer **Lagerplats**. En plats som inte har något saldo kan vara inaktiv — den aktiveras igen när varorna tas emot på den.
- **Artikeln** — artikelnumret eller **Streckkod (EAN)** på förpackningen — räknar en enhet på artikelns rad, i radens enhet. Den första artikelskanningen på en order nollställer de förifyllda restantalen och raden **Räknar skannade artiklar — rader med 0 tas inte emot.** visas: det är bara det du har räknat som tas emot. Antalen kan rättas för hand när som helst (Enter i fältet flyttar tillbaka markören till skanningsfältet), och **Fyll i restantal** går tillbaka till restantalen. Skannas mer än restantalet varnar rutinen ("… — mer än restantalet"); om överleveransen godtas avgör inställningen för överleverans när du rapporterar. En artikel som inte finns på ordern ("… finns inte på IO-…") eller som redan är helt mottagen räknas inte. Ligger artikeln på flera rader räknas skanningen på raden med **tidigast leveransdatum** först (radens bekräftade datum, annars orderns bekräftade, sedan det önskade; rader utan datum sist, sedan radordningen) och går vidare till nästa rad när den är fylld. Rader med en **tjänst** (till exempel frakt) räknas inte heller — de behåller sitt restantal när skanningen börjar och skrivs för hand.
- **GS1-koder** (se [Skanna](/hjalp/lager#skanna) — skannern ska skicka gruppseparatorn, **Ctrl+]** i skanningsfältet). På en batchstyrd rad räknas +1 och **Batch** och **Utgångsdatum (valfritt)** fylls i om de är tomma (det du skrivit själv står kvar). Är batchen en annan än radens läggs en ny batchdel till med 1 (**Dela på flera batcher**). På en serienummerrad läggs numret i radens lista och antalet blir antalet nummer; ett nummer som redan finns varnar och räknas inte. Skannas en serienummerrad utan nummer räknas den inte — nästa kod som inte är plats, artikel eller order tas som dess serienummer. På en ospårad rad räknas +1 som förut och kodens övriga fält ignoreras.
- **Artikel innan ordern är vald.** Skannar du en artikel utan att ha valt order letar rutinen upp de mottagbara ordrar som väntar på artikeln. Finns den bara på en order väljs ordern och skanningen räknas; finns den på flera visas de under **Ordrar som väntar på …** — klicka på ordernumret, så räknas skanningen på den ordern (**Visa alla** visar hela listan igen).

Avsluta med **Rapportera inleverans** som vanligt.

**Överleverans.** Hur mycket mer än beställt som får tas emot på en rad styrs av inställningen **Tillåten överleverans på inköpsorder (%)** under [System → Inställningar](/hjalp/system#installningar): standard är 0 (aldrig mer än beställt), ett tomt fält betyder ingen gräns. Överleveransen tas emot i samma inleverans — skriv in hela det mottagna antalet i **Ta emot nu** (eller **Antal** i dialogen). En rad som blivit fullt mottagen visas inte längre i inleveransen, och radens antal kan inte ändras till mindre än det som tagits emot. Går antalet över gränsen avvisas raden med ett felmeddelande som anger den tillåtna procentsatsen.

**Lego-rader avrapporterar operationen automatiskt — och bokför inget inleveranssaldo för raden.** När en rad som är knuten till en lego-operation (skapad från [Inköpsförslag](#lego-rader)) inlevereras rapporteras det mottagna antalet som **Antal OK** på tillverkningsorderns operation — material som är kopplat till operationen dras enligt de vanliga reglerna. Till skillnad från vanliga rader bokförs **inget** inleveranssaldo för raden: en lego-rad köper en operation på artikeln som redan tillverkas, inte gods. Är lego-operationen tillverkningsorderns **sista** operation läggs det mottagna antalet in i lager som tillverkningsorderns färdiga varor (artikeln själv, inte en inköpsrad), och ordern blir **Klar** när hela antalet kommit — se [Tillverkning](/hjalp/tillverkning#inleverans-fran-sista-operationen). Annars lagerförs det färdiga godset när en senare operation rapporteras eller ordern slutförs. Den inleverans som gör raden fullt mottagen markerar samtidigt operationen som **Klar**. Bekräftelsen visar hur många legooperationer som avrapporterades. Är tillverkningsordern redan **Klar** avrapporteras operationen som en [efterrapportering](/hjalp/tillverkning#efterrapportera-pa-en-klar-order) — inga fler färdiga varor läggs in. Kan operationen inte avrapporteras (t.ex. för att tillverkningsordern är Stängd) registreras mottagningen på ordern ändå och en varning visas på raden.

**Materialbrist på legorader.** Dras det material som hör till lego-operationen och saldot inte räcker styr inställningen **Materialbrist vid rapportering** (System → Inställningar, se [Tillverkning](/hjalp/tillverkning#materialbrist-vid-rapportering)). Med **Varning** får du frågan "Det saknas ingående delar: … Rapportera ändå?" **innan** inleveransen bokförs — svarar du nej bokförs ingenting. Med **Spärr** bokförs inleveransen ändå, men operationen avrapporteras inte och en varning visas på raden; fyll på lagret och rapportera operationen från TO-kortet.

## Avsändning lego

**Inköp → Avsändning lego** (`/inkop/avsandning`) rapporterar gods som du skickar till en legoleverantör — det som leverantören ska behandla (ytbehandla, lacka, svetsa …) innan det kommer tillbaka på [inleveransen](#inleverans). Avsändningen är en logg: den **påverkar inte lagret** och ändrar inte orderstatusen. Materialet på tillverkningsordern dras först när legoraden **inleveras**, som förut.

1. Välj order i fältet **Inköpsorder** (bara Utkast, Skickad, Bekräftad och Delvis mottagen med minst en legorad) eller klicka på ordernumret i tabellen **Inköpsordrar med legorader**. Från inköpsorderkortet når du rutinen med ordern förvald via knappen **Avsändning**, och från tillverkningsorderns operationsrad via **⋯ → Avsändning IO-…** (en post per öppen inköpsorder som köper operationen; kräver rättigheten Inköp).
2. Tabellen visar bara orderns legorader: **Artikel**, **Lego för** (tillverkningsorder, operationsnummer och benämning), med artikelns **Ytbehandling** och **Färg** i dämpad text under (bara de som är ifyllda, till exempel *Ytbehandling: Förzinkad · Färg: RAL 9010*), **Beställt**, **Skickat** (det som redan rapporterats och inte ångrats), **Att skicka** och **Kolli**. **Att skicka** är förifyllt med beställt minus skickat (aldrig under 0) och **Kolli** med 1; skriv över vad som skickas. Rader med 0 hoppas över. Skickar du mer än beställt visas en varning, men du kan ändå rapportera.
3. Skriv en valfri **Anteckning** och klicka **Rapportera avsändning**. Dialogen **Pallkort** öppnas direkt — antal kolli är förifyllt från raden, och totalen delas jämnt över kollina; ändra per kolli vid behov och klicka **Skriv ut**.

**Pallkortet till legoleverantören** skrivs på leverantörens språk. Det innehåller artikel och antal samt legoleverantören och dess adress, **Färdigt gods levereras till** (inköpsorderns [Leveransadress](#skapa)), **Ytbehandling** och **Färg**, **Inköpsorder** (kodad som streckkod), **Tillverkningsorder** (med operation) och **Skickat av**. Kortet är kompakt så att det går att vika.

Under tabellen visar loggen **Avsändningar** varje avsändning med tid, **Skickat av**, raderna (antal, enhet och kolli) och anteckning, nyast först. **Pallkort** skriver ut korten igen och **Ångra…** tar tillbaka hela avsändningen efter en bekräftelse: **Skickat** minskar med lika mycket och avsändningen visas överstruken med *Ångrad* och vem som ångrade. En ångrad avsändning har inget pallkort. Samma logg finns på inköpsorderkortets flik **Avsändning**.

## Fakturaunderlag

**Inköp → Fakturaunderlag** är arbetslistan över **inlevererade inköpsorder som väntar på en leverantörsfaktura**. Det är vyn du stämmer av inkommande leverantörsfakturor mot: varje rad är en inköpsorder som (helt eller delvis) tagits emot.

Listan visar en rad per inköpsorder med **Ordernr** (länk till orderkortet), **Leverantör**, **Mottaget** (senaste inleveransdatum), **Mottaget värde** (summan av mottaget antal × à-pris) och **Fakturastatus**. Som standard visas bara **ej fakturerade** order; filtret uppe till höger växlar mellan **Ej fakturerade**, **Fakturerade** och **Alla**, och du kan filtrera på leverantör och söka på ordernummer/leverantör.

- Är ordern ännu inte fakturerad visas knappen **Skapa faktura**, som öppnar dialogen **Ny leverantörsfaktura** förifylld på ordern — orderns rader hämtas som fakturaunderlag (mottaget antal, IO-matchade), och du fyller bara i leverantörens fakturanummer och kontrollerar beloppen (se [Leverantörsfakturor](#leverantorsfakturor) nedan).
- Är ordern redan fakturerad visas **Fakturerad** med en länk till leverantörsfakturan. En avbruten faktura räknas inte som fakturerad — ordern ligger då kvar i arbetslistan.

## Leverantörsfakturor

**Inköp → Leverantörsfakturor** är leverantörsreskontran — registret över mottagna leverantörsfakturor. Varje faktura får ett eget internt registreringsnummer i **LF**-serien, utöver leverantörens eget fakturanummer. Samma fakturanummer kan återanvändas för olika leverantörer, men inte två gånger för samma leverantör.

### Från faktura till betald

En leverantörsfaktura går igenom fyra steg, och fakturakortet visar dem överst: **Utkast → Godkänd → Betalning → Betald**. Under stegen står vad nästa steg är.

1. **Registrera** fakturan — från [Fakturainkorgen](#fakturainkorg), från [Fakturaunderlag](#fakturaunderlag) eller med **+ Ny leverantörsfaktura**. Den blir ett **Utkast**.
2. **Godkänn** den på fakturakortet. Då bokförs den och hamnar under fliken **Att betala**.
3. **Betala** den på ett av två sätt:
   - **Skapa betalfil** — Nav skriver en betalfil som du laddar upp i internetbanken, se [Betalfiler](#betalfiler). Fakturan står som **I betalfil BO-7** tills filen är exporterad, och sedan som **Skickad till banken**.
   - **Registrera betalning…** — när fakturan redan är betald i internetbanken.
4. **Betald** blir fakturan av sig själv: när betalningen registreras, eller — med en betalfil — när bankens debiteringsavi läses in under **Bankfiler** eller med **Bekräfta utförd** på betalfilen, se [Bekräfta betalningar](#bekrafta-betalningar).

### Listan och flikarna

Flikarna ovanför listan visar ett steg i taget:

| Flik | Visar |
|---|---|
| **Alla** | Alla fakturor |
| **Att godkänna** | Utkast som väntar på **Godkänn** |
| **Att betala** | Godkända fakturor med ett öppet belopp — även de som ligger i en betalfil som inte är exporterad än |
| **Väntar på banken** | Fakturor i en betalfil som är skickad till banken men inte bekräftad |
| **Betalda** | Betalda fakturor |

Under flikarna står vad du gör i fliken. Kolumnen **Status** visar var fakturan står: **Utkast**, **Att betala**, **I betalfil BO-7**, **Skickad till banken · BO-7**, **Betald** eller **Avbruten**. **Förfaller** är rött och märkt *förfallen* när datumet har passerat och fakturan inte är betald, och **Öppet** visar vad som återstår att betala (– för utkast och avbrutna fakturor). I den smala listan bredvid fakturakortet väljer du samma lägen med knapparna överst. Exporten (CSV och Excel) har kolumnerna **Betalning**, **Betalfil** och **Öppet belopp**.

### Betala från listan

Under **Att betala** har varje rad en kryssruta. När du kryssar i fakturor visas antalet och summan per valuta, och två knappar:

- **Skapa betalfil** skapar en betalfil av de valda fakturorna och öppnar den, se [Skapa betalfil](#skapa-betalfil). Det går inte med en kreditfaktura (den kvittas med **Registrera betalning…**), med en leverantör som saknar betalningsuppgifter eller innan **System → Bank** är ifyllt — texten under knapparna säger vad som hindrar.
- **Registrera betalning…** öppnar dialogen **Registrera betalning** med de valda fakturorna ikryssade, för fakturor som redan är betalda i internetbanken. En betalning gäller en leverantör och en valuta, så knappen är avstängd när du har valt fakturor från flera leverantörer eller i flera valutor. Dialogen fungerar som [Registrera betalning](#registrera-betalning) under **Betalningar**, och efteråt visar en notis betalningens UTB-nummer.

En faktura som redan ligger i en betalfil kan inte kryssas i. Samma kryssrutor och knappar finns under [Öppna poster](#oppna-poster).

### Skapa en faktura

**+ Ny leverantörsfaktura**. I huvudet anges **Leverantör**, **Leverantörens fakturanummer**, **Fakturadatum**, **Förfallodatum**, **Nettobelopp**, **Momskod**, **Momssats**, **Momsbelopp**, **Bruttobelopp** och **Notering**. Beloppen i huvudet matas in från pappersfakturan och är det som gäller — så att frakt och öresavrundning alltid stämmer.

**Momsen förifylls.** **Momskod** förifylls från leverantören: leverantörens egen **Momskod (förval)**, annars koden som härleds ur dess land, se [Land och momskod](#land-och-momskod); väljer du en annan leverantör byts koden. Koden styr **Momssats**: en svensk momskod med moms ger sin egen sats (**Moms 25 %** ger 25 %), medan omvänd moms, **Momsfri** och **Inköp varor utanför EU (importmoms separat)** — där leverantören inte debiterar någon moms — ger **0 %**, och då är **Momssats** låst (avstängd, med texten *Låst till 0 % — momskoden tar ingen debiterad moms.*) så att fakturan inte kan sparas med en moms som **Godkänn** sedan avvisar. När du fyller i **Nettobelopp** räknas **Momsbelopp** ut som nettobeloppet × **Momssats**, och **Bruttobelopp** som netto + moms; med en kod som inte tar någon moms blir **Momsbelopp** alltså 0. Skriver du själv i **Momsbelopp** eller **Bruttobelopp** rörs fältet inte längre — välj en annan **Momskod** (eller, för en svensk momskod, **Momssats**) så räknas momsen om igen. Skriver du ändå ett momsbelopp på en kod som inte tar någon visar dialogen *Momsbelopp ska vara 0 med den här momskoden — fakturan kan annars inte godkännas. Välj en svensk momskod om leverantören har debiterat moms.* Kontrollera alltid beloppen mot pappersfakturan.

Visas en varning under **Momskod** eller **Leverantör** är den bara en upplysning, aldrig ett hinder: *Leverantören har annan valuta än SEK men land Sverige — kontrollera landet på leverantörskortet.* betyder att leverantören troligen har fel **Land** (landet styr den förvalda momskoden, så en utländsk leverantör som står som **SE** får svensk moms i stället för omvänd moms).

### Leverantörsfaktura i utländsk valuta

Fakturan registreras i **leverantörens valuta** — står leverantören som EUR anger du beloppen i EUR, och fälten heter då **Nettobelopp (EUR)**, **Momsbelopp (EUR)** och **Bruttobelopp (EUR)**. Texten *Leverantören fakturerar i EUR — ange beloppen i EUR. Kursen räknar om dem till SEK, och fakturan bokförs i SEK när den godkänns.* påminner om det. För en faktura i SEK ändras ingenting.

**Kurs.** Under **Fakturadatum** visas fältet **Kurs (SEK per 1 EUR)**. Det förifylls med kursen för fakturadatumet — Riksbankens dagskurs (senaste bankdag före eller på datumet), eller en egen kurs från [Ekonomi → Valutakurser](/hjalp/ekonomi#valutakurser) — och under fältet står varifrån kursen kommer: *Riksbanken 2026-10-23. Källa: Sveriges Riksbank.*, *egen kurs i Valutakurser 2026-10-23*, *manuell* (du har skrivit kursen själv) eller *inköpsorderns kurs*. Ändrar du **Fakturadatum** hämtas kursen på nytt — men inte över en kurs du själv har skrivit i fältet — och väljer du en leverantör med annan valuta börjar fältet om för den valutan. Skriver du i fältet gäller din kurs; **Använd kursen för fakturadatumet** (visas då) tar tillbaka den uppslagna. Hittas ingen kurs visas *Ingen kurs för EUR 2026-10-24 — ange kursen själv* och du skriver den från fakturan eller bankens kurslista; är fakturan kopplad till en inköpsorder i samma valuta används i sista hand inköpsorderns växelkurs. Utan kurs vid **Skapa faktura** avvisas fakturan med samma text.

**Momslagens regel.** Mervärdesskattelagen (8 kap. 21 §) kräver att beloppet räknas om till kronor med den senaste kurs som Riksbanken eller ECB har publicerat när den beskattningsgrundande händelsen inträffar — oftast leveransen, inte alltid fakturadatumet. Kursen för fakturadatumet är förvalet; skiljer sig leveransdagen ändrar du **Kurs** (i utkast, se nedan). Kursen gäller både momsen och kostnaden.

Under beloppsfälten visas **I SEK vid godkännande: netto … kr · moms … kr · brutto … kr** — vad fakturan bokförs som, se [Bokföring av leverantörsfakturan](#bokforing-av-leverantorsfakturan). Rader som hämtas från en inköpsorder kommer med orderns à-priser — kontrollera att de är i fakturans valuta; beloppen i huvudet är det som gäller.

**Betalas till en annan leverantör.** Ibland kommer fakturan från någon annan än leverantören du beställde av, t.ex. ett factoringbolag eller ett moderbolag. Välj då leverantören du beställde av under **Leverantör** (så att dess inköpsorder går att hämta), kryssa i **Betalas till en annan leverantör** och välj leverantören fakturan ska betalas till under **Betalas till**. Fakturan registreras på den leverantören — det är den som syns i reskontran och får betalningen — medan raderna förblir matchade mot inköpsordern. På fakturakortet kan leverantören ändras under **Leverantör (betalas till)** så länge fakturan är ett **Utkast**; valutan följer då med från den nya leverantören, och bytet loggas i **Historik** som **Leverantör bytt**.

Rader kan läggas till med **Beskrivning**, **Artikel** (valfri — frakt- och avgiftsrader saknar artikel), **Antal**, **À-pris** och **Momskod** — tom betyder **Följer fakturan (…)** med fakturans kod i parentes, annars en egen momskod för just den raden (t.ex. frakt med svensk moms på en faktura i övrigt med omvänd moms). Det är huvudets **Momsbelopp** som bokförs; radens momskod styr vilket kostnadskonto och vilken omvänd moms raden får. Radens belopp räknas ut automatiskt (Antal × À-pris). Rader kan också läggas till i efterhand på fakturakortet så länge fakturan är i **Utkast**.

**Hämta underlag från inköpsorder.** När leverantören är vald visas **Hämta underlag från inköpsorder** med en lista över leverantörens inlevererade order (status Delvis mottagen, Mottagen eller Stängd). Välj en order, välj **Mottaget antal** (bara inlevererade rader, med mottaget antal) eller **Beställt antal** (alla rader, med beställt antal) och klicka **Hämta orderrader**. Raderna fylls i som en förhandsgranskning där enskilda rader kan tas bort innan du sparar, à-priset tas från orderraden, och varje rad blir automatiskt IO-matchad (se nedan). Är **Nettobelopp** tomt fylls det i från radsumman, och momsen och bruttobeloppet räknas ut därifrån som ovan. Raderna följer fakturans **Momskod**. Har leverantören inga inlevererade order visas i stället en upplysning, och du kan mata in raderna för hand som vanligt.

### Momskod och omvänd moms

Fakturans **Momskod** gäller alla rader utan egen momskod och det som blir över av **Nettobelopp** efter raderna (frakt och avgifter som bara står i huvudet). På fakturakortet ändras den i huvudet så länge fakturan är ett **Utkast**; i kolumnen **Momskod** i radlistan står radens egen kod, eller **Följer fakturan**. Efter **Godkänn** visar kortet bara koden. Bara aktiva momskoder för inköp kan väljas — svensk moms och momsfritt, inköp från EU, inköp utanför EU och omvänd betalningsskyldighet i Sverige; importmomskoderna används bara för [importmomsen](/hjalp/ekonomi#importmoms).

| Momskod | När |
|---|---|
| **Moms 25 %**, **12 %**, **6 %** | Leverantören har debiterat svensk moms — huvudets **Momsbelopp** är den moms som bokförs |
| **Momsfri** | Ingen moms |
| **Inköp varor från EU 25 %** (och 12 / 6 %), **Inköp tjänster från EU 25 %** | Köp från ett annat EU-land — leverantören debiterar ingen moms, du redovisar den själv |
| **Inköp tjänster utanför EU 25 %** | Tjänster från ett land utanför EU |
| **Inköp varor i Sverige, omvänd betalningsskyldighet**, **Inköp tjänster i Sverige, omvänd betalningsskyldighet** | Svenska leverantörer som inte debiterar moms (t.ex. byggtjänster, skrot) |
| **Inköp varor utanför EU (importmoms separat)** | Varor från ett land utanför EU — ingen moms på fakturan; importmomsen bokförs på tullbeslutet, se [Importmoms](/hjalp/ekonomi#importmoms) |

Under **Momskod** står en förklaring när koden inte tar någon debiterad moms. För **Inköp varor från EU 25 %** och de andra omvända koderna: *Leverantören debiterar ingen moms med den här momskoden — Nav beräknar momsen när fakturan godkänns och bokför den som både utgående och ingående moms.* För **Momsfri**: *Momsfritt — leverantören debiterar ingen moms på fakturan.* För **Inköp varor utanför EU (importmoms separat)** finns ingen omvänd moms — varan importeras och momsen bokförs separat — och förklaringen är i stället *Varor från ett land utanför EU: leverantören debiterar ingen svensk moms. Importmomsen redovisas separat när tullbeslutet kommer — se Bokför importmoms i Momsrapporten.* Importmomsen bokförs alltså aldrig på leverantörsfakturan utan med **Bokför importmoms** när tullbeslutet kommer, se [Importmoms](/hjalp/ekonomi#importmoms).

**Beräknad moms (omvänd).** Med en omvänd momskod är **Momsbelopp** 0 — leverantören har inte debiterat någon moms. Nav beräknar i stället momsen på underlaget och visar den i avsnittet **Beräknad moms (omvänd)** på fakturakortet, med **Momskod**, **Underlag** och **Moms** per kod och en **Summa**. Det är samma beräkning som bokförs när fakturan godkänns: momsen krediteras som utgående moms och debiteras som ingående moms (t.ex. 2614 → ruta 30 och 2645 → ruta 48), så ingen moms läggs på skulden — **Bruttobelopp** är det som ska betalas. Avsnittet visas bara när fakturan har omvända rader — alltså aldrig för **Inköp varor utanför EU (importmoms separat)**. På en faktura i utländsk valuta är **Underlag** och **Moms** i SEK: fakturans netto omräknat med kursen, eftersom momsen beräknas på beloppet i kronor.

**Varningar på kortet.** Överst på fakturakortet (utom på en makulerad faktura) visas fakturans varningar i en varningsruta. De hindrar aldrig något — **Godkänn** bokför det fakturan säger — utan pekar ut de två typiska misstagen: *Momskoden MP25 har 25 % moms men fakturan har inget momsbelopp — kontrollera momskoden (utlandsköp ska ha en omvänd kod)* (en svensk momskod med moms täcker en del av en faktura med nettobelopp, men fakturan har inget **Momsbelopp** — oftast ett utlandsköp som borde ha en omvänd kod, eller ett bortglömt belopp) och *Leverantören har annan valuta än SEK men land Sverige — kontrollera landet* (leverantörens **Land** är troligen fel).

Har fakturan ett **Momsbelopp** men en momskod som inte tar någon debiterad moms (omvänd moms, momsfritt eller import) varnar kortet — *Fakturan har momsbelopp, men momskoden … tar ingen debiterad moms (omvänd moms, momsfritt eller import). Välj en svensk momskod eller ange momsbelopp 0.* — och **Godkänn** avvisas (**"Fakturan har moms, men momskoden tar ingen debiterad moms (omvänd moms, momsfritt eller import) — välj en svensk momskod eller ange momsbelopp 0."**). Välj en svensk momskod eller sätt **Momsbelopp** till 0.

**Valuta på fakturakortet.** Raden överst visar **Kurs: 11,131 · Riksbanken 2026-10-23. Källa: Sveriges Riksbank** och, för en godkänd faktura, **Öppet belopp** i fakturans valuta med det bokförda värdet i kronor — *Öppet belopp: 1 000,00 EUR (11 131,00 kr bokfört)*. Rubrikerna i radlistan får valutan (**À-pris (EUR)**, **Belopp (EUR)**). Efter **Godkänn** visar kortet **Nettobelopp i SEK**, **Momsbelopp i SEK** och **Bruttobelopp i SEK** — leverantörsskulden som bokfördes — under beloppen i fakturans valuta. I utkast har huvudet fältet **Kurs (SEK per 1 EUR)** och, under beloppen, raden **I SEK vid godkännande**; båda visar det som sparas. Fältet visar den sparade kursen med källan under. Ändrar du **Fakturadatum** slår Nav upp kursen för det nya datumet — fältet visar den direkt och **Spara faktura** sparar den — utom när den sparade kursen är en som du själv har skrivit: den ligger kvar. Skriver du en kurs i fältet gäller den (källa *manuell*) och sparas som den är; **Använd kursen för fakturadatumet** (visas när kursen är skriven eller sparad av dig) tar tillbaka den automatiska kursen — fältet visar då kursen för fakturadatumet och **Spara faktura** sparar den. Byter du **Leverantör (betalas till)** till en med samma valuta behålls kursen, och en kurs du skrivit i samma sparning följer med. Byter du till en leverantör med annan valuta ersätts fältet **Kurs** av en notis — fakturan får den nya valutan när du sparar och kursen hämtas för fakturadatumet — och en kurs du skrivit gäller bara den gamla valutan och sparas inte; kontrollera beloppen, som då gäller den nya valutan. Ett utkast som sparades i utländsk valuta innan kurser fanns saknar bekräftad kurs: kortet varnar *Fakturan är i EUR men kursen är inte bekräftad (ett äldre utkast utan kurs), och fakturan kan inte godkännas före dess. Kursen för fakturadatumet visas i Kurs nedan — Spara faktura bekräftar den, eller skriv in en egen kurs.* Fältet **Kurs** visar då kursen för fakturadatumet (hittas ingen visas *Ingen kurs för EUR …* och du skriver kursen själv), och **Godkänn** avvisas tills kursen är sparad.

### Underlag — leverantörens faktura

Leverantörens egen faktura sparas som **underlag** på leverantörsfakturan, så att verifikationen och dess underlag finns på samma ställe. I **+ Ny leverantörsfaktura** finns fältet **Underlag — leverantörens faktura (PDF/bild)**: välj en eller flera filer (PDF, JPEG eller PNG, max 20 MB per fil) så laddas de upp när fakturan skapas. På fakturakortet finns avsnittet **Underlag** med filerna — klicka på filnamnet för att öppna fakturan — och ett filval för att ladda upp fler, t.ex. en sida som kom senare.

Underlaget är **räkenskapsinformation** och ska enligt bokföringslagen sparas i sju år. Därför gäller:

- Så länge fakturan är **Utkast** kan en fil tas bort med **Ta bort** (om fel fil valdes).
- Efter **Godkänn** — och på en avbruten faktura — kan underlag bara **läggas till**, aldrig tas bort.
- Varje uppladdning och borttagning loggas i fakturans **Historik** (**Underlag uppladdat**/**Underlag borttaget**), och för varje fil sparas en kontrollsumma (SHA-256, visas när du håller muspekaren över filnamnet) som visar att filen är oförändrad sedan uppladdningen.

Underlagen lagras i databasen och följer därmed med i varje säkerhetskopia (se [Säkerhetskopiering](/hjalp/system#sakerhetskopiering)).

### IO-matchning

En fakturarad kan kopplas till en rad på en inköpsorder. Artikeln måste vara densamma, annars nekas kopplingen. Leverantören behöver inte vara densamma — fakturan kan betalas till en annan leverantör än den du beställde av (se ovan). På fakturakortet erbjuds rader från fakturaleverantörens inköpsorder och från fakturans egen inköpsorder. Systemet visar då pris- och antalsavvikelse mot ordern/mottaget. Matchningen påverkar inte lagersaldot — lagret bokfördes redan vid inleveransen.

### Betalningsreferens

**Betalningsreferens** är antingen **OCR** (från leverantörens inbetalningskort, kontrolleras med kontrollsiffra) eller **Meddelande**. Referensen kan ändras i utkast och på godkända fakturor, men inte medan fakturan ingår i en betalfil (*Ingår i betalfil BO-7*). Utan referens skickas "Faktura {fakturanummer}". Till ett bankkonto får meddelandet vara högst 12 tecken, så där skickas bara fakturanumret.

### Statusflöde

Statusflödet är **Utkast → Godkänd → Betald**:

- **Godkänn** flyttar Utkast → Godkänd. Har du ändrat fakturahuvudet utan att spara sparar **Godkänn** det först, och knappen är spärrad medan fältet för **Lägg till rad** är ifyllt (lägg till raden eller töm fältet först). Samtidigt **bokförs** fakturan automatiskt, se [Bokföring av leverantörsfakturan](#bokforing-av-leverantorsfakturan) nedan.
- **Betald** sätts automatiskt — det finns ingen knapp för det. Så snart en registrerad betalning stänger fakturans öppna post helt (se [Leverantörsreskontra](#leverantorsreskontra) nedan) blir statusen Betald av sig själv, och en makulerad betalning som gjorde detta öppnar fakturan igen till **Godkänd**.
- **Avbryt** frågar först och går från Utkast eller Godkänd → Avbruten. Avbryts en **Godkänd** faktura bokförs samtidigt en **omföring** av attestens verifikat. En **Godkänd** faktura med registrerade betalningar kan inte avbrytas — makulera betalningarna först.

Avbruten är ett slutläge. Betald kan gå tillbaka till Godkänd (se ovan), men aldrig längre än så — det finns ingen väg tillbaka till Utkast. Huvud och rader kan bara ändras i läget **Utkast**.

| Status | Betydelse |
|---|---|
| Utkast | Registrerad; huvud och rader redigerbara |
| Godkänd | Godkänd för betalning (låst för redigering, bokförd) |
| Betald | Öppet belopp 0 — kan öppnas igen till Godkänd om betalningen makuleras |
| Avbruten | Avbruten, bara möjligt från Utkast eller Godkänd utan registrerade betalningar (slutläge) |

De fakturor som rör en viss artikel syns även i sektionen **Leverantörsfakturor** på artikelkortets Inköp-flik (se [Artiklar](/hjalp/artiklar)).

Sektionen **Historik** längst ner på fakturakortet visar fakturans egna händelser — se [Händelselogg](/hjalp/system#handelselogg).

### Kostnadsställe och projekt på fakturan

Finns det kostnadsställen eller projekt (se [Kostnadsställen och projekt](/hjalp/ekonomi#kostnadsstallen-och-projekt)) har fakturahuvudet fälten **Kostnadsställe** och **Projekt**, som gäller alla rader utan egna. Varje rad kan få egna i **Lägg till rad**. Listan **Kostnadsställe** har, när raden har en artikel, valen **Varugruppens förval** (kostnadsstället som varugruppen är inställd på, om något) och **Följer fakturan** (raden får inget eget kostnadsställe utan tar fakturans); utan artikel finns bara **Följer fakturan**. Listan **Projekt** har **Följer fakturan**, som lämnar projektet till huvudet, och kolumnen **Kostnadsställe / projekt** visar vad raden har. Förval är leverantörens **Kostnadsställe (förval)** (leverantörskortet, fliken **Villkor & frakt**), annars varugruppens, och inköpsorderns **Projekt** när underlaget hämtas från en inköpsorder. Objekten bokförs på kostnadsraden när fakturan godkänns; restraden tar alltid fakturans objekt.

### Bokföring av leverantörsfakturan

**Godkänn** bokför fakturan automatiskt — du behöver aldrig knappa in något verifikat för hand. Verifikatet hamnar i serien **L** (Leverantörsfakturor) och får beskrivningen **Leverantörsfaktura LF-… (leverantörens fakturanummer) — leverantörens namn**. Attesten och verifikatet sker i ett och samma steg: antingen blir båda av, eller ingetdera.

**Fakturadatum styr bokföringsperioden.** Verifikatet dateras med fakturans **Fakturadatum**, inte med dagens datum — det är alltså fakturadatumets period som måste vara öppen. Är perioden låst: ändra **Fakturadatum** på utkastet (huvudet är redigerbart i **Utkast**) eller lås upp perioden under **Ekonomi → Räkenskapsår**.

Konteringen utgår från **huvudets** belopp, som du matat in från pappersfakturan:

- **Leverantörsskuld** krediteras med **Bruttobelopp** (standardkonto **2440 Leverantörsskulder**).
- **Ingående moms** debiteras med **Momsbelopp** på momskodens konto för ingående moms (**2640 Ingående moms** för svensk moms, se [Momskoder](/hjalp/ekonomi#momskoder)).
- **Kostnaden** debiteras rad för rad. För svensk moms, momsfritt och *Inköp varor utanför EU* gäller: har radens artikel en varugrupp med en konteringsregel styr regeln kostnadskontot; annars används standardkontot **4010 Inköp material och varor**. Rader utan artikel (frakt, avgifter) hamnar alltid på standardkontot.
- **Omvänd moms.** För en omvänd momskod (t.ex. **Inköp varor från EU 25 %**) styr bara en konteringsregel för varugruppen och exakt den momskoden kostnadskontot; annars används momskodens eget kostnadskonto (4515 för EU-varor, 4535 för EU-tjänster, 4531 för tjänster utanför EU, 4415/4425 för omvänd betalningsskyldighet i Sverige) — aldrig "Alla momskoder"-regeln eller standardkontot, så att underlaget alltid hamnar i rätt ruta. Den beräknade momsen krediteras som utgående moms och debiteras som ingående moms (se [Momskod och omvänd moms](#momskod-och-omvand-moms)), och kostnaden är nettobeloppet — ingen moms ligger på leverantörsskulden.
- **Skillnaden mellan Nettobelopp och radernas summa** — frakt och öresavrundning som inte ligger på egna rader — bokförs på fakturans momskod (för svensk moms på standardkontot). Det blir ingen egen rad i verifikatet om beloppet hamnar på ett konto som någon av fakturans övriga rader redan bokförs på med samma kostnadsställe och projekt — då slås beloppen ihop till en rad per konto. Har fakturan inga rader alls hamnar hela nettobeloppet där.

**Faktura i utländsk valuta.** Allt i verifikatet är i SEK. Leverantörsskulden är exakt **Bruttobelopp** × kursen avrundat till ören (*Bruttobelopp i SEK* på kortet), momsen bokförs som **Momsbelopp** × kursen, varje rad som radbeloppet × kursen, och det som raderna inte förklarar — frakt och öresavrundning — tas av den sista kostnadsraden, så att verifikatet alltid går ihop. Omvänd moms beräknas på kronbeloppet (fakturans netto i SEK). Verifikatets beskrivning får valuta, belopp och kurs: **Leverantörsfaktura LF-… (leverantörens fakturanummer) — leverantörens namn, EUR 1 234,00 à 11,131000**. Leverantörsreskontran (öppet belopp, förfallolistan, betalningar) fortsätter att räknas i fakturans valuta; det bokförda värdet i kronor visas bredvid.

På fakturakortet visas **Verifikat L-…** med en länk till verifikatet (t.ex. **L-2026-12**: serie, räkenskapsår och löpnummer). Numret är en länk för den som har behörighet till [Ekonomi](/hjalp/ekonomi) (administratörer och användare vars behörighetsgrupp ger Ekonomi, se [Behörighetsgrupper](/hjalp/system#behorighetsgrupper)); för andra visas det som text. Det är attesten som ger fakturan sitt L-verifikat — betalningen bokförs separat, i sin egen serie **U**, när den registreras i [Leverantörsreskontra](#leverantorsreskontra) nedan.

**Avbryt** på en **Godkänd** faktura bokför en **omföring** av attestens verifikat — samma konton och belopp, men debet och kredit ombytta, daterad i dag och med beskrivningen **Makulering LF-… (leverantörens fakturanummer) — leverantörens namn**. Verifikat raderas aldrig, de rättas. Har verifikatet redan förts om för hand under **Ekonomi → Verifikat** (**Omför**) och den omföringen är **bokförd** sker ingen ny omföring — makuleringen går igenom ändå. Ligger den manuella omföringen kvar som **Utkast** stoppas däremot makuleringen: ett utkast är ingen rättelse i bokföringen (det går fortfarande att ta bort), så fakturan förblir **Godkänd** tills utkastet bokförs eller tas bort. Länken **Verifikat** på fakturakortet (attestens verifikat) står kvar efter **Avbryt**, även på en makulerad faktura — medvetet, så att spåret syns. Fakturor som godkändes innan automatkonteringen fanns saknar verifikat och makuleras rakt av.

**Om bokföringen inte går att genomföra stoppas åtgärden.** Fakturan behåller då sin status (**Utkast** vid Godkänn, **Godkänd** vid Avbryt) och inget nummer bränns i verifikatserien — nästa verifikat fortsätter obrutet. Det händer i dessa fall:

- **Bokföringsperioden är låst** — för fakturadatumet vid Godkänn, för dagens datum vid Avbryt. Lås upp perioden under **Ekonomi → Räkenskapsår** (**Lås upp period**, motivering krävs) och försök igen.
- **Inget räkenskapsår täcker datumet.** Lägg upp räkenskapsåret under **Ekonomi → Räkenskapsår** först — perioderna skapas automatiskt.
- **Ett konto som konteringen behöver saknas eller är inaktivt** i kontoplanen. Lägg upp eller aktivera kontot under **Ekonomi → Kontoplan** (**Förifyll BAS-urval** lägger in hela standardurvalet på en gång).
- **Huvudets belopp går inte ihop.** **Nettobelopp** + **Momsbelopp** måste vara exakt **Bruttobelopp**.
- **Fakturan har moms men momskoden tar ingen debiterad moms** — omvänd moms, momsfritt eller import. Välj en svensk momskod eller sätt **Momsbelopp** till 0.
- **Fakturan är i utländsk valuta men saknar kurs.** Gäller bara ett äldre utkast som sparades innan kurser fanns: **Godkänn** avvisas med *Fakturan är i utländsk valuta men saknar kurs — ange kursen innan fakturan godkänns.* Fältet **Kurs** i huvudet visar kursen för fakturadatumet: bekräfta den med **Spara faktura** (eller skriv en egen kurs först) och godkänn igen.
- **Fakturans bruttobelopp är noll.** Det finns ingenting att bokföra.

## Fakturainkorg

**Inköp → Fakturainkorg** tar emot leverantörsfakturor som PDF, foto eller e-post och tolkar dem till ett **förslag**. Du granskar förslaget bredvid originalet och trycker **Skapa leverantörsfaktura** — då skapas en leverantörsfaktura som **utkast**, med filen som underlag. Fakturan attesteras och bokförs sedan som vanligt (se [Leverantörsfakturor](#leverantorsfakturor)): **inget sker automatiskt**, varken attest eller bokföring.

Sidan och inställningarna kräver menyn **Inköp**; inställningarna under **System → Fakturaskanning** är bara för administratörer, se [Fakturaskanning](/hjalp/system#fakturaskanning).

### Ladda upp och fota

Överst på sidan finns uppladdningsytan. **Dra och släpp** en eller flera filer på den, eller klicka **Ladda upp filer**. Filerna ska vara PDF, JPEG eller PNG, högst 20 MB per fil och högst 20 filer åt gången. På en mobil visas också **Fota faktura**, som öppnar kameran — fota fakturan rakt uppifrån med hela sidan i bild.

Under uppladdningsytan visas resultatet: vilka filer som lästes in (med länk till posten, t.ex. **FI-12**), vilka som redan fanns i inkorgen (*finns redan i inkorgen som FI-7 (Tolkad)*) och vilka som inte kunde läsas in, med orsak (t.ex. *Filtypen stöds inte — ladda upp PDF, JPEG eller PNG*). En dubblett eller en felaktig fil stoppar inte de övriga filerna. Samma fil kan inte ligga i inkorgen två gånger; en avvisad fil räknas inte som dubblett.

Varje fil får ett eget **FI**-nummer.

### E-postlådan

Nav kan också läsa en e-postlåda och lägga fakturorna i brevens bilagor i inkorgen, se [Fakturaskanning](/hjalp/system#fakturaskanning). Posterna har då **E-post** som **Källa**, med avsändaren efter. Bilagor av typen PDF läses in; JPEG och PNG läses bara in när brevet saknar PDF, och små bilder (t.ex. signaturlogotyper) hoppas över. Andra filtyper, som XML, läses inte in, och högst 10 bilagor per brev läses in. Brevet flyttas till mappen för inlästa.

### E-faktura

Leverantörer som skickar e-faktura via Peppol hamnar i inkorgen av sig själva när **Ta emot e-faktura** är påslaget under [System → E-faktura](/hjalp/system#mottagning). Posterna har **E-faktura** som **Källa** och är redan tolkade ur e-fakturans XML — leverantör, fakturanummer, datum, belopp, betalningsreferens och rader fylls i utan att någon text behöver läsas ur en PDF. Granska och skapa leverantörsfakturan som vanligt; Nav skapar aldrig fakturan åt dig.

- **Mottagen via Peppol** visar avsändaren och när fakturan kom. En post från testmiljön märks **Testläge (sandlåda)**.
- Skickade leverantören en PDF som bilaga visas den som originalet. Annars ritar Nav en **Visningskopia av e-faktura** att granska mot, och den blir fakturans underlag. Visningskopian skriver antal, à-pris och momssats som leverantören angav dem (upp till fyra decimaler, t.ex. 25,5 %), radens rabatt och tillägg under raden och, i summeringen, fakturans **Rabatt**, **Tillägg** och **Förskott** — raderna går att räkna ihop till **Att betala**.
- **Ladda ned original (XML)** hämtar e-fakturan som den kom; bilagorna i den listas med nedladdningslänkar. XML-filen sparas som räkenskapsinformation och finns kvar även när posten är **Skapad**: leverantörsfakturan visar den under Underlag som **E-faktura (original, XML)**.
- **Tolka med AI** finns inte för e-fakturor, eftersom uppgifterna redan är exakta. **Tolka igen** finns kvar och läser XML-filen på nytt — använd den efter **Skapa leverantör** så att en ny leverantör matchas mot fakturan.
- Kommer samma faktura två gånger (samma avsändare och fakturanummer) skapas ingen ny post; det syns som **Dubblett** i mottagningsloggen.
- Bifogar leverantören samma PDF på flera e-fakturor (till exempel sina allmänna villkor som första bilaga) blir varje faktura ändå en egen post. Från den andra fakturan används Navs **Visningskopia av e-faktura** som fil, med anmärkningen att den bifogade PDF:en redan finns i inkorgen för en annan e-faktura. Finns samma PDF redan som en uppladdad eller mejlad post räknas e-fakturan som dubblett, eftersom det är samma faktura.

### Listan

Flikarna ovanför listan väljer vad som visas:

- **Att granska** — fakturor som är **Ny**, **Tolkad** eller **Osäker** (förval).
- **Skapade** — fakturor som blivit leverantörsfakturor.
- **Avvisade** — fakturor som avvisats.
- **Alla**.

Kolumnerna är **Nr**, **Inkommen**, **Källa** (**Uppladdad**, **E-post** med avsändare eller **E-faktura**), **Fil**, **Leverantör** (den tolkade), **Fakturanr**, **Att betala** och **Status**. För en **Skapad** faktura visar **Leverantör**, **Fakturanr** och **Att betala** den skapade leverantörsfakturans värden, så som de sparades. Sökfältet söker på filnamn, FI-nummer, avsändare, ämne, leverantör och fakturanummer, och filtret **Alla källor** väljer uppladdade, e-postade eller e-fakturor.

Statusen är:

- **Ny** — filen är inläst men har ännu inte tolkats.
- **Tolkad** — ett förslag finns och alla viktiga fält är säkra.
- **Osäker** — ett förslag finns, men leverantören, fakturanumret, fakturadatumet, förfallodatumet eller beloppet är inte säkert. Kontrollera dem mot originalet.
- **Skapad** — leverantörsfakturan är skapad; registreringsnumret (t.ex. **LF-31**) är en länk till den.
- **Avvisad** — fakturan är avvisad.

Aviseringen **Fakturor i inkorgen att granska** på [Aviseringar](/hjalp/aviseringar) och på Översikten räknar fakturorna under **Att granska**.

### Granska en faktura

Klicka på en post i listan. På en bred skärm ligger **Originalet** till vänster och förslaget till höger; på en mobil ligger originalet överst och kan fällas ihop med **Dölj originalet** (och fram igen med **Visa originalet**). En PDF visas i sidan, en bild kan **Förstoras** och **Förminskas**, och **Öppna i ny flik** visar filen i fullstorlek.

Förslaget har samma fält som **+ Ny leverantörsfaktura**: **Leverantör**, **Leverantörens fakturanummer**, **Fakturadatum**, **Förfallodatum**, **Betalningsreferens** (**OCR** eller **Meddelande**), **Inköpsorder**, **Momskod**, **Nettobelopp**, **Momssats**, **Momsbelopp**, **Bruttobelopp**, **Kostnadsställe** och **Projekt** (när sådana finns), **Notering** och **Rader**. Momskoden väljs som på en vanlig leverantörsfaktura, se [Momskod och omvänd moms](#momskod-och-omvand-moms); en leverantör i utländsk valuta får samma **Kurs** som där, se [Leverantörsfaktura i utländsk valuta](#leverantorsfaktura-i-utlandsk-valuta).

**Det du skriver gäller.** Ett fält du har ändrat skrivs aldrig över när du trycker **Tolka igen** eller **Tolka med AI** — den nya tolkningen fyller bara i de fält du inte rört. Skriver du i **Nettobelopp** räknas **Momsbelopp** och **Bruttobelopp** om, tills du skrivit i dem själv.

Ovanför formuläret kan en varningsruta visa:

- kontrollerna som tolkningen gjorde, t.ex. att netto + moms inte stämmer med beloppet att betala;
- *Leverantören har redan en faktura med det här fakturanumret* med länk till den, om det är en dubblett;
- **Osäker** — något viktigt fält är inte säkert tolkat;
- om AI-tolkningen misslyckades, med orsaken.

#### Osäker, AI och Inlärt

Under ett fält kan det stå var värdet kommer ifrån eller att det inte är säkert:

- **Osäker — kontrollera mot originalet** — värdet hittades men tolkningen är inte säker på det.
- **Hittades inte — fyll i för hand** — fältet gick inte att läsa ut.
- **AI** — värdet kommer från AI-tolkningen.
- **Inlärt** — värdet hittades med en etikett som Nav lärt sig av en tidigare faktura från samma leverantör. Varje gång du skapar en leverantörsfaktura från inkorgen lär sig Nav var den leverantörens fakturanummer, datum och belopp står, så nästa faktura tolkas säkrare.
- **Från inköpsorder** — värdet eller raden kommer från inköpsordern.

Meddelandena försvinner under ett fält när du själv skrivit i det.

**Reglerna och AI.** Tolkningen använder alltid reglerna först: de läser PDF:ens textlager helt lokalt. Reglerna hittar leverantören på organisationsnummer, momsnummer, bankgiro, plusgiro eller IBAN med rätt kontrollsiffra. Ett organisationsnummer med fel kontrollsiffra matchar bara en leverantör som har exakt samma nummer på kortet. Leverantören märks då **Osäker**, med en kontroll om att numret har fel kontrollsiffra. Företagets egna nummer (från [Företagsinformation](/hjalp/system#foretagsinformation)) räknas aldrig, eftersom de står på fakturan som köparens. Fakturanumret hittas efter en etikett som **Fakturanummer** eller **Fakturanr**, eller i rubriken (*Faktura 10045*). Foton och inskannade PDF utan textlager kan inte tolkas av reglerna — då visas bilden bredvid ett tomt förslag som du fyller i för hand, eller med **Tolka med AI** om den är inställd (se [Fakturaskanning](/hjalp/system#fakturaskanning)). **Tolka igen** kör reglerna på nytt; knappen visas bara för PDF:er med textlager, eftersom reglerna inte kan läsa en bild eller en inskannad PDF. Ett förslag från AI skrivs aldrig över av reglerna. **Tolka med AI** visas bara när AI-tolkning är inställd; knapparna visar **Tolkar…** medan tolkningen pågår — AI-tolkning kan ta upp till en minut, och under tiden kan du inte skapa eller avvisa fakturan.

#### Vad som skickas till AI-tjänsten

Utan en API-nyckel lämnar ingen fil Nav. Med företagets egen API-nyckel skickas **bara fakturafilen och företagets namn och organisationsnummer** till AI-tjänsten (Anthropic), och bara när AI-tolkning körs — automatiskt i läget **Automatiskt när reglerna inte räcker** (för e-post bara när avsändaren är en känd leverantör eller användare och e-postservern har verifierat avsändarens domän, så att reklam och förfalskade avsändare inte kostar pengar; högst 100 per dag), annars när du trycker **Tolka med AI**. Leverantörsregistret och inköpsordrarna skickas aldrig; leverantören och inköpsordern matchas i Nav på svaret. AI:ns svar är bara ett förslag som du granskar.

#### Leverantör som saknas

Matchar ingen leverantör fakturan visas *Ingen leverantör matchade fakturan.* och knappen **Skapa leverantör**. Den öppnar **Ny leverantör** förifylld med namn, organisationsnummer, VAT-nummer, adress och betalningsuppgifter (bankgiro, plusgiro eller IBAN) från fakturan. När du tryckt **Skapa leverantör** där kommer du tillbaka till fakturan, med den nya leverantören vald. Passar flera leverantörer visas *Flera leverantörer passar fakturan — välj rätt i listan ovan.*

#### Rader och inköpsorder

Har AI läst raderna visas de under **Rader**, annars är listan tom. Varje rad har **Beskrivning**, **Artikel**, **Antal**, **À-pris** och **Belopp**, kan tas bort med **Ta bort** och nya rader läggs till med **+ Rad**. En rad som tolkningen inte är säker på märks **Osäker**.

**Artikel** föreslås av Nav och kan bytas eller tömmas med artikelväljaren. En rad som kopplas till en rad på inköpsordern (nedan) får orderradens artikel. Övriga rader — när ingen inköpsorder matchades, eller raden inte finns på ordern — får sin artikel så här:

- leverantörens artikelnummer på fakturan finns som **Leverantörens artikelnummer** hos leverantören på en artikels flik **Inköp** (se [Artiklar](/hjalp/artiklar#inkop));
- annars står vårt eget artikelnummer i radens text. AI:n skriver det som *Ert art.nr …* när leverantören tryckt vårt nummer på fakturan.

En artikel föreslås bara när träffen pekar ut exakt en artikel; annars lämnas fältet tomt. En e-faktura som anger vårt artikelnummer på raden får den artikeln, även när inköpsordern saknar den. Artiklarna föreslås också med **Matcha mot inköpsorder** avstängd. Väljer du en annan artikel på en rad som är kopplad till en orderrad försvinner kopplingen.

Med inställningen **Matcha mot inköpsorder** föreslår Nav vilken inlevererad inköpsorder fakturan hör till (fältet **Inköpsorder**, märkt **Från inköpsorder**). Har fakturan inga rader från AI byggs raderna av inköpsordern, som med **Hämta orderrader** i **+ Ny leverantörsfaktura** — mottaget antal och inköpsorderns à-pris, märkta **Från inköpsorder**. **Hämta orderrader** med **Mottaget antal** eller **Beställt antal** ersätter raderna med ordern. Raderna kopplas till orderraderna så att pris- och antalsavvikelser visas på leverantörsfakturan, se [IO-matchning](#io-matchning). Står bara ett nummer utan inköpsorderns prefix på fakturan (t.ex. *Ordernummer 1005*) märks förslaget **Osäker** — det kan vara leverantörens eget ordernummer. Är numret på fakturan precis det som står i [Leverantörens ordernummer](#leverantorens-ordernummer) på en av leverantörens inköpsordrar, föreslås den ordern utan att märkas osäker. Byter du **Leverantör** töms **Inköpsorder**, raderna från ordern tas bort och övriga rader förlorar sin koppling till orderraderna.

#### Skapa leverantörsfaktura

**Skapa leverantörsfaktura** skapar leverantörsfakturan som utkast och öppnar den. Filen följer med som **Underlag** och ligger kvar som räkenskapsinformation; den kan inte tas bort från utkastet. Är fakturanumret redan använt för leverantören visas felet och ingenting skapas. Inkorgsposten blir **Skapad** och kan inte ändras.

#### Avvisa, Återställ och Radera

**Avvisa…** flyttar en faktura som inte ska bokföras (reklam, en dubblett, fel mottagare) till **Avvisade**; du anger en **Orsak**. En avvisad faktura visar orsaken, vem som avvisade och när. **Återställ** lägger tillbaka den under **Att granska**. **Radera** tar bort posten och filen för alltid och frågar först; bara en avvisad faktura kan raderas, och en skapad faktura sparas som underlag på leverantörsfakturan.

## Leverantörsreskontra

Leverantörsreskontran håller reda på vilka leverantörsfakturor som fortfarande har ett öppet belopp och registrerar de betalningar (utbetalningar) som stänger dem.

### Öppna poster

**Inköp → Öppna poster** listar varje godkänd leverantörsfaktura som fortfarande har ett öppet belopp: **Faktura** (registreringsnumret i LF-serien, med leverantörens eget fakturanummer under), **Leverantör**, **Förfallodatum** (rött och märkt "förfallen" när datumet har passerat), **Belopp** och **Öppet belopp** — i fakturans valuta (en EUR-faktura visar t.ex. **1 000,00 EUR** med **kurs 11,131** under). Finns en faktura i utländsk valuta på sidan visas även kolumnen **Öppet i SEK**, det öppna beloppets bokförda värde i kronor — det är den kolumnen du summerar, aldrig valutabelopp tillsammans med kronor. Filtrera på leverantör eller kryssa i **Endast förfallna**; sökfältet matchar registreringsnummer, fakturanummer och leverantörsnamn. Klicka på fakturanumret för att öppna fakturakortet. Kolumnen **Betalfil** visar vilken betalfil fakturan ingår i. Kryssrutorna och knapparna **Skapa betalfil** och **Registrera betalning…** fungerar som under fliken **Att betala**, se [Betala från listan](#betala-fran-listan).

Förfallodatumet räknas fram ur leverantörens betalningsvillkor om fältet lämnas tomt när fakturan registreras (se [Skapa en faktura](#skapa-en-faktura) ovan) — anges det för hand vinner det alltid, och ändras aldrig i efterhand av sig själv.

### Registrera betalning

**Inköp → Betalningar** listar alla registrerade betalningar (UTB-nummer, datum, leverantör, belopp i betalningens valuta, konto, verifikat och status; finns en betalning i utländsk valuta på sidan visas även **Draget i SEK**). Knappen **+ Registrera betalning** öppnar registreringsformuläret. Samma formulär öppnas som dialog med **Registrera betalning…** på fakturakortet, under fliken **Att betala** och under **Öppna poster** — då med leverantören given och fakturorna ikryssade:

1. Välj **Leverantör** — leverantörens öppna poster hämtas in i en tabell nedanför. Till skillnad från kundreskontran finns ingen OCR-sökning här: leverantörsfakturor matchas alltid manuellt mot posterna. En faktura som ligger i en betalfil är märkt **I betalfil BO-7** och kan inte kryssas i — den blir betald när banken bekräftar betalfilen.
2. Kryssa i de fakturor betalningen gäller. Varje ikryssad rad visar leverantörens **Fakturanr**, **Öppet belopp** och ett redigerbart **Belopp**, förifyllt med öppet belopp. En betalning kan inte blanda valutor: har du kryssat i en EUR-faktura är fakturor i andra valutor avstängda (*En betalning kan inte blanda valutor — välj bara fakturor i EUR*). Fältet till höger om beloppet visar direkt vad som händer:
   - **Stänger posten** — beloppet matchar öppet belopp exakt.
   - **Stänger posten · avskrivning X,XX kr** — beloppet ligger inom toleransen (se nedan) men matchar inte exakt; mellanskillnaden bokförs som öres-/kronutjämning och posten stängs ändå.
   - **Delbetalning · rest X,XX kr** — beloppet ligger utanför toleransen; posten förblir öppen med resten kvar.
   - **Beloppet överstiger öppet belopp** — beloppet är för högt även med toleransen inräknad; posten kan inte stängas med det beloppet.
   - **Beloppet måste ha samma tecken som öppet belopp** — en kreditfaktura (negativt öppet belopp) kräver ett negativt belopp och en vanlig faktura ett positivt. Förhandsvisningen säger även **Ange ett belopp** när fältet är tomt och **Ange ett belopp skilt från 0** vid 0. Står någon av de röda texterna är **Registrera betalning** inaktiv tills beloppet är rättat.

   En leverantörs kreditfaktura har ett negativt öppet belopp — beloppet på dess rad anges också negativt.
3. Hur mycket en betalning får missa öppet belopp med och ändå räknas som fullt betald ställs in under **Ekonomi → Konteringsregler** som **Betalningstolerans (kr)** — samma inställning som styr kundreskontrans betalningar. På en faktura i utländsk valuta räknas toleransen om till fakturans valuta med fakturans kurs, och texten vid raden anger valutan (**Stänger posten · avskrivning 0,44 EUR**).
4. Fyll i **Betalkonto** (förvalt till kontot under Ekonomi → Konteringsregler → **Bank/betalkonto**, samma standardvärde som kundreskontran), **Betalningsdatum** (dagens datum förvalt) och en valfri **Notering**. **Summa** räknas fram automatiskt som summan av de ikryssade radernas belopp — för en SEK-betalning är det detta belopp som bokförs mot betalkontot.
5. För en faktura i utländsk valuta, fyll i **Belopp i SEK (draget från kontot)** och eventuell **Bankavgift** — se [Utbetalning i utländsk valuta](#utbetalning-i-utlandsk-valuta).
6. Klicka **Registrera betalning**.

**Kvittning av kreditfaktura:** kryssar du i poster vars belopp tar ut varandra helt inom samma betalning — till exempel en leverantörs kreditfakturas negativa belopp mot en vanlig fakturas positiva, utan att någon av raderna hamnar inom toleransen och får en avskrivning — blir betalningens **Summa** 0 och inget verifikat bokförs, eftersom inga pengar har rört sig i banken. Det är en ren kvittning mellan leverantörens egna poster, och listan visar **—** i kolumnen **Verifikat** för en sådan betalning.

### Utbetalning i utländsk valuta

En faktura i EUR betalas i EUR: **Belopp** och **Summa** är i fakturans valuta, men banken drar kronor från betalkontot. Därför frågar formuläret även efter:

- **Belopp i SEK (draget från kontot)** — vad som faktiskt lämnade bankkontot, inklusive bankens avgift. Fältet förifylls med kursen för **Betalningsdatum** × beloppet (hjälptexten säger vilken kurs: *Förifyllt med kursen 11,20 för 2026-10-24 × 1 000,00 EUR. Källa: Sveriges Riksbank.* — källtexten står med när kursen är Riksbankens), men det är beloppet på kontoutdraget som ska gälla — **skriv av det därifrån**. Skriver du i fältet slutar Nav att räkna om det. Hittas ingen kurs lämnas fältet tomt med en upplysning. Utan belopp avvisas betalningen (*En betalning i EUR behöver beloppet i SEK som drogs från kontot.*).
- **Bankavgift** — bankens avgift i kronor, om du vet den. Avgiften ingår i beloppet som drogs från kontot och bokförs som **Bankkostnader** i stället för att hamna i kursdifferensen.

Under fälten visar formuläret vad betalningen leder till: **Avräknas mot skulden: 11 131,00 kr (bokfört värde).** och **Kursvinst 31,00 kr** eller **Kursförlust 12,50 kr** (eller **Ingen kursdifferens**). Det är samma uträkning som sparas.

**Bokföring.** Utbetalningen bokförs i serien **U**, allt i SEK: leverantörsskulden debiteras med det bokförda värdet av det som betalas (kronorna fakturan bokades till — en delbetalning tar sin andel och den sista betalningen resten, så en faktura betald i flera delar frigör exakt sin skuld), betalkontot krediteras med **Belopp i SEK**, **Bankavgift** debiteras på **Bankkostnader** och skillnaden bokförs som **Kursförlust** (mer kronor lämnade banken än skulden bokades till) eller **Kursvinst**. Standardkontona **Kursvinst**, **Kursförlust** och **Bankkostnader** ställs in under [Ekonomi → Konteringsregler](/hjalp/ekonomi#standardkonton). Verifikatets beskrivning får betalningens valuta och belopp: **Betalning UTB-… — leverantörens namn, EUR 1 000,00**.

Efter **Registrera betalning** visar sidan en notis med resultatet — *Betalning UTB-12 registrerades — Kursvinst 31,00 kr.* — och betalningskortet visar **Belopp**, **Draget från kontot**, **Bankavgift** och kursdifferensen, med fakturans kurs och **Avräknat i SEK** per rad. På fakturakortet har tabellen **Betalningar** kolumnen **Avräknat i SEK**. Att **Makulera** en betalning bokför en omföring av hela verifikatet, kursdifferensen och bankavgiften inräknade, och fakturan öppnas igen med sitt bokförda värde.

En kvittning (**Summa** 0) flyttar inga pengar och tar varken **Belopp i SEK** eller **Bankavgift** — har de kvittade fakturorna olika kurser blir det ändå en kursdifferens, och formuläret visar den. Fakturor i utländsk valuta kan också betalas med en betalfil (se [Utlandsbetalningar](#utlandsbetalningar)); då anger du **Belopp i SEK** och **Bankavgift** per post i **Bekräfta utförd** — eller så hämtas de ur bankens debiteringsavi — och utbetalningen bokförs på samma sätt som här.

Har fakturan betalningar visas de i en egen sektion **Betalningar** på fakturakortet, under raderna: **Datum**, **Betalning** (länk till betalningens UTB-nummer, en makulerad betalning märks **· Makulerad** efter numret), **Belopp**, **Avskrivning** och **Verifikat** (länk för den som har behörighet till Ekonomi, annars bara text — en ren kvittning visar **– (kvittning)** i stället). Så länge fakturan står som **Att betala** (godkänd, med ett öppet belopp och inte i en betalfil) visar kortet knappen **Registrera betalning…**, som öppnar dialogen med fakturan ikryssad.

### Makulera betalning

På betalningens detaljsida (klicka på UTB-numret i listan) finns knappen **Makulera** under **Åtgärder**, synlig så länge betalningen inte redan är makulerad. En bekräftelsedialog visas eftersom åtgärden bokför en omföring av betalningens verifikat (om den bokförde något) och öppnar de fakturor betalningen stängde igen — de får tillbaka exakt det öppna belopp de hade innan betalningen, och statusen går tillbaka till **Godkänd**. En kvittning utan eget verifikat kan makuleras precis som en betalning med bankbelopp; det finns då inget att omföra, bara fakturorna som öppnas igen. En redan makulerad betalning visar statusen **Makulerad** och kan inte makuleras igen.

## Betalfiler

En betalfil är en betalningsomgång som Nav skriver som en pain.001-fil. Filen laddas upp i internetbankens filöverföring och attesteras där. Ingenting bokförs när filen skapas, eftersom banken kan avvisa betalningar. Utbetalningarna bokförs först när banken har bekräftat dem.

Förutsättningar: **System → Bank** är ifyllt (administratör), leverantören har ett **Betalningssätt** och fakturan är **Godkänd**.

### Skapa betalfil

Under **Leverantörsfakturor → Att betala** eller **Öppna poster** kryssar du i fakturorna och klickar **Skapa betalfil**; raden ovanför tabellen visar summan av de valda posterna per valuta (t.ex. **12 000,00 kr · 3 400,00 EUR**) — kronor och andra valutor läggs aldrig ihop. En faktura som redan ingår i en betalfil kan inte kryssas i, och **Skapa betalfil** är avstängd med en förklaring när en kreditfaktura är vald (den kvittas med **Registrera betalning…**) eller en leverantör saknar betalningsuppgifter. Fakturor i utländsk valuta och leverantörer med IBAN i andra länder eller utländskt kontonummer kan väljas — se [Utlandsbetalningar](#utlandsbetalningar). Omgången får ett nummer i serien **BO-** och en post per faktura, med beloppet som är öppet (i fakturans valuta) och betalningsdagen satt till förfallodagen (eller idag om fakturan redan har förfallit). Betalfilens sida visar **Belopp** per valuta, och tabellen **Poster** har kolumnen **Typ** — **Inrikes**, **SEPA** eller **Utland**, för en annan valuta än SEK med valutan efter punkt (**Utland · USD**). En faktura i en levande omgång är *reserverad*: den kan inte registreras manuellt under **Betalningar**, inte makuleras och inte få ny betalningsreferens förrän omgången är klar.

Kolumnen **Referens** visar vad mottagaren får: fakturans **OCR**-nummer eller **Meddelande**, och för en faktura utan betalningsreferens det meddelande Nav skriver i filen (fakturanumret, kortat till bankens gräns för betalsättet). I utkastet kan du **Ändra** belopp (högst det öppna beloppet, för en delbetalning) och betalningsdag, **Ta bort** poster, **Lägg till fakturor** och **Makulera omgång**. **Lägg till fakturor** listar alla betalbara öppna poster och har fältet **Sök** (leverantör, löpnummer eller fakturanummer); det du redan markerat står kvar när du söker. Bara det du ändrar sparas: för en post vars betalningsdag redan har passerat kan du ändra beloppet och låta dagen vara (*Betalningsdagen har passerat och flyttas till idag när filen exporteras.*). Varningar som *Mottagarens namn skickas som "Svets och Montage i Exempelby AB"* visar hur banken kommer att se texten (bankernas teckenmängd saknar t.ex. `&`).

Utkastet visar också i förväg vad exporten skulle vägra: under fakturan står problemen per post i rött, och överst listas de under *Betalfilen kan inte exporteras än:*. Så länge något står där är **Exportera betalfil** avstängd. Rätta problemet på leverantörskortet, i **Företagsinformation** eller under **System → Bank** och ladda om sidan.

### Utlandsbetalningar

En betalfil kan betala utomlands, i fakturans valuta. Nav delar in varje post efter fakturans valuta och mottagarens konto:

- **Inrikes** — SEK till bankgiro, plusgiro, svenskt bankkonto eller svenskt IBAN, precis som förut.
- **SEPA** — EUR till ett IBAN i SEPA-området (EU-länderna, Island, Liechtenstein, Norge, Schweiz, Storbritannien m.fl.). Betalningen skickas som SEPA-betalning med SEPA-avgifter.
- **Utland** — allt annat: andra valutor än EUR, IBAN utanför SEPA, utländskt kontonummer och SEK till ett utländskt konto. Avgifterna följer leverantörens **Avgiftsfördelning**; kolumnen **Betalsätt** visar valet (*Delade avgifter (SHA)* eller *Vi betalar alla avgifter (OUR)*, för SEPA *SEPA-avgifter (SLEV)*) och mottagarens land och bank.

Betalningen dras alltid från företagets SEK-konto och banken växlar — Nav skickar fakturans belopp i fakturans valuta, och ingenting bokförs när filen skapas. Bankgiro, plusgiro och svenska bankkonton tar bara emot SEK: en faktura i annan valuta till en leverantör med ett sådant konto avvisas (*Bankgiro, plusgiro och svenska bankkonton tar bara emot SEK — leverantören behöver IBAN för en betalning i annan valuta*), så leverantören behöver IBAN eller utländskt kontonummer.

**Det banken kräver.** Leverantören behöver gatuadress och ort (fliken **Allmänt**), och mottagarbanken måste kunna identifieras: IBAN, och för IBAN utanför SEPA även BIC, eller ett utländskt kontonummer med BIC och/eller bank-id. Bankerna skiljer sig åt, och Nav följer varje banks regler: SEB kräver mottagarbankens BIC (*SEB kräver mottagarbankens BIC för utlandsbetalningar*), Nordea kräver bankens namn när bara bank-id anges och tar högst 105 tecken för namn, gatuadress och ort tillsammans, Swedbank tar bara bank-id av typen USA och Kanada och Handelsbanken sex av typerna (*Swedbank tar inte bank-id av typen GBDSC — ange mottagarbankens BIC*). Företaget behöver dessutom ett **IBAN** i **Företagsinformation** att betala från — alla fyra banker dras utomlands från IBAN, och Swedbank som inrikes dras från bankgiro behöver alltså ett IBAN för utlandsbetalningar (*Swedbank kräver IBAN som debiteringskonto för utlandsbetalningar — lägg in det i Företagsinformation*). Det IBAN-kontot ska vara ett svenskt konto (SE…). Nordea kräver också företagets ort i Företagsinformation (*Företagets ort saknas — Nordea kräver den för utlandsbetalningar*). Saknas IBAN varnar **System → Bank** (se [Bank](/hjalp/system#bank)); inrikes betalningar påverkas inte.

**Teckenmängd.** Utlandsbetalningar skickas utan å, ä och ö: å, ä och æ blir a, ö och ø blir o, ü blir u, ß blir ss och & blir *and* i namn, adress och meddelande. Utkastet visar vad som skickas, t.ex. *Mottagarens namn skickas som "Muller and Sohne GmbH"* för *Müller & Söhne GmbH*. Inrikes betalningar behåller sin teckenmängd.

**Rapportering till Skatteverket (KU81).** Banken rapporterar betalningar till utlandet över 150 000 kr till Skatteverket, och betalningen ska då bära leverantörens **Betalningskod (Skatteverket)**. Nav räknar värdet med dagens kurs (**Ekonomi → Valutakurser**) och skriver koden i filen när värdet **överstiger** 150 000 kr. Posten markeras i kolumnen **Typ** med *Rapporteras till Skatteverket, kod 101* och motvärdet i kronor, och exportdialogen listar de rapporterade posterna. Går det inte att hitta någon kurs för valutan visas *Kursen för EUR saknades, så betalningen rapporteras för säkerhets skull* i kolumnen **Typ** och utkastet varnar med *Kurs för EUR saknas — betalningen rapporteras till Skatteverket med betalningskod 101 för säkerhets skull (ange kursen under Ekonomi → Valutakurser)* — koden skrivs då alltid, eftersom en onödig kod är ofarlig men en saknad kod ger en rättelse till Skatteverket. Det gäller även betalningar i SEK till utländska konton.

### Exportera och ladda upp

**Exportera betalfil** kontrollerar filen mot bankens regler, arkiverar den (med kontrollsumma, som räkenskapsinformation) och laddar ner den. Betalningsdagar som har passerat flyttas till idag. Ladda upp filen i internetbanken. Filen kan laddas ner igen med **Ladda ner fil**, men den skapas aldrig om. Om banken avvisar hela filen: **Makulera omgång** och skapa en ny.

Prova den första filen i bankens testverktyg (Swedbank Validex, SEB Test Bench). Gör det även för den första utlandsbetalningen — SEPA och internationella betalningar har egna regler hos varje bank.

### Bekräfta betalningar

Banken bekräftar betalningarna i en debiteringsavi (camt.054). Under **Inköp → Bankfiler** väljer du **Läs in bankfil**. Filens sida visar vilket **Konto** avin gäller och varnar om det inte är något av företagets konton under Företagsinformation (IBAN, bankgiro eller plusgiro). Poster som hör till en betalfil och har exakt betalfilens belopp är **Matchad**, och när du läser in en ny fil bokförs de direkt: de registreras som utbetalningar (serie U) på bankens bokföringsdag, en faktura som därmed är helt betald blir **Betald**, och en notis säger hur många betalningar som bokfördes. Övriga poster — **Beloppet avviker**, **Retur**, **Okänd** — väntar på filens sida, där du kryssar i dem och trycker **Bokför valda** (eller markerar dem **Hanterad utanför Nav**). En post som inte gick att bokföra (t.ex. för att perioden är låst) visar orsaken och kan bokföras med **Bokför valda** när felet är rättat. Saknas avin används **Bekräfta utförd** på betalfilen: välj **Betalningsdag** och kryssa i de betalningar som banken har genomfört. Förvalda är de poster vars betalningsdag har kommit (alla väntande om ingen har det), och en varning visas om datumet ligger före betalningsdagen i filen för någon vald post. Poster du bockar ur väntar kvar på banken. Omgången är **Exporterad · 2 av 3 bekräftade** tills varje post är bekräftad, avvisad eller återförd. Då blir den **Bekräftad**.

**Utlandsbetalningar.** En post i utländsk valuta bokförs i SEK, så den behöver beloppet som banken drog från kontot. I **Bekräfta utförd** visar varje vald post i utländsk valuta fälten **Belopp i SEK (draget från kontot)** och **Bankavgift**. Beloppet förifylls med kursen för **Betalningsdag** × beloppet, men det är kontoutdragets belopp som ska gälla — skriv av det. Avgiften ingår i beloppet och bokförs som bankkostnad. Under fälten visar dialogen vad utbetalningen leder till: **Avräknas mot skulden: 11 131,00 kr (bokfört värde).** och **Kursvinst …** eller **Kursförlust …**, samma uträkning som vid [Utbetalning i utländsk valuta](#utbetalning-i-utlandsk-valuta). **Bekräfta utförd** är avstängd tills varje vald post i utländsk valuta har ett belopp i SEK; poster i SEK bokförs som förut.

Läser du in debiteringsavin (camt.054) sköts det av sig självt: en utlandsbetalning matchas på det belopp som skickades i fakturans valuta (avin anger det som ursprungligt belopp), och bokförs med postens belopp i SEK och, när banken anger dem, bankens avgifter. På filens sida visar kolumnen **Belopp** det utländska beloppet med **… kr från kontot**, **Bankens kurs** och **varav avgifter**, och under **Läge** står vad som bokförs (*Bokförs med 11 131,00 kr draget från kontot, varav bankavgift 95,00 kr.*). Nordea anger inga avgifter i avin — då hamnar avgiften i kursdifferensen (*Banken anger ingen avgift — en eventuell avgift hamnar i kursdifferensen.*). Anger avin inget belopp i fakturans valuta blir läget **Beloppet avviker**; bekräfta då för hand med **Bekräfta utförd** på betalfilen. En separat avgiftspost från banken matchas inte utan visas som **Okänd** och kan markeras **Hanterad utanför Nav**.

**Betalning i SEK till utlandet.** En post i kronor till ett utländskt konto (betalningstyp SEPA eller Internationell) där banken har dragit sin avgift tillsammans med betalningen känns också igen: är avins belopp exakt betalfilens belopp plus de avgifter avin anger som inräknade, blir läget **Matchad** och under **Läge** står *Bokförs med 10 050,00 kr draget från kontot, varav bankavgift 50,00 kr.* Utbetalningen stänger fakturan med sitt eget belopp, och avgiften bokförs som bankkostnad (**Bankkostnader**, förval 6570) i samma verifikat. Förklarar avgifterna inte hela skillnaden — eller anger avin inga — blir läget **Beloppet avviker** som förut, och en inrikes betalning måste alltid ha exakt betalfilens belopp. Kommer en sådan betalning i retur med ett annat belopp än det som drogs från kontot bokförs returen inte automatiskt; makulera utbetalningen för hand under **Betalningar**.

En returnerad utlandsbetalning makulerar utbetalningen med en omföring av dess belopp i SEK, och det går bara om banken återförde exakt samma belopp i SEK som den drog. Annars bokförs ingenting (*Returen gäller ett annat belopp i kronor än utbetalningen tog från kontot. Makulera utbetalningen manuellt under Betalningar och bokför skillnaden för hand.*).

Lägen i bankfilen: **Beloppet avviker** (bankens belopp skiljer sig från betalfilens — kontrollera i internetbanken och bekräfta manuellt; gäller det en retur bokförs ingenting automatiskt, utan du makulerar utbetalningen för hand under **Betalningar** om det behövs), **Redan bekräftad** (omgångsposten är redan bekräftad för hand — raden visar utbetalningens UTB-nummer, och du markerar bankfilsposten med **Hanterad utanför Nav** så att den räknas som hanterad), **Okänd** (t.ex. kortköp) och **Hanterad utanför Nav**. **Ångra** tar tillbaka markeringen.

Läser du in en fil som redan är inläst visas *Filen är redan inläst* med länk till den befintliga filen, och poster som fanns i en tidigare fil hoppas över med besked om vilken fil de kom från och filens egna varningar. Misslyckas en enskild post (t.ex. för att bokföringsperioden är låst) visas orsaken per post, och övriga bokförs ändå; felet står kvar tills posten byter läge (bokförs, markeras **Hanterad utanför Nav** eller bekräftas för hand). Ett oväntat fel visas som *Ett oväntat fel inträffade — se serverns logg.* — detsamma gäller raderna i **Bekräfta utförd**. Både en bokförd utbetalning och betalfilens post får varsin rad i [Händelseloggen](/hjalp/system#handelselogg), även när bankfilen bokför dem.

### Avvisade och returnerade betalningar

**Markera som avvisad** används när internetbanken visar att en betalning inte gick iväg. Fakturan blir fri igen och kan läggas i en ny betalfil. Returnerar banken en utförd betalning (t.ex. *AC01* fel kontonummer) visas den som **Retur** i nästa bankfil. **Bokför valda** makulerar utbetalningen med en omföring på returdagen, och fakturan blir en öppen post igen (*Återförd*). Att makulera en utbetalning från en betalfil för hand under **Betalningar** ger samma resultat, och betalfilens historik får raden **Post returnerad** även då.

## Skicka dokument via e-post

Förfrågnings- och inköpsorderkorten har en sektion **E-post** längst ner (kräver att SMTP är konfigurerat under [System → Inställningar](/hjalp/system)):

- **Skicka via e-post** öppnar en dialog med **Mottagare**, **Kopia**, **Ämne** och **Meddelande** — alla redigerbara. Ämne och meddelande kommer från din e-postmall, se [E-postmallar](/hjalp/komma-igang#e-postmallar). **Mottagare** är förifylld: för en inköpsorder med leverantörens **E-post för inköpsorder** när den är ifylld, annars — och alltid för en förfrågan — med huvudkontaktens e-post; saknas den används en eventuell e-postadress från leverantörsimporten eller en äldre registrering.
- Under **Kopia** kryssar du i de av leverantörens kontakter (fliken **Kontakter**) som också ska få mejlet — till exempel säljaren — och kan skriva fler adresser i fältet **Fler adresser, åtskilda med kommatecken**. Högst 10 adresser. Kopian skickas som kopia (Cc), visas efter mottagaren i utskickshistoriken — "(kopia: …)" — och följer med när ett misslyckat utskick skickas om.
- Dokumentet bifogas som PDF med företagsuppgifter och logotyp från [Företagsinformation](/hjalp/system).
- Har någon av orderns artiklar uppladdade ritningar visas kryssrutan **Bifoga ritningar (N filer)**, ikryssad från början — bocka ur den för att bara skicka dokumentet. Ritningarna bifogas som egna filer med sina originalnamn (se fliken Filer i [Artiklar](/hjalp/artiklar)). Legorader — på både inköpsorder och förfrågan — bifogar sina ritningar **alltid**, oavsett kryssrutan: artikelns filer eller operationens egen uppladdade ritning, enligt operationens val **Använd artikelns ritningar** (se [Legorader på förfrågan](#legorader-pa-forfragan) ovan). Kryssrutan **Bifoga ritningar** styr bara de övriga raderna.
- Statuskoppling: en förfrågan i **Utkast** blir **Skickad** — men bara om utskicket lyckas. En inköpsorder i **Utkast** blir **Skickad**, också bara om utskicket lyckas, men aldrig **Bekräftad** — det blir den först när du klickar **Bekräfta**. Från senare statusar skickas mejlet om utan att statusen ändras. Beställda/avbrutna förfrågningar samt stängda/avbrutna ordrar kan inte mejlas.
- **Ladda ner PDF** hämtar samma dokument utan att skicka något.
- Kortets utskickshistorik visas under knapparna; hela loggen finns i [System → E-postlogg](/hjalp/system), där misslyckade utskick kan skickas om.
