# Mobilen

En telefon och en surfplatta visar inte hela Nav i liten skala. De får **mobildelen**, med de rutiner man behöver ute i lagret, i verkstaden och hos kunden: inleverans, utleverans, inköpsorder, kundorder, artikel och saldo, flytt mellan lagerplatser, stämpling på arbeten och rapportering av tid och antal. Allt annat görs på datorn.

Mobildelen är en del av Nav, ingen egen app. Den har samma inloggning, samma behörigheter och samma version som resten av Nav, och allt du gör där syns direkt på datorn. Den når servern på samma sätt som datorn gör, via företagets nätverk eller en VPN.

## Så öppnas mobildelen

Logga in på Nav i telefonens eller surfplattans webbläsare som vanligt. En telefon och en surfplatta hamnar då alltid i mobildelen, och en länk till en order eller en artikel, till exempel i ett e-postmeddelande, öppnar samma order eller artikel i mobildelen. En dator visar alltid hela Nav, och det gör också en surfplatta med styrplatta eller mus.

Lägg gärna Nav på hemskärmen, så öppnas det som en app utan adressfält. På iPhone och iPad väljer du **Dela** och **Lägg till på hemskärmen** i Safari, på Android **Installera app** eller **Lägg till på startskärmen** i webbläsarens meny.

Rutinerna visas efter din [behörighetsgrupp](/hjalp/system#behorighetsgrupper). Den som har **Inköp** ser inleveransen och inköpsordrarna, den som har **Försäljning** utleveransen och kundordrarna, och så vidare. Ger gruppen ingen rutin står det "Din behörighetsgrupp ger inga rutiner i mobildelen." på startskärmen.

## Startskärmen

Överst står dagens datum med veckonummer. Under det finns **Skanna eller sök**, rutan **I dag** och rutinerna.

- **Skanna eller sök** tar emot en handskanner, telefonens kamera (**Kamera**) eller en kod du skriver. Nav slår upp koden som på [Lager → Skanna](/hjalp/lager#skanna) och öppnar rätt skärm: en inköpsorder, en kundorder, en tillverkningsorder, en artikel eller en lagerplats. Ett batch- eller serienummer öppnar sin artikel. Passar koden flera saker visas de i en lista.
- **I dag** visar **Inleveranser som väntas** (inköpsordrar med leveransdatum i dag eller tidigare som inte är helt mottagna), **Kundorder att leverera** (kundordrar med leveransdatum i dag eller tidigare och rader kvar) och **Sena inköpsorder**. Varje rad öppnar sin lista.
- Under **Rutiner** finns en ruta per rutin du har behörighet till.

Knappen med dina initialer uppe till höger har **Mina inställningar**, **Hjälp**, **Öppna hela Nav** (se nedan) och **Logga ut**. **Mina inställningar** i mobildelen har **Tema** och **Byt lösenord**. E-postmallar och e-postsignatur ändrar du under Mina inställningar på datorn. **Hjälp** visar manualen i mobildelen.

## På surfplattan

På en surfplatta använder mobildelen bredden. Rutinerna står i fler kolumner, och i **Inleverans**, **Utleverans**, **Inköpsorder**, **Kundorder** och **Artikel och saldo** står listan kvar till vänster medan ordern eller artikeln du valt visas till höger. Den öppna ordern är markerad i listan, och listan uppdateras när du har bokat eller ändrat något. Vänd surfplattan på högkant eller tvären, båda fungerar.

[Stämpelterminalen](/hjalp/terminal) går alltid att öppna på en surfplatta, med närvaro och allt, och startskärmen har rutan **Stämpelterminal** i stället för [Stämpla](#stampla). Ett verkstadskonto som bara har stämpelterminalen hamnar direkt i terminalen när det loggar in på en surfplatta.

## Öppna hela Nav på telefonen eller surfplattan

Bara mobildelen går att öppna, om inte en administratör har kryssat i **Får öppna hela Nav på telefonen** eller **Får öppna hela Nav på surfplattan** på ditt konto under [System → Användare](/hjalp/system#anvandare). Med rutan för enheten ikryssad finns knappen **Öppna hela Nav** längst ner på startskärmen och i kontomenyn. Den öppnar resten av Nav tills du stänger webbläsaren eller appen. **Mobilvyn** i användarmenyn tar dig tillbaka till mobildelen.

[Stämpelterminalen](/hjalp/terminal) går aldrig att öppna på en telefon, inte ens med **Får öppna hela Nav på telefonen**. Närvaro stämplas på terminalen i verkstaden. Adressen till terminalen öppnar i stället [Stämpla](#stampla), där du stämplar in och ut på arbeten.

## Inleverans

**Inleverans** listar ordrarna som väntar under rubriken **Väntas in**: inköpsordrar som är **Skickad**, **Bekräftad** eller **Delvis mottagen**. Välj **I dag** (leveransdatum i dag eller tidigare), **Veckan** (till och med söndag) eller **Alla**, där även ordrar utan datum finns med. Varje kort visar ordernummer, status, leverantör, nästa leveransdatum med (bekräftat), (önskat) eller (delvis bekräftat), och hur många rader som är kvar. En sen order är märkt **Sen**.

Skanna en inköpsorder i fältet överst för att öppna den. Skannar du en artikel letar Nav upp ordrarna som väntar på den: finns den bara på en order öppnas ordern och skanningen räknas där, annars visas de under **Ordrar som väntar på …**.

På ordern fungerar inleveransen som [Inköp → Inleverans](/hjalp/inkop#inleverans) på datorn, med samma regler:

- **Lagerplats** och **Bokför per** gäller hela inleveransen. En skannad lagerplatsetikett väljer lagerplatsen.
- Varje rad visar **Beställt**, **Mottaget** och **Rest**. Antalet i **Ta emot nu** ändrar du med **−** och **+** eller skriver in.
- En skannad artikel räknar en enhet på sin rad, och första skanningen nollställer de förifyllda restantalen. **Fyll i restantal** går tillbaka till dem.
- En batchstyrd rad har **Batch**, **Utgångsdatum (valfritt)** och **Dela på flera batcher**. En serienummerrad har **Serienummer**.
- Avsluta med **Rapportera inleverans**.

Efter rapporteringen visar kortet **Inlevererat** det som togs emot, med **Etiketter**, **Pallkort** och **Ångra**. **Nästa inleverans** går tillbaka till listan, och **Ta emot mer** visas när rader har rest kvar.

## Utleverans

**Utleverans** listar kundordrarna att leverera under **Att leverera**: ordrar som är **Bekräftad** eller **I produktion** och har rader kvar. **I dag**, **Veckan** och **Alla** fungerar som i inleveransen. Skanna en kundorder för att öppna den.

På ordern fungerar utleveransen som [Försäljning → Utleverans](/hjalp/forsaljning#utleverans) på datorn:

- **Lagerplats** överst gäller alla rader med **Som ovan**. **Automatiskt** tar från artikelns lagerplats och sedan från andra platser med saldo.
- Varje rad visar **Beställt**, **Levererat**, **Rest** och **I lager**, och har sin egen **Lagerplats**, **Batch** och **Serienummer** när artikeln kräver det.
- Antalet i **Leverera nu** ändrar du med **−** och **+**, eller räknar genom att skanna artiklarna. **Fyll i restantal** går tillbaka till restantalen.
- Räcker inte saldot frågar Nav innan något levereras, och **Leverera ändå** levererar ändå.
- Avsluta med **Leverera**.

Efter leveransen visas följesedeln med **Följesedel … (PDF)**, **Pallkort (PDF)** och **Ångra…**. **Nästa utleverans** går tillbaka till listan, och **Leverera mer på ordern** visas när rader har rest kvar. Frakt bokas på datorn.

## Inköpsorder

**Inköpsorder** listar ordrarna med sökning och valen **Öppna**, **Sena** och **Alla**. Varje kort visar status, leverantör, nästa leveransdatum och om leverantören har bekräftat (**Ja**, **Delvis** eller **Nej**). **Visa fler** hämtar fler ordrar.

**+ Ny inköpsorder** skapar en order. Välj **Leverantör**, och fyll i **Önskat leveransdatum (valfritt)**, **Er referens** och **Vår referens** om du vill. Tryck sedan **Skapa inköpsorder**. Ordern skapas som **Utkast** med leverantörens förval, som på datorn, och öppnas så att du kan lägga till rader.

Ordern visar huvudet, **Ring** och **E-post** till leverantören, och raderna med **Beställt**, **Mottaget**, **Kvar**, leveransdatum, à-pris och belopp:

- **Ändra** uppe till höger ändrar önskat och bekräftat leveransdatum, leverantörens ordernummer, er och vår referens och anteckningen. Villkor, växelkurs, projekt, frakt och leveransadress ändras på datorn.
- **+ Ny rad** lägger till en artikel med antal, à-pris och leveransdatum. Priset fylls i från leverantörens prislista, men det du själv skriver gäller.
- **Ändra** på en rad ändrar antal, pris och datum, och **Ta bort** tar bort en rad som inget har tagits emot på.
- Knapparna längst ner följer statusen: **Skicka via e-post** och **Bekräfta** på ett utkast, **Ta emot** (öppnar inleveransen) när ordern kan tas emot, **Stäng order** och **Avbryt order** när det går.
- Som på datorn frågar Nav om ordern ska få en ny revision när raderna ändras.

## Kundorder

**Kundorder** listar ordrarna med sökning och valen **Öppna** och **Alla**. Ordern visar kund, status, leveransdatum och **Er referens**, med **Ring** och **E-post** till kundens kontakt. Under **Leveransadress** (eller **Kundens adress** när ordern saknar leveransadress) öppnar **Kartor** adressen i telefonens kartapp. Raderna visar antal, levererat och kvar, och tillverkningsordern med dess status när raden har en. Under **Tillverkningsordrar** öppnar du radernas tillverkningsordrar. Priser visas inte.

**Leverera** öppnar utleveransen för ordern när den kan levereras.

## Tillverkningsorder

**Tillverkningsorder** listar ordrarna med sökning och valen **Öppna** och **Alla**. **Öppna** är det som ska tillverkas, med tidigast färdigdatum först. Varje order visar artikel, antal, färdigdatum och kundorder. Den har också sin status och markeringarna **Sen**, **Halvfabrikat sent**, **Material saknas** och **Material sent**, som på datorn.

Ordern visar:

- **Antal**, **Inlevererat**, **Färdigdatum**, **Planerad** (de planerade dagarna) och hur många operationer som är klara. Den visar också artikeln och kundordern.
- **Operationer**, var och en med resurs, planerad dag och **OK** och **Kasserat** av orderns antal. En operation är märkt **Klar**, **Påbörjad** eller **Väntar**. En legooperation visar leverantören och inköpsordern.
- **Material** med planerat och förbrukat antal och operationen som drar materialet. Den visar också vad som täcker materialet: lager eller en inköps- eller tillverkningsorder med datum. Täcks det inte står det **Saknas**.
- **Ritningar**, alltså ritningarna och filerna som ordern byggs efter. Har en ny revision kommit sedan ordern frisläpptes står det här. Du uppdaterar ordern till den nya revisionen på datorn.

**Rapportera** öppnar Rapportera för ordern. Trycker du på en operation öppnas rapporteringen för just den operationen. **Stämpla** öppnar Stämpla in på arbete med orderns operationer, och **Visa alla** visar resten. Knapparna visas när ordern är frisläppt eller pågår och har en operation kvar som inte är lego. På en surfplatta stämplar du på stämpelterminalen. Priser visas inte. Status, material och färdigdatum ändrar du på datorn.

## Artikel och saldo

Skanna en artikel (artikelnummer, streckkod, batch- eller serienummer) eller sök den. Artikeln visar:

- **I lager**, **Disponibelt** (i lager minus öppna behov) och **Inkommande**, som i artikelregistret på datorn.
- **Per lagerplats** med saldot på varje plats. En spärrad plats är märkt **Spärrad**.
- **På väg in och ut**: inköpsordrar och tillverkningsordrar som kommer in, och kundordrar och material som går ut.

**Flytta** flyttar artikeln mellan lagerplatser, **Ritning** öppnar artikelns ritning när den har en, och **Etikett** skriver ut artikeletiketten.

En skannad lagerplatsetikett öppnar lagerplatsen med artiklarna som står där. **Flytta härifrån** börjar en flytt från platsen.

## Flytta

**Flytta** flyttar en artikel mellan två lagerplatser, som [lagerflytten](/hjalp/lager#lagerflytt) på datorn. Välj eller skanna artikeln. Den första lagerplatsetiketten du skannar blir **Från** och nästa blir **Till**, och du kan också välja dem i listorna. **Antal** börjar på hela saldot på platsen, och **Allt, N st** går tillbaka dit. Batch och serienummer väljs när artikeln kräver det. Tryck **Flytta N st**.

## Stämpla

**Stämpla** är stämpelterminalens arbeten på telefonen: du stämplar in på operationer och ut från dem, med samma regler som på [stämpelterminalen](/hjalp/terminal). Närvaron stämplar du däremot alltid på terminalen i verkstaden. Rutan syns för den som får öppna stämpelterminalen.

1. Ange ditt **Anställningsnummer** och tryck **Fortsätt**. Telefonen kommer ihåg numret till nästa gång. Med **Kräv kod i stämpelterminalen** påslaget anger du din kod, samma kod som på terminalen. Har du ingen kod ännu väljer du en här.
2. Är du instämplad som närvarande står **Närvarande sedan** med klockslaget, och under det dina pågående arbeten.
3. Är du inte instämplad som närvarande visas en varning i stället, och du kan inte stämpla arbeten förrän du har stämplat in närvaron på terminalen. Tryck **Uppdatera** när du har gjort det. Har du glömt att stämpla ut en tidigare dag rättar du det också på terminalen först.

**Stämpla in på arbete** öppnar listan med operationer. Den visar dina resurser (**Mina resurser**) när du har förvalda resurser på personalkortet, annars alla. Kommer du från en [tillverkningsorder](#tillverkningsorder) visas bara den orderns operationer, på alla resurser, tills du trycker **Visa alla**. Sök, skanna TO-numret eller byt resurs, markera operationen och tryck **Starta**. Med **Tillåt flera samtidiga stämplingar** kan du markera flera på en gång, och med **Dela tid i ställ och produktion** startar du med **Starta ställ** eller **Starta produktion**.

Tryck på ett pågående arbete för att stämpla ut. Fyll i **Antal OK**, **Kasserat** (med orsak) och **Operationen är klar** som på terminalen och tryck **Stämpla ut**. Har du rapporterat antal finns **Pallkort** i beskedet efteråt. En ställtid avslutas med **Ställ klart — fortsätt med produktion**.

Går du hem på terminalen medan telefonen står öppen vägrar Nav nästa instämpling från telefonen och visar varningen. **Byt** uppe till höger byter anställd.

Utskrift av arbetsorder och ritning vid instämpling, meddelanden till den anställde och ATF finns bara på terminalen.

## Rapportera

**Rapportera** rapporterar tid och antal på en operation i efterhand, som [Tillverkning → Rapportera](/hjalp/tillverkning#rapportera) på datorn. Det är ingen stämpling: närvaron stämplas på [stämpelterminalen](/hjalp/terminal) och arbeten under [Stämpla](#stampla).

Listan visar operationerna som går att rapportera. Sök, skanna TO-numret eller välj resurs. En skannad tillverkningsorder med bara en operation öppnas direkt. På operationen fyller du i **Anställd**, **Datum**, **Tid (tt:mm)**, **Antal OK**, **Kasserat** och **Operationen är klar**. Tid och antal är förifyllda som på datorn. Tryck **Rapportera**. Administratörer och arbetsledare har **Ångra** i beskedet efteråt.
