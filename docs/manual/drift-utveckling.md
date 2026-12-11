# Drift & utveckling

Det här kapitlet riktar sig till den som driftar eller utvecklar Nav|ERP — inte till den dagliga användaren. Fullständig teknisk dokumentation finns i projektets `README.md` och `docs/architecture.md`.

## Projektstruktur

Systemet är ett monorepo med tre delar:

- `apps/api` — REST-API:t (Fastify), en modul per område med `routes/`, `service/` och `repository/`.
- `apps/web` — webbgränssnittet (Next.js).
- `packages/db` och `packages/shared` — databasschema med migrationer (Drizzle) respektive delade typer och valideringsscheman.

Källan till sanning för databasschemat är migrationerna i `packages/db/drizzle/` — schemat ändras aldrig manuellt i databasen.

## Den här manualen

Manualen ligger som markdown i `docs/manual/` (svenska, ett kapitel per fil) och versionshanteras med koden. Den renderas i appen under **Hjälp** (`/hjalp`), och hjälpknapparna (**?**) på rutinsidorna länkar till respektive avsnitt. När en rutin eller inställning ändras uppdateras motsvarande kapitel i samma commit som funktionen.

## Installera på en server

På en server med **Ubuntu** eller **Debian** (x86 eller 64-bitars ARM) installeras Nav med ett enda kommando:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh | sudo bash
```

Vill du läsa skriptet först laddar du ner det, läser det och kör det sedan med `sudo bash installera.sh`.

Skriptet frågar bara efter adressen som användarna ska öppna Nav på — förvalet är serverns adress i nätverket — och gör sedan resten:

1. Kontrollerar servern: operativsystem, minne (minst 1 GB fritt, gärna 2 GB), disk och att porten är ledig (3000, annars föreslås en annan).
2. Installerar Docker från Dockers eget paketförråd om det saknas.
3. Skapar servicekontot `naverp`, som äger programmet, inställningarna och säkerhetskopiorna.
4. Hämtar den senaste versionen av Nav till `/home/naverp/Nav-ERP`.
5. Skriver inställningsfilen `.env` med nya slumpade lösenord och nycklar — inget behöver redigeras.
6. Hämtar det färdigbyggda programmet (omkring 1 GB) och startar Nav. Den första starten skapar databasen och tar några minuter.
7. Lägger upp en säkerhetskopia av databasen varje natt kl. 02.30 och installerar kommandot `nav`.

När skriptet är klart visar det adressen, **engångskoden** för den första användaren och **krypteringsnyckeln** (`SECRETS_KEY`). Spara nyckeln i en lösenordshanterare utanför servern: den låser upp API-nycklar och lösenord som sparas i Nav, och en återställning på en ny server behöver den. Öppna sedan adressen, skapa den första användaren med engångskoden och följ **Kom igång** på Översikten.

Nav installeras för det lokala nätverket, över vanlig HTTP. Skriptet öppnar ingenting mot internet. Har servern en publik adress varnar skriptet och frågar innan det fortsätter. Fjärråtkomst ordnas hellre med ett privat nät, se guiderna på [naverp.se/guider](https://naverp.se/guider/). Bokföringslagen kräver dessutom en säkerhetskopia på en annan plats än servern, se [Krypterad extern backup](#krypterad-extern-backup-bokforingslagen).

Skriptet går att köra igen: finns Nav redan installerat ändras ingenting, och skriptet hänvisar till `sudo nav uppdatera`. Allt som händer skrivs i `/var/log/nav-installera.log`. Andra system och en installation för hand beskrivs i README:n under *Driftsätta på en annan server*.

Databasen och API:t lyssnar bara på serverns egen adress, normalt på port 5432 och 4000. Är någon av dem upptagen, till exempel av en annan PostgreSQL, väljer skriptet nästa lediga och skriver den i `.env` (`POSTGRES_PORT`, `API_PORT`).

## Installera på en Mac

På en Mac med Apple-processor eller Intel installeras Nav med ett kommando i **Terminal**. Kör det som det konto Nav ska höra till, utan `sudo`:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-mac.sh | bash
```

Nav körs i **Docker Desktop**. Saknas det erbjuder skriptet att hämta och installera det från docker.com. Docker Desktop är gratis för privatpersoner, utbildning och företag med färre än 250 anställda och under 10 miljoner USD i årsomsättning; svarar du ja godkänner du Dockers villkor, och installationen frågar efter lösenordet till ditt konto på Macen. Startar Docker Desktop med ett välkomstfönster kan du hoppa över inloggningen — Nav behöver inget Docker-konto.

Skriptet gör sedan samma sak som på en server: kontrollerar Macen och portarna, hämtar den senaste versionen till `~/Nav-ERP` (en annan mapp med `--katalog`), skriver `.env`, hämtar det färdigbyggda programmet och startar Nav. Därefter:

- **Start vid inloggning:** Docker Desktop, och med det Nav, startar när du loggar in på Macen.
- **Säkerhetskopia:** databasen säkerhetskopieras varje natt kl. 02.30 till `~/backups/nav-erp`. Sov Macen då görs kopian när den vaknar.
- **Vaken på ström:** skriptet frågar om Macen ska hållas vaken när den är ansluten till ström (skärmen släcks ändå) och starta igen efter ett strömavbrott. En Mac som sover svarar inte.
- **Kommandot `nav`** körs utan `sudo` på en Mac: `nav status`, `nav uppdatera` och de andra i tabellen nedan.

Till sist visar skriptet adressen, engångskoden och krypteringsnyckeln, som på en server. På Macar, iPhone och iPad fungerar också Macens namn, till exempel `http://macmini.local:3000`.

Bra att veta om en Mac som server:

- Nav körs så länge någon är inloggad på Macen och Docker Desktop är igång. Ska Macen starta Nav själv efter en omstart behövs **automatisk inloggning** (Systeminställningar → Användare och grupper), som inte går att kombinera med FileVault.
- Frågar Macen om Docker får ta emot inkommande anslutningar, svara **Tillåt** — annars når de andra datorerna inte Nav.
- Bokföringslagen kräver en säkerhetskopia på en annan plats än datorn. Skriptet för [krypterad extern backup](#krypterad-extern-backup-bokforingslagen) finns ännu bara för Linux; på en Mac tar Time Machine med `~/backups/nav-erp` till en disk som kan förvaras någon annanstans.
- Allt som händer under installationen skrivs i `~/Library/Logs/nav-installera.log`.

## Installera på Proxmox VE

Har ni en server med **Proxmox VE** (version 8 eller senare) installeras Nav i en egen LXC (en container i Proxmox) med ett kommando. Öppna serverns skal i Proxmox webbgränssnitt (servern under **Datacenter**, sedan **Shell**) och kör:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-proxmox.sh | bash
```

Skriptet frågar om LXC:n ska ha en fast adress, till exempel `192.168.1.50/24` (förvalet är en adress från routern, DHCP), visar inställningarna och skapar LXC:n först efter ett ja:

- en Debian-LXC utan privilegier, med **nesting** och **keyctl** påslagna — det Docker behöver i en LXC,
- 2 kärnor, 2 GB minne och 20 GB disk på lagringen för containrar i Proxmox (`local-lvm`, `local-zfs` eller den med mest ledigt utrymme),
- nätverkskort på bryggan `vmbr0`,
- startar när Proxmox-servern startar och har serverns tidszon.

Sedan uppdaterar skriptet Debian i LXC:n och kör installationsskriptet för servrar där, precis som under [Installera på en server](#installera-pa-en-server): Docker, servicekontot, `.env`, programmet, säkerhetskopian och kommandot `nav`. Till sist visar det adressen, engångskoden och krypteringsnyckeln.

Förvalen ändras med `--id`, `--namn`, `--lagring`, `--disk` (GB), `--minne` (MB), `--karnor`, `--brygga`, `--vlan`, `--ip`, `--gateway`, `--version` och `--port`, och `--ja` kör utan frågor. Valen skrivs efter `bash -s --`, till exempel `… | bash -s -- --ip 192.168.1.50/24`.

Bra att veta:

- **Kommandot `nav`** körs i LXC:n, utan `sudo`. Öppna LXC:ns **Console** i Proxmox (den öppnar ett skal som root i LXC:n), eller skriv `pct enter <id>` i serverns skal och sedan `nav status`. Direkt från serverns skal går också `pct exec <id> -- nav status`.
- **Adressen:** får LXC:n sin adress från routern, reservera den i routern så att den inte byts — Nav behöver samma adress hela tiden. Byts den ändå ändrar du den med `nav adress <ny adress>` i LXC:n.
- **Säkerhetskopior:** säkerhetskopian varje natt hamnar inne i LXC:n. Säkerhetskopiera också hela LXC:n med Proxmox (**Datacenter → Backup**, läget *Snapshot* går medan Nav körs) till en annan disk eller en Proxmox Backup Server. Programmet följer med, så en sådan kopia blir 2–3 GB även med en liten databas.
- **Lagringen:** på en tunt allokerad lagring (`local-lvm`, ZFS) tar LXC:ns disk bara det som skrivs. Har lagringen mindre ledigt än diskens storlek varnar skriptet och frågar; under 6 GB avbryter det.
- LXC:ns anteckningar (**Notes**) i Proxmox har adressen och de vanligaste kommandona.
- Allt som händer skrivs i `/var/log/nav-proxmox.log` på Proxmox-servern och i `/var/log/nav-installera.log` i LXC:n.

## Installera på Synology NAS

På en Synology NAS med **DSM 7.2** eller senare och **Container Manager** installeras Nav med ett kommando över SSH. Det fungerar på modeller med x86-processor (Plus-serien med flera) och på de ARM-modeller som har Container Manager. NAS:en behöver minst 2 GB minne; DSM och Nav delar på det. Menyerna i DSM står här med sina engelska namn.

Förbered NAS:en en gång:

1. Installera **Container Manager** i **Package Center** och öppna det en gång. Då skapas den delade mappen `docker`, där Nav installeras.
2. Slå på SSH under **Control Panel → Terminal & SNMP** (**Enable SSH service**).

Logga sedan in med SSH som en administratör, till exempel `ssh admin@192.168.1.20`, och kör:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-synology.sh | sudo bash
```

`sudo` frågar efter lösenordet till ditt konto i DSM. Skriptet frågar bara efter adressen användarna ska öppna Nav på (förvalet är NAS:ens adress) och gör sedan resten:

1. Kontrollerar DSM-versionen, processorn, minnet, Container Manager och portarna (3000, annars föreslås en annan). Är Container Manager stoppat startar skriptet det.
2. Hämtar den senaste versionen till `docker/nav-erp` på volymen (`/volume1/docker/nav-erp`; en annan mapp med `--katalog`).
3. Skriver `.env` med nya slumpade lösenord och nycklar, hämtar det färdigbyggda programmet och startar Nav.
4. Tar en första säkerhetskopia till `docker/nav-erp-backups` och installerar kommandot `nav`.

Till sist visar skriptet adressen, engångskoden och krypteringsnyckeln, som på en server.

**Säkerhetskopian varje natt** läggs in i DSM en gång, eftersom DSM inte har något dokumenterat sätt att skapa en schemalagd uppgift från ett skript:

1. **Control Panel → Task Scheduler → Create → Scheduled Task → User-defined script**.
2. Under **General**: ett namn, till exempel *Nav säkerhetskopia*, och **User** `root`.
3. Under **Schedule**: varje dag, kl. 02.30.
4. Under **Task Settings**, i **User-defined script**: `bash /volume1/docker/nav-erp/scripts/nav.sh backup` (skriptet visar sökvägen för din NAS). Kryssa gärna i att e-post skickas när skriptet avslutas onormalt, så märker du om en säkerhetskopia misslyckas.

Bra att veta:

- **Kommandot `nav`** körs med `sudo` över SSH: `sudo nav status`, `sudo nav uppdatera` och de andra i tabellen nedan. Behöver du inte SSH mellan gångerna kan du stänga av det igen.
- **Omstart:** Nav startar av sig självt när NAS:en startar. Navs containrar syns i Container Manager (`nav-erp-api-1` och de andra). Sköt dem med `nav`, inte där.
- **Extern säkerhetskopia:** bokföringslagen kräver en kopia på en annan plats än NAS:en. Lägg till mappen `docker/nav-erp-backups` i en **Hyper Backup**-uppgift till en extern disk eller en molntjänst.
- **Adressen:** ge NAS:en en fast adress (**Control Panel → Network**) eller en reservation i routern. Byts den ändå ändrar du den med `sudo nav adress <ny adress>`.
- **Brandväggen:** är DSM:s brandvägg påslagen, tillåt porten Nav fick (3000), annars når de andra datorerna inte Nav.
- **Portar:** databasen och API:t lyssnar bara på NAS:ens egen adress. Använder DSM eller ett paket redan port 5432 får databasen nästa lediga.
- Allt som händer under installationen skrivs i `/var/log/nav-installera.log`.

## Kommandot nav

En installation som gjorts med skriptet sköts med kommandot `nav`, som körs med `sudo` på en server och en Synology och utan `sudo` på en Mac och i Proxmox LXC:

| Kommando | Gör |
|---|---|
| `sudo nav status` | Version, adress, tjänsternas läge och senaste säkerhetskopian |
| `sudo nav uppdatera` | Uppdaterar till senaste versionen — säkerhetskopierar databasen först |
| `sudo nav uppdatera 0.8.42` | Uppdaterar till, eller går tillbaka till, en viss version |
| `sudo nav säkerhetskopia` | Tar en säkerhetskopia av databasen nu |
| `sudo nav loggar` | Visar loggarna (`sudo nav loggar api` bara API:ts); Ctrl+C avslutar |
| `sudo nav starta`, `stoppa`, `omstart` | Startar, stoppar eller startar om Nav — datan finns kvar |
| `sudo nav kod` | Engångskoden för den första användaren |
| `sudo nav adress` | Adressen Nav öppnas på — `sudo nav adress 192.168.1.60` (eller ett namn) byter den och startar om Nav |
| `sudo nav exempeldata` | Skapar ett påhittat företag att prova med — bara på en tom installation, se [Exempeldata](/hjalp/system#exempeldata) |
| `sudo nav börja-om` | Tömmer databasen och startar Nav som en ny installation — säkerhetskopierar först och kräver att du skriver RADERA |
| `sudo nav hjälp` | Alla kommandon |

Vid en uppdatering körs databasens ändringar automatiskt när Nav startar. Gick något fel ligger säkerhetskopian från före uppdateringen i `/home/naverp/backups/nav-erp` (på en Mac `~/backups/nav-erp`, på en Synology `docker/nav-erp-backups`). På en Mac och en Synology ligger dessutom den förra versionens filer kvar i en mapp med `.forra` efter namnet (`~/Nav-ERP.forra`, `docker/nav-erp.forra`) till nästa uppdatering.

## Avinstallera Nav

Så tar du bort en installation som gjorts med installationsskripten. **Databasen raderas** och går bara att få tillbaka från en säkerhetskopia, så gör först det som står under [Spara först](#spara-forst). Vill du bara börja om med en tom databas behöver du inte avinstallera: `sudo nav börja-om` (se [Kommandot nav](#kommandot-nav)).

### Spara först

Bokföringslagen kräver att räkenskapsinformationen bevaras i sju år efter utgången av det kalenderår då räkenskapsåret avslutades, även när ni slutar använda Nav. Har Nav använts på riktigt:

1. Ladda ner en sista säkerhetskopia under **System → Säkerhetskopiering** (**Ladda ner säkerhetskopia**). Den innehåller hela databasen, även ritningar, underlag och arkiverade fakturor, och kan läsas in i en ny installation av Nav senare (se [Backup](#backup)).
2. Spara krypteringsnyckeln `SECRETS_KEY` med den, om den inte redan finns i en lösenordshanterare. Den står i `.env`: `sudo grep SECRETS_KEY /home/naverp/Nav-ERP/.env` på en server, `grep SECRETS_KEY ~/Nav-ERP/.env` på en Mac och `sudo grep SECRETS_KEY /volume1/docker/nav-erp/.env` på en Synology. Utan nyckeln går API-nycklarna och lösenorden i kopian inte att läsa; resten av datan påverkas inte.
3. Ladda också ner en SIE-fil för varje räkenskapsår under **Ekonomi → SIE-filer**. Den kan läsas av andra bokföringsprogram, utan Nav.

Förvara kopiorna utanför servern. En [krypterad extern backup](#krypterad-extern-backup-bokforingslagen) påverkas inte av avinstallationen: kopiorna ligger kvar hos lagringstjänsten och läses med lösenfrasen.

### På en server

Kör kommandona på servern som en administratör, i två omgångar. I en Debian utan `sudo`, där du redan är root, skriver du dem utan `sudo`. Kör först den här raden — `sudo` frågar efter ditt lösenord:

```bash
cd /home/naverp/Nav-ERP && sudo docker compose down --volumes --rmi all && cd
```

Den stoppar Nav och tar bort containrarna, databasen och programmen. Kör sedan resten (klistras allt in på en gång slänger `sudo` raderna efter den första när det frågar efter lösenordet):

```bash
sudo crontab -u naverp -r
sudo rm -f /usr/local/bin/nav /var/log/nav-installera.log
sudo userdel --remove naverp
```

1. `crontab -u naverp -r` tar bort den nattliga säkerhetskopian (och den externa, om den är uppsatt). `userdel` gör det inte.
2. `rm` tar bort kommandot `nav` och installationens logg.
3. `userdel --remove` tar bort kontot `naverp` med hemkatalogen: programmets filer, `.env` och säkerhetskopiorna i `backups/nav-erp`. Att kontot saknar *mail spool* gör inget.

Docker finns kvar. Installerade skriptet Docker och ingenting annat på servern använder det, tar du bort det med de två kommandona, ett i taget (`apt` frågar om du vill fortsätta):

```bash
sudo apt purge docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

```bash
sudo rm -rf /var/lib/docker /var/lib/containerd /etc/apt/sources.list.d/docker.list /etc/apt/keyrings/docker.asc
```

Skapade skriptet en swapfil (bara när programmet byggdes på servern) tar du bort den med `sudo swapoff /swapfile && sudo rm /swapfile` och raden `/swapfile` i `/etc/fstab`.

### På en Mac

Docker Desktop ska vara igång. Kör i Terminal som det konto Nav installerades för:

```bash
cd ~/Nav-ERP && docker compose down --volumes --rmi all && cd
launchctl bootout gui/$(id -u)/se.naverp.backup
launchctl bootout gui/$(id -u)/se.naverp.start
rm -f ~/Library/LaunchAgents/se.naverp.backup.plist ~/Library/LaunchAgents/se.naverp.start.plist
rm -rf ~/Nav-ERP ~/Nav-ERP.forra ~/Library/Logs/nav-installera.log
rm -f /usr/local/bin/nav
```

De två `launchctl`-raderna stoppar den nattliga säkerhetskopian och starten av Docker Desktop vid inloggningen, och `rm` tar bort dem, programmets filer och kommandot `nav`. Säger den sista raden att behörighet saknas: `sudo rm -f /usr/local/bin/nav`. Installerades Nav i en annan mapp (`--katalog`) byter du `~/Nav-ERP` mot den.

- **Säkerhetskopiorna** i `~/backups/nav-erp` tar du bort när du har sparat det du behöver: `rm -rf ~/backups/nav-erp`.
- **Energi:** svarade du ja till att hålla Macen vaken på ström, ändrar du tillbaka det under **Systeminställningar → Energi**, även att Macen startar efter ett strömavbrott.
- **Docker Desktop** finns kvar. Behövs det inte längre: `/Applications/Docker.app/Contents/MacOS/uninstall`, och flytta sedan Docker från Program till papperskorgen.

### På Proxmox VE

Allt finns i LXC:n, så det räcker att ta bort den. Säkerhetskopiorna inne i LXC:n försvinner med den — spara först (se [Spara först](#spara-forst)).

I Proxmox webbgränssnitt: välj LXC:n (`nav-erp`), **Shutdown** och sedan **More → Remove**. Kryssa i **Purge from job configurations** (LXC:n tas bort ur backupjobben) och **Destroy unreferenced disks owned by guest**, skriv LXC:ns id och klicka **Remove**. Eller i serverns skal:

```bash
pct stop <id>
pct destroy <id> --purge
```

Proxmox egna säkerhetskopior av LXC:n ligger kvar och innehåller databasen. Ta bort dem under lagringen för backup (**Backups**) när de inte behövs. Debianmallen under **CT Templates** och loggen `/var/log/nav-proxmox.log` på servern kan också tas bort.

### På Synology NAS

Ta först bort den schemalagda säkerhetskopian: **Control Panel → Task Scheduler**, markera uppgiften (till exempel *Nav säkerhetskopia*) och **Delete**. Logga sedan in med SSH som en administratör och kör kommandona i två omgångar. Först den här raden — `sudo` frågar efter lösenordet till ditt konto i DSM:

```bash
cd /volume1/docker/nav-erp && sudo docker compose down --volumes --rmi all && cd
```

Den stoppar Nav och tar bort containrarna, databasen och programmen. Kör sedan resten (klistras allt in på en gång slänger `sudo` raderna efter den första när det frågar efter lösenordet):

```bash
sudo rm -rf /volume1/docker/nav-erp /volume1/docker/nav-erp.forra
sudo rm -f /usr/local/bin/nav /var/log/nav-installera.log
```

De tar bort programmets filer, `.env`, kommandot `nav` och installationens logg. Ligger Nav på en annan volym eller i en annan mapp (`--katalog`) byter du `/volume1/docker/nav-erp` mot den — skriptet visade sökvägen.

- **Säkerhetskopiorna** i `docker/nav-erp-backups` (bara root kommer åt dem) tar du bort när du har sparat det du behöver: `sudo rm -rf /volume1/docker/nav-erp-backups`. Ta också bort mappen ur Hyper Backup-uppgiften.
- Container Manager och den delade mappen `docker` finns kvar.

### Installerat steg för steg

Kör i katalogen med `docker-compose.yml`:

```bash
docker compose down --volumes --rmi all
```

Ta sedan bort raderna för `backup-db.sh` (och `offsite-backup.sh` och `offsite-restore.sh`, om den externa säkerhetskopian är uppsatt) ur servicekontots crontab med `crontab -e`, och katalogen med programmets filer.

## Tester

```bash
npm run test
```

Testerna i `apps/api` kör mot en riktig Postgres-instans i stället för att mocka databasen — lagerlogiken (append-only) och statusflödena är projektets känsligaste delar och testas på riktigt.

**Varning:** testerna **tömmer tabellerna** (TRUNCATE) i databasen som `DATABASE_URL` pekar på. `npm run test` kör därför som standard mot en separat testcontainer, `postgres-test` (databasen `erp_test` på port 5433, data i minnet), aldrig mot den databas som innehåller riktiga data. Starta den först:

```bash
docker compose --profile test up -d postgres-test
```

Containern töms när den startas om, och testkörningen sköter schemat själv, så nya migrationer behöver aldrig köras för hand. Kör bara en testkörning åt gången.

GitHub kör samma tester automatiskt vid varje ändring som skickas till projektet, tillsammans med en typkontroll och ett bygge av API:t och webben.

För att skydda mot misstag avbryts hela körningen om databasnamnet inte innehåller "test", med felmeddelandet *"Testerna TRUNCATE:ar databasen de körs mot…"*. Får du det: sätt `DATABASE_URL` till testdatabasen — ändra aldrig spärren för att komma förbi den. `npm run test` använder testdatabasen automatiskt.

Skulle data ändå gå förlorad och användartabellen bli tom, öppnas registreringssidan `/register` igen och första kontot du skapar där blir administratör — med engångskoden ur API:ts logg (se [Komma igång](/hjalp/komma-igang)).

## Backup

Databasen dumpas varje natt av `scripts/backup-db.sh`, som körs via cron. Lägg raden i crontab för servicekontot som kör Nav|ERP (i README:ns installation heter det `naverp`; `crontab -e` som det kontot):

```
30 2 * * * /home/naverp/Nav-ERP/scripts/backup-db.sh >> "$HOME/backups/nav-erp/backup.log" 2>&1
```

Kör aldrig Nav|ERP:s skript som root, och lägg bara servicekontot i gruppen `docker` — medlemskap i den gruppen är i praktiken root-behörighet på servern.

- Dumparna hamnar i `~/backups/nav-erp/` (i hemkatalogen för användaren som kör skriptet) som `erp-ÅÅÅÅ-MM-DD_TTMM.sql.gz` och sparas i **30 dagar** (äldre rensas automatiskt).
- Varje körning loggas i `backup.log` med tid, filnamn och storlek — kontrollera den ibland; en misslyckad dump skriver `FEL:` och lämnar ingen halvfärdig fil efter sig.
- Katalog, retention och databasnamn kan styras med miljövariablerna `ERP_BACKUP_DIR`, `ERP_BACKUP_RETENTION_DAYS` och `ERP_DB_NAME`.

**Ladda ner en kopia på begäran:** en administratör kan när som helst hämta en färsk, komplett dump via **System → Säkerhetskopiering** i webbgränssnittet (samma `.sql.gz`-format) — praktiskt inför en riskabel ändring eller för att flytta systemet.

Återställ en dump med `scripts/restore-db.sh` (rensar databasen och läser in dumpen, efter bekräftelse — skriv `ÅTERSTÄLL`):

```bash
scripts/restore-db.sh ~/backups/nav-erp/erp-2026-07-20_0230.sql.gz
```

Eller manuellt — rensa då schemana först, annars stannar inläsningen på att tabellerna redan finns (det är just detta skriptet gör åt dig):

```bash
docker compose exec -T postgres psql -U erp -d erp \
  -c 'DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
gunzip -c ~/backups/nav-erp/erp-2026-07-20_0230.sql.gz | docker compose exec -T postgres psql -U erp -d erp
```

Både `public` och `drizzle` måste bort: dumpen innehåller migrationsjournalen `drizzle.__drizzle_migrations`, och den skapas redan när `api`-containern startar.

Vill du bara titta i en dump utan att röra driften — återställ den i en engångsdatabas i stället (`CREATE DATABASE erp_kontroll;` och kör `ERP_DB_NAME=erp_kontroll scripts/restore-db.sh <fil> --yes`).

Observera att backupen täcker **databasen**, som innehåller allt inklusive uppladdade ritningar, underlag och arkiverade fakturor samt företagslogotyp. Själva volymen `erp_postgres_data` säkerhetskopieras inte separat.

**`SECRETS_KEY` ingår inte i backupen.** De API-nycklar och lösenord som sparas under System ligger krypterade i databasen med nyckeln `SECRETS_KEY` i `.env` (se README:ns installation). Spara en kopia av nyckeln i en lösenordshanterare eller ett kassaskåp, skilt från kopiorna — då avslöjar en kopia som hamnar fel inga nycklar. Återställs en dump på en server med en annan nyckel läses de sparade nycklarna och lösenorden som tomma och skrivs in igen under System; resten av datan påverkas inte. När `api` startar krypteras nycklar och lösenord som fortfarande ligger okrypterade (från en version före 0.8.33, eller en äldre dump).

### Krypterad extern backup (bokföringslagen)

Den nattliga dumpen ligger på **samma disk** som databasen och sparas bara 30 dagar — den skyddar mot misstag, inte mot en trasig disk, brand eller stöld. Bokföringslagen (7 kap.) kräver att räkenskapsinformationen bevaras **på ett betryggande sätt i 7 år** efter utgången av det kalenderår då räkenskapsåret avslutades. Därför finns en krypterad kopia utanför servern, byggd på `rclone` (valfri lagringstjänst) och `gpg` (AES-256):

| Mapp på målet | Innehåll | Sparas |
|---|---|---|
| `daglig/ÅÅÅÅ-MM-DD/` | krypterad dump, varje natt 03:15 | 30 dagar (`DAILY_DAYS`) |
| `manad/ÅÅÅÅ-MM/` | månadens första dagliga kopia | 8 år (`MONTHLY_YEARS`) |
| `arkiv/ÅÅÅÅ/` | räkenskapsårets **SIE 4-fil** + full dump | raderas aldrig |

Varje fil har en `.sha256`-fil bredvid sig. **Sätt upp från grunden**, som servicekontot, med

```bash
scripts/offsite-backup-setup.sh
```

som kontrollerar att `gpg` och `rclone` finns, låter dig välja ett eller flera befintliga rclone-mål — eller skapa ett nytt med `rclone config` (t.ex. en svensk/EU-molntjänst via S3 eller WebDAV, en NAS via SFTP eller Google Drive) — skapar **lösenfrasen** som krypterar kopiorna, skriver `~/.config/nav-erp-backup/config`, lägger in cron (daglig kopia + **provåterställning** den 1:a varje månad) och kör valfritt en första kopia och provåterställning direkt. Skriptet kan köras om när som helst för att byta eller lägga till mål; en befintlig lösenfras behålls.

**Lösenfrasen visas en gång vid installationen — spara den i en lösenordshanterare eller ett kassaskåp.** Utan den går kopiorna inte att läsa, och kopian på servern försvinner med servern.

**Förvaringsort:** huvudregeln är att räkenskapsinformation förvaras i Sverige. Elektronisk förvaring i ett annat EU-land kräver anmälan till Skatteverket, utanför EU krävs tillstånd. Välj en lagring i Sverige/EU eller stäm av med revisorn.

Övrigt:

- **Årsarkiv** efter varje årsbokslut: `scripts/offsite-backup.sh arkiv 2026` lägger räkenskapsårets SIE 4-fil (ett öppet standardformat som går att läsa utan PostgreSQL om sju år) och en full dump i `arkiv/2026/`. Etiketten är räkenskapsårets namn i **Ekonomi → Räkenskapsår**.
- **Lista och hämta:** `scripts/offsite-restore.sh lista` visar kopiorna; `scripts/offsite-restore.sh hämta <fil> [katalog]` laddar ner, kontrollerar summan och dekrypterar — en `.sql.gz` läses sedan in med `scripts/restore-db.sh` som ovan.
- **Provåterställning:** `scripts/offsite-restore.sh verifiera` hämtar senaste dagliga kopian, kontrollerar summan, dekrypterar och testar att dumpen är komplett. Körs automatiskt varje månad; resultatet hamnar i `~/backups/nav-erp/offsite.log` (`OK:`/`FEL:`).

## Windows

Systemet kan köras på en Windows-dator med **Docker Desktop** och WSL 2 — samma containrar som på en Linux-server. Windows är inte testat i projektet, så se det som ett alternativ för utvärdering eller en mindre installation. Installationsstegen står i README:n under *Köra på Windows*.

- Lägg repot inne i WSL (t.ex. `~/Nav-ERP` i Ubuntu-terminalen), inte under `C:\`.
- Backup- och återställningsskripten ovan är bash-skript och körs i WSL-terminalen. Den nattliga dumpen schemaläggs med cron inne i WSL eller med Windows Schemaläggaren (`wsl bash ~/Nav-ERP/scripts/backup-db.sh`).
- **Ladda ner en kopia på begäran** under **System → Säkerhetskopiering** fungerar som vanligt i webbläsaren.
- Datorn måste vara igång för att systemet ska nås.

## Sökmotorer

Nav|ERP ber sökmotorerna att hålla sig borta. `/robots.txt` stänger ute alla sökrobotar, och varje sida har `noindex`. En installation som nås från internet, till exempel en demo, hamnar därför inte på Google. Inloggningssidan räknas inte heller som en dubblett i Search Console för en domän som också har en webbplats. Ska företaget synas i sökningar är det en egen webbplats som ska göra det, inte affärssystemet.

## Tekniska begränsningar

- **Formulärens rullistor hämtar högst 1000 poster.** Registerlistorna (artiklar, kunder, ordrar …) söker och bläddrar serversidigt och skalar till tusentals poster, och artikelval görs med den sökbara artikelväljaren — men vissa rullistor i formulär (kund- och leverantörsval, ordervalen i Inleverans/Utleverans, orderlistan i stämpelterminalen) hämtar fortfarande hela registret upp till 1000 poster. Växer ett register förbi det behöver rullistan ersättas med en sökbar väljare.
- **Rapporterna ligger på två ställen.** Menyvalet **Rapporter** samlar de analyserande rapporterna (leveransprecision, statistik, kassation, kalkylutfall), medan de ekonomiska rapporterna (Balansräkning, Resultaträkning, Momsrapport) hör till bokföringen och nås från **Ekonomi**.
- **Planeringen sker per dag.** **Tillverkning → Beläggning** visar last mot kapacitet per resurs, som vecka eller dag, och **Planera** lägger tillverkningsordrarnas operationer på ledig kapacitet dag för dag (se [Planera](/hjalp/tillverkning#planera)). Ordningen inom en dag sätts för hand i [Körplan](/hjalp/tillverkning#ordningen-inom-dagen) och styr bara körplanen, utskriften och terminalens sortering — aldrig datumen. Planering på klockslag, som ordningen i maskinen timme för timme, ingår medvetet inte. Kopplingen mellan en förälder-TO och komponentens TO (pegging) finns sedan tidigare, se [Halvfabrikat sent](/hjalp/tillverkning#halvfabrikat-sent).
