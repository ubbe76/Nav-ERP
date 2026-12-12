<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/nav-erp-logo-dark.svg">
    <img src="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/nav-erp-logo.svg" alt="Nav|ERP" width="340">
  </picture>

  <p>
    <img alt="Licens: GPL-3.0-or-later" src="https://img.shields.io/badge/licens-GPL--3.0--or--later-2e9e6b">
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6">
    <img alt="Node.js ≥ 24" src="https://img.shields.io/badge/Node.js-%E2%89%A5%2024-339933">
    <img alt="PostgreSQL 16" src="https://img.shields.io/badge/PostgreSQL-16-336791">
  </p>
</div>

> [!WARNING]
> **Nav|ERP är inte redo för produktion.** Systemet är under aktiv utveckling
> och har inte prövats i skarp drift. Datamodell, API och arbetsflöden kan
> ändras utan förvarning, och det finns ingen stabil version att uppgradera
> från. Använd det inte för riktig bokföring, lön, fakturering eller
> lagerhållning ännu — prova det med exempeldata.

**Nav|ERP** är ett affärssystem (ERP) med öppen källkod för mindre och
medelstora svenska tillverkande företag. Byggt för att täcka kärnflödet
**artikel → lager → inköp/försäljning → tillverkningsorder → tidrapportering →
kalkyl**.

Webbplats, funktionsöversikt och användarmanual: **[naverp.se](https://naverp.se)**.
Prova utan att installera: [demon med ett besökskonto som bara kan läsa](https://naverp.se/kom-igang/#demo).

**Installera på en egen server** (Ubuntu eller Debian, x86 eller ARM) med ett
kommando. Skriptet installerar Docker, hämtar det färdigbyggda programmet,
skriver inställningarna, lägger upp en säkerhetskopia varje natt och
kommandot `nav` för uppdateringar:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh | sudo bash
```

**På en Mac** (Apple-processor eller Intel, med Docker Desktop, som skriptet
kan installera) i Terminal, utan sudo:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-mac.sh | bash
```

**På Proxmox VE** i serverns skal (Shell i webbgränssnittet): skriptet skapar
en LXC och installerar Nav i den:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-proxmox.sh | bash
```

**På en Synology NAS** (DSM 7.2 eller senare, med Container Manager) över SSH
som administratör:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-synology.sh | sudo bash
```

Mer om skripten, andra system och installation för hand:
[Driftsätta på en annan server](#driftsätta-på-en-annan-server-tex-en-vps)
och [Kom igång på naverp.se](https://naverp.se/kom-igang/).

Se [`docs/architecture.md`](docs/architecture.md) för full kravspecifikation,
datamodell och statusflöden, och [`CLAUDE.md`](CLAUDE.md) för
utvecklingskonventioner.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-dashboard-dark.png">
  <img src="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-dashboard.png" alt="Översikt-dashboarden i nav | ERP">
</picture>

### Fler vyer och teman

Webben har tre inbyggda färgteman — **Ljust**, **Mörkt** och **Dracula** — som väljs
uppe till höger och sparas på användaren. Under System → Teman kan
administratören skapa egna teman i temaredigeraren eller ladda upp en
temafil, välja förvalt tema och låsa valet. Varje modul har en egen
dämpad färg i ikonlisten och på flikarna, så det syns var man är.
Bilderna visar påhittade exempeldata. Klicka på en bild för full storlek.

<table>
  <tr>
    <td width="50%">
      <a href="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-dashboard-dracula.png"><img src="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-dashboard-dracula.png" alt="Översikten i temat Dracula"></a>
      <br><sub><b>Översikt</b> i temat Dracula</sub>
    </td>
    <td width="50%">
      <a href="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-article.png"><img src="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-article.png" alt="Artikelkortets flik Beredning med artikelträd och rutt"></a>
      <br><sub><b>Artikelkortet</b> — fliken Beredning med struktur och rutt</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-manufacturing-orders-dark.png"><img src="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-manufacturing-orders-dark.png" alt="Tillverkningsordrarna med den smala listan bredvid en tillverkningsorder, i mörkt tema"></a>
      <br><sub><b>Lista och kort</b> — tillverkningsordrarna i mörkt tema</sub>
    </td>
    <td width="50%">
      <a href="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-article-overview-dracula.png"><img src="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-article-overview-dracula.png" alt="Artikelöversikten med behov, inkommande och disponibelt i temat Dracula"></a>
      <br><sub><b>Artikelöversikten</b> — behov och inkommande med löpande disponibelt, i Dracula</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <a href="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-flikar.png"><img src="https://github.com/ubbe76/Nav-ERP/raw/main/docs/assets/screenshot-flikar.png" alt="Fyra funktioner öppna i flikar med kundordern framme bredvid listan"></a>
      <br><sub><b>Flikar</b> — flera funktioner öppna samtidigt</sub>
    </td>
  </tr>
</table>

## Teknikstack

| Del | Teknik |
|---|---|
| Runtime | Node.js (LTS) + TypeScript (`strict`) |
| Databas | PostgreSQL 16 |
| ORM | Drizzle ORM |
| API | Fastify (`apps/api`) |
| Frontend | Next.js App Router (`apps/web`) |
| Validering | Zod (`packages/shared`) |
| Containerisering | Docker + Docker Compose |
| Tester | Vitest |

## Projektstruktur

```
apps/
├── api/            # Fastify REST-API (/api/v1), moduler i routes/service/repository
└── web/            # Next.js-frontend, designtokens + UI-komponenter
packages/
├── db/             # Drizzle-schema, migrationer, delad DB-klient
└── shared/         # Zod-scheman & delade typer
db/
└── schema_phase1.sql   # Referensschema (dokumentation, ej källa till sanning)
docs/
├── architecture.md     # Full kravspec, datamodell, statusflöden, faser
└── manual/             # Användarmanualen (svenska, ett kapitel per fil) — renderas i appen på /hjalp
```

Källan till sanning för databasschemat är Drizzle-migrationerna i
`packages/db/drizzle/`, inte `db/schema_phase1.sql`.

## Komma igång

Det finns två sätt att köra projektet på, beroende på om du utvecklar eller
bara vill driftsätta/testa det:

- **Installera och använda** (en server, t.ex. en VPS eller en dator i ert
  nätverk, eller en Mac): installationsskriptet gör allt med ett kommando — se
  [Snabbast: installationsskriptet](#snabbast-installationsskriptet-ubuntu-och-debian).
  Du behöver **inte** installera Node.js eller PostgreSQL; allt körs i
  containrar, inklusive databasen, och programmet hämtas färdigbyggt. Andra
  system och installation för hand: [Driftsätta på en annan server](#driftsätta-på-en-annan-server-tex-en-vps).
- **Lokal utveckling**: Node.js ≥ 24 på värdmaskinen + Docker (för att köra
  Postgres i en container medan `api`/`web` körs direkt med `npm run dev:*`
  för snabbare omstart/felsökning). Det är detta avsnittet nedan beskriver.

### Förutsättningar (lokal utveckling)
- Node.js ≥ 24
- Docker + Docker Compose

### Installation för utveckling

```bash
cp .env.example .env
npm install
```

Fyll sedan i de tre obligatoriska värdena i `.env` — Docker Compose vägrar
starta något medan de är tomma:

- **`POSTGRES_PASSWORD`** — för lokal utveckling `erp_dev_password`, som
  matchar npm-skriptens inbyggda standard (porten är bunden till
  `127.0.0.1` och nås inte från nätverket).
- **`JWT_SECRET`** — `openssl rand -hex 32`.
- **`SECRETS_KEY`** — `openssl rand -hex 32` (ett eget värde, inte samma som
  `JWT_SECRET`).

`.env` läses automatiskt av Docker Compose (för `POSTGRES_PASSWORD`/
`JWT_SECRET`/`WEB_ORIGIN`/`NEXT_PUBLIC_API_URL`, se docker-compose.yml). De lokala npm-skripten
(`dev:api`, `dev:web`, `db:migrate`) läser **inte** `.env` filen själva —
varje modul har istället samma lokala default inbyggd (matchar
docker-compose:s Postgres-uppgifter), så `npm install` + kommandona nedan
fungerar rakt av utan att exportera något manuellt, så länge du kör mot
standard-Postgres:en nedan. Om du pekar mot en annan databas/hemlighet,
exportera motsvarande variabel i skalet innan du kör kommandot, t.ex.
`DATABASE_URL=postgresql://... npm run db:migrate`.

### Starta databasen

```bash
docker compose up -d postgres
```

### Kör migrationer

```bash
npm run db:migrate
```

Det här steget behövs bara i det lokala utvecklingsläget, där `api` körs på
värdmaskinen med `npm run dev:api`. Kör du hela stacken i Docker migrerar
`api`-containern själv vid start (se nedan) och du kan hoppa över det.

### Starta utveckling

```bash
npm run dev:api   # Fastify på http://localhost:4000
npm run dev:web   # Next.js på http://localhost:3000
```

Vill du köra hela stacken i Docker i stället, t.ex. för att prova en riktig
produktionsbuild lokalt innan du driftsätter den på en server — se
[Driftsätta på en annan server](#driftsätta-på-en-annan-server-tex-en-vps)
nedan. Den bygger produktionsimages (ingen hot-reload), så för snabb
utveckling används `npm run dev:api`/`npm run dev:web` ovan.

### Skapa första användaren

Systemet har inga förinstallerade konton. Gå till `http://localhost:3000/register`
och skapa det första kontot där (blir automatiskt admin) — sidan loggar in
dig direkt efter skapande. Registreringen kräver en **engångskod** som
API:t skriver i sin logg när det startar och inga användare finns:

```bash
docker compose logs api | grep Engångskod   # eller titta i terminalen där npm run dev:api körs
```

Koden gör att den som råkar nå `/register` först inte kan ta
administratörskontot — bara den som kommer åt serverns logg. En ny kod
skrivs vid varje omstart; vill du bestämma den i förväg (t.ex. i en
skriptad installation), sätt `SETUP_CODE` i `.env`. `/register` stänger sig
själv så fort en användare finns, och fler användare skapas därefter av en
inloggad admin via `POST /api/v1/auth/users`.

Vill du prova systemet utan egna register skapar `sudo nav exempeldata` (en
installation gjord med skriptet) eller `docker compose exec api node
apps/api/dist/exempeldata.js` ett påhittat företag med artiklar, struktur och
operationer, kunder, leverantörer och lagersaldon. Det går bara på en tom
installation; `sudo nav börja-om` tömmer databasen när du vill börja på riktigt.

Föredrar du curl framför webbgränssnittet fungerar samma engångsanrop
direkt mot API:et:

```bash
curl -X POST http://localhost:4000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"ett-tillräckligt-långt-lösenord","name":"Admin","setupCode":"ABCD-EFGH-JKLM"}'
```

### Tester

```bash
npm run test
```

Testerna i `apps/api` kör mot en riktig Postgres-instans (append-only
lagerlogik och BOM-cirkularitet är projektets känsligaste domänlogik och
mockas medvetet inte bort).

**Varning:** testerna TRUNCATE:ar tabellerna i databasen som
`DATABASE_URL` pekar på. `npm run test` kör som standard mot den separata
testcontainern `postgres-test` (databasen `erp_test` på port 5433, data i
RAM), aldrig mot utvecklingsdatabasen. Starta den först:

```bash
docker compose --profile test up -d postgres-test
```

Containern töms vid omstart och testkörningen migrerar den själv innan
sviten startar, så en ny migration behöver aldrig köras för hand. Kör bara
en testkörning åt gången mot den.

GitHub kör samma svit automatiskt vid varje push till `main` och på varje
pull request (`.github/workflows/ci.yml`), tillsammans med typkontroll och
bygge av API:t och webben.

## Driftsätta på en annan server (t.ex. en VPS)

Du behöver **inte installera PostgreSQL, Node.js eller något annat i förväg**
— Docker Compose sköter allt, databasen inkluderad (den körs som `postgres`-
tjänsten i `docker-compose.yml` och sparar data i en namngiven volym,
`erp_postgres_data`, som överlever omstarter). Det enda den nakna servern
faktiskt behöver är Docker själv.

### Snabbast: installationsskriptet (Ubuntu och Debian)

På Ubuntu eller Debian (x86 eller 64-bitars ARM) gör ett skript hela
installationen nedan — Docker, servicekontot, `.env` med slumpade hemligheter,
de färdigbyggda images, säkerhetskopian i cron och kommandot `nav`:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh | sudo bash
```

Skriptet frågar bara efter adressen användarna öppnar Nav på och visar till
sist adressen, engångskoden och `SECRETS_KEY` att spara. Det installerar för
det lokala nätverket (`COOKIE_SECURE=false`, vanlig HTTP) och varnar för en
server med publik adress. Uppdateringar görs sedan med `sudo nav uppdatera`.
Se [scripts/installera.sh](scripts/installera.sh) och manualens kapitel
[Drift & utveckling](docs/manual/drift-utveckling.md#installera-på-en-server).

**På en Mac** (Apple-processor eller Intel) gör
[scripts/installera-mac.sh](scripts/installera-mac.sh) samma sak med Docker
Desktop: installerar det om det saknas (villkoren godkänns med ett ja), hämtar
versionen som arkiv till `~/Nav-ERP` (ingen git behövs), skriver `.env`,
startar Nav och lägger upp två launchd-jobb — Docker Desktop vid inloggningen
och säkerhetskopian kl. 02.30 — och kommandot `nav` (utan sudo). Kör det i
Terminal som kontot Nav ska höra till:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-mac.sh | bash
```

Nav körs då så länge någon är inloggad på Macen och Docker Desktop är igång;
skriptet erbjuder att hålla Macen vaken på ström. Se manualens
[Installera på en Mac](docs/manual/drift-utveckling.md#installera-på-en-mac).

**På Proxmox VE** (version 8 eller senare) skapar
[scripts/installera-proxmox.sh](scripts/installera-proxmox.sh) en Debian-LXC
utan privilegier, med `nesting` och `keyctl` för Docker (2 kärnor, 2 GB minne,
20 GB disk, `vmbr0` med DHCP eller en fast adress), som startar med servern,
och kör `installera.sh` i den. Kör det som root i Proxmox-serverns skal:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-proxmox.sh | bash
```

`nav` körs sedan i LXC:n, utan sudo (LXC:ns Console i Proxmox, eller
`pct enter <id>`). Se manualens
[Installera på Proxmox VE](docs/manual/drift-utveckling.md#installera-på-proxmox-ve).

**På en Synology NAS** (DSM 7.2 eller senare, x86 eller ARM med Container
Manager, minst 2 GB minne) gör
[scripts/installera-synology.sh](scripts/installera-synology.sh) samma sak som
Mac-skriptet med Container Managers Docker: hämtar versionen som arkiv till den
delade mappen `docker/nav-erp`, skriver `.env` (med `NAV_BACKUP_DIR` på
volymen, `docker/nav-erp-backups`), startar Nav och lägger kommandot `nav`.
Kör det över SSH som administratör:

```bash
curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-synology.sh | sudo bash
```

Säkerhetskopian varje natt läggs in som en schemalagd uppgift i DSM (Task
Scheduler, `bash /volume1/docker/nav-erp/scripts/nav.sh backup` som root) —
skriptet visar hur. Se manualens
[Installera på Synology NAS](docs/manual/drift-utveckling.md#installera-på-synology-nas).

**Färdigbyggda images:** vid varje versionstagg bygger
[`.github/workflows/images.yml`](.github/workflows/images.yml) `api` och `web`
för amd64 och arm64 och publicerar dem som `ghcr.io/ubbe76/nav-erp-api` och
`-web` (`:<version>` och `:latest`). `docker-compose.yml` hämtar versionen i
`NAV_VERSION` med `docker compose pull`; `docker compose up -d --build` bygger
som förut från källkoden.

Stegen nedan är samma installation för hand — för andra system, eller om du
vill se vad som händer.

### 0. Installera Docker och skapa ett servicekonto

På en färsk Ubuntu/Debian-VPS, installera Docker:

```bash
curl -fsSL https://get.docker.com | sh
```

och skapa sedan servicekontot (en rad: `sudo` slänger rader som klistrats in
efter den när det frågar efter lösenordet):

```bash
sudo adduser --disabled-password --gecos "Nav|ERP" naverp && sudo usermod -aG docker naverp
```

(Andra distributioner: se [Docker Engines officiella installationsguide](https://docs.docker.com/engine/install/).)

**Vilken användare kör Nav|ERP?** Ett eget servicekonto, här `naverp` —
inte root och inte ditt personliga konto. Kontot äger katalogen med koden,
`.env` och säkerhetskopiorna, och det är som `naverp` du kör `docker compose`,
uppdateringar och backupens cron. Administratörer arbetar som kontot med
`sudo -iu naverp`.

Medlemskap i gruppen `docker` är **i praktiken root-behörighet** på servern:
den som får styra Docker kan starta en container som når hela värdens
filsystem. Lägg därför bara servicekontot i gruppen, inga personliga konton.
Vill du isolera ännu mer finns [rootless Docker](https://docs.docker.com/engine/security/rootless/),
där även Docker-tjänsten körs utan root — det är inte provat med Nav|ERP.

### 1. Klona och konfigurera

Byt till servicekontot:

```bash
sudo -iu naverp
```

och kör sedan, som `naverp`:

```bash
git clone https://github.com/ubbe76/Nav-ERP.git
cd Nav-ERP
cp .env.example .env
chmod 600 .env
```

`chmod 600` gör att bara `naverp` kan läsa `.env` — filen innehåller
databasens lösenord, `JWT_SECRET`, som räcker för att logga in som vem
som helst, och `SECRETS_KEY`, som låser upp de lagrade API-nycklarna och
lösenorden.

Ändra sedan i `.env` innan du startar något:

- **`POSTGRES_PASSWORD`** — databasens lösenord, ett nytt slumpat värde
  per installation (`openssl rand -hex 24`; det hamnar oescapat i en URL,
  så håll dig till bokstäver och siffror). Postgres använder det bara när
  databasvolymen skapas första gången — se
  [Uppdatera en befintlig installation](#uppdatera-en-befintlig-installation).
- **`JWT_SECRET`** — ett nytt slumpat värde (`openssl rand -hex 32`). Det
  signerar både inloggningssessioner och OAuth2-klienttokens, så den som
  känner till det kan logga in som vilken användare som helst.
- **`SECRETS_KEY`** — ett eget slumpat värde (`openssl rand -hex 32`, 64
  hexadecimala tecken). Nav krypterar med det de API-nycklar och lösenord som
  sparas i databasen (SMTP, e-postlådorna, AI-nyckeln, frakttjänsterna,
  e-fakturan, Riksbanken och tilläggens webhook-hemligheter), så en
  databasdump eller säkerhetskopia avslöjar dem inte. **Spara en kopia av
  nyckeln på ett säkert ställe utanför servern** (en lösenordshanterare),
  skilt från säkerhetskopiorna: en återställning på en ny server behöver den,
  och utan den — eller med en annan nyckel — läses de sparade nycklarna och
  lösenorden som tomma och måste skrivas in igen. Resten av datan påverkas inte.

Alla tre är tomma i `.env.example`, och så länge någon av dem är tom vägrar
`docker compose up` starta och avbryter direkt med t.ex.:

```
POSTGRES_PASSWORD måste sättas i .env — se .env.example
```


- **`COOKIE_SECURE`** — lämna osatt som standard (följer `NODE_ENV`, dvs.
  `Secure` i produktionscontainern). Driftsätter du på ett rent HTTP-LAN
  utan TLS-terminering framför stacken, sätt `COOKIE_SECURE=false` —
  annars skickar webbläsaren aldrig sessionscookien över okrypterad HTTP
  (webbläsarregeln för `Secure`-cookies), och inloggningen ser ut att
  misslyckas helt tyst, utan något felmeddelande.
- **`WEB_ORIGIN`** — sätt till adressen användarna öppnar i webbläsaren
  (t.ex. `https://erp.example.se` eller `http://din-server-ip:3000`), inte
  `localhost`. API:et validerar CORS mot den, så fel värde ger inloggning
  som blockeras av CORS. Ändringsanrop med en inloggad session som kommer
  från en annan webbplats vägras (403), utom från den här adressen.
- **`TRUST_PROXY`** — lämna tom om webben nås direkt. Inloggningen spärras
  ändå i 15 minuter efter 10 misslyckade försök på samma konto (och
  OAuth2-tokenanropet efter 10 på samma klient). Står en omvänd proxy som
  själv skriver `X-Forwarded-For` framför webben (nginx, Caddy, Cloudflare
  Tunnel) och all trafik går genom den, sätt `TRUST_PROXY=1` — då spärras
  även en IP-adress efter 30 misslyckade försök över alla konton. Sätt den
  aldrig utan en sådan proxy: då kan klienten själv välja vilken adress den
  ser ut att komma från, och anrop utan rubriken delar på en och samma
  räknare. API:t litar bara på rubriken när anropet kommer från en lokal
  adress (webbcontainern över Docker-nätet, loopback eller ett privat nät) —
  från någon annan adress räknas den adressen.
- **`NEXT_PUBLIC_API_URL`** — lämna tom. Webben skickar vidare `/api/v1/*`
  till API-containern över Docker-nätverket, så webbläsaren och externa
  integrationer (även OAuth2-tokenanropet) når API:et genom webbens adress.
  Sätt den bara om du medvetet exponerar API:et på en egen värd bakom en
  omvänd proxy.

  `INTERNAL_API_URL` (redan hårdkodad till `http://api:4000` i
  `docker-compose.yml`, inget du behöver sätta) är en separat variabel för
  anrop som `web`-containern gör åt sig själv (serversidan, t.ex. att läsa
  inloggad användare) — den går över Docker-nätverket, inte den publika
  adressen. Utan den separationen försöker containern nå sin egen värds
  publika IP, vilket vanligtvis inte går och visar sig som `Error: fetch
  failed` i webbläsaren.

### 2. Starta

```bash
docker compose up -d --build
```

Det är allt som krävs för att få igång stacken — **inget migreringssteg**.
Första gången bygger Compose produktionsimages för `api` och `web` från
grunden (flerstegs-Dockerfiles, se `apps/api/Dockerfile`/
`apps/web/Dockerfile`) — räkna med några minuters byggtid. `api`-
containerns startkommando (`CMD` i `apps/api/Dockerfile`) kör
migrationerna innan servern startar, och `depends_on`-kedjan väntar på
hälsokontroller: `web` startar inte förrän `api` svarar friskt, som i sin
tur väntar på att Postgres är frisk. Drizzle håller reda på vad som redan
körts, så migreringen är en tom operation vid varje omstart efter den
första.

På en tom databas *är* migrationerna installationen: de skapar schemat och
seedar företagsinformationsraden, nummerserierna och grundenheterna.
Verifierat end-to-end mot en databas med noll tabeller. Misslyckas en
migrering startar containern inte — bättre än att servera mot fel schema.
Felet syns med `docker compose logs api`.

### 3. Skapa första användaren

Gör det direkt efter `docker compose up`. Se
[Skapa första användaren](#skapa-första-användaren) ovan — hämta
engångskoden med `docker compose logs api | grep Engångskod`, gå till
`<din-server>:3000/register`, eller kör samma engångs-`POST /api/v1/auth/register`-
anrop på servern själv mot `localhost:4000`.

### 4. Brandvägg

Bara webbens port **3000** behöver nås utifrån — eller hellre en omvänd
proxy med HTTPS framför den (då sköter proxyn port 443 och 3000 kan stängas
för allt utom proxyn). Webbläsaren och externa integrationer når API:et
genom webbens adress.

`docker-compose.yml` binder Postgres (5432), testdatabasen (5433) och
API:et (4000) till `127.0.0.1`, så de nås bara från servern själv — av
`npm run dev:*`, migreringarna och backupskripten. Ändra inte det till
alla interface: **Docker skriver egna iptables-regler som går förbi ufw**,
så en port som compose-filen publicerar på `0.0.0.0` är nåbar från
internet även om brandväggen säger att den är stängd.

### Köra på Windows

Stacken är Linux-containrar och går att köra på Windows med
**Docker Desktop** och dess WSL 2-backend. Windows är inte testat i
projektet, så se det som ett alternativ för utvärdering eller en mindre
installation.

1. Installera [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/)
   med WSL 2 och en Linux-distribution i WSL (t.ex. Ubuntu, `wsl --install`).
2. Klona repot **inne i WSL** (i Ubuntu-terminalen, t.ex. under
   `~/Nav-ERP`) — inte under `C:\`. Filsystemet blir mycket snabbare och
   skripten körs i rätt miljö.
3. Följ sedan stegen ovan från [1. Klona och konfigurera](#1-klona-och-konfigurera)
   i WSL-terminalen: `.env`, `docker compose up -d --build`, engångskoden och
   `http://localhost:3000`. På en egen Windows-dator kör du som din
   WSL-användare — servicekontot från steg 0 behövs inte där.

Att känna till:

- **Backup- och återställningsskripten är bash** (`scripts/*.sh`). Kör dem i
  WSL-terminalen, inte i PowerShell. Schemalägg den nattliga dumpen med cron
  inne i WSL, eller med Windows Schemaläggaren som anropar
  `wsl bash ~/Nav-ERP/scripts/backup-db.sh`.
- **Radbrytningar:** `.gitattributes` tvingar LF i `.sh`-filerna, så skripten
  fungerar även om repot klonas med Git för Windows.
- **Licens:** Docker Desktop är gratis för företag med färre än 250 anställda
  och under 10 miljoner USD i omsättning; större företag behöver en betald
  licens. Docker Engine installerad direkt i WSL har inga sådana villkor.
- Datorn måste vara igång för att systemet ska nås, och portarna är bundna
  till `127.0.0.1` på samma sätt som på Linux — se [Brandvägg](#4-brandvägg).

### Uppdatera en befintlig installation

Är Nav installerat med installationsskriptet:

```bash
sudo nav uppdatera
```

Det tar en säkerhetskopia, byter till den senaste versionstaggen, hämtar dess
färdigbyggda images och startar om. En installation för hand uppdateras med:

```bash
git pull
docker compose up -d --build
```

Nya migrationer körs automatiskt när `api` startar — inget separat steg.

**Säkerhetsuppdateringar** av Node.js, Alpine och Postgres kommer inte med
`apt upgrade` på värden — de finns i basimagerna. Bygg därför om med
`--pull` med jämna mellanrum (t.ex. en gång i månaden), även när koden inte
har ändrats:

```bash
docker compose pull postgres
docker compose build --pull
docker compose up -d
```

`api` och `web` körs som den oprivilegierade användaren `node` i
containrarna, utan Linux-capabilities och med `no-new-privileges`; `api`
har dessutom ett skrivskyddat filsystem. Ge bara administratörer
medlemskap i gruppen `docker` på servern — det är i praktiken root-behörighet.

**Uppgraderar du från en version före 2026-10-14** stod databasens lösenord
`erp_dev_password` fast i `docker-compose.yml`. Nu läses det från `.env`,
och Postgres använder `POSTGRES_PASSWORD` bara när volymen skapas — en
befintlig databas behåller sitt gamla lösenord. Gör därför ett av följande
innan `docker compose up`:

- behåll lösenordet: lägg till `POSTGRES_PASSWORD=erp_dev_password` i `.env`
  (porten är numera bunden till `127.0.0.1`), eller
- byt lösenordet i databasen och skriv samma värde i `.env`:

  ```bash
  docker compose exec postgres psql -U erp -d erp -c "ALTER USER erp PASSWORD 'nytt-lösenord'"
  ```

  Byt du lösenordet behöver `npm run dev:api`/`db:migrate` på servern
  `DATABASE_URL` med det nya lösenordet.

**Uppgraderar du till 0.8.33 eller senare från en äldre version** behöver
`.env` en ny rad innan `docker compose up` — Compose vägrar annars starta:

```bash
echo "SECRETS_KEY=$(openssl rand -hex 32)" >> .env
```

Spara en kopia av nyckeln utanför servern (se ovan). Vid första starten
krypterar `api` de nycklar och lösenord som redan är sparade; inget behöver
skrivas in igen.

Har din `.env` raden `NODE_ENV=development` (den stod i äldre versioner av
`.env.example`), ta bort den — annars körs containrarna i utvecklingsläge
och sessionskakan blir inte `Secure` ens bakom HTTPS.
Inget `docker compose down` behövs längre: stacken har varken
källkods-mountar eller anonyma `node_modules`-volymer kvar, så
`--build` ensamt bygger färska images med färsk kod och färska beroenden
och ersätter containrarna med dem.

### Flytta en befintlig installation till en ny server

Eftersom all data — även uppladdade ritningar, underlag, arkiverade fakturor och
företagslogotypen — ligger i Postgres räcker en databasdump för att flytta hela ERP:en.

**På den gamla servern** — ta en färsk säkerhetskopia, antingen i appen
(**System → Säkerhetskopiering → Ladda ner säkerhetskopia**) eller på servern
(`scripts/backup-db.sh`, dumpen hamnar i `~/backups/nav-erp/`). Kopiera
`.sql.gz`-filen till den nya servern.

**På den nya servern** — installera Docker och skapa servicekontot (se
[steg 0](#0-installera-docker-och-skapa-ett-servicekonto)), sätt upp stacken
som `naverp` och återställ dumpen:

```bash
git clone https://github.com/ubbe76/Nav-ERP.git && cd Nav-ERP
cp .env.example .env && chmod 600 .env   # sätt POSTGRES_PASSWORD, JWT_SECRET, SECRETS_KEY, WEB_ORIGIN
docker compose up -d --build
scripts/restore-db.sh erp-2026-07-20_0230.sql.gz
```

`restore-db.sh` läser in både schema och data ur dumpen, så du behöver inte köra
`migrate` separat. Att `api`-containern redan migrerat den tomma databasen vid
start gör ingen skada — skriptet rensar både `public`- och `drizzle`-schemat
innan det läser in dumpen, så det den skapade ersätts i sin helhet. Observera att ett nytt
`JWT_SECRET` gör gamla inloggningssessioner och OAuth2-klienttokens ogiltiga —
användare loggar in igen och konfiguratorns klienttokens hämtas på nytt.
Använd **samma `SECRETS_KEY`** som på den gamla servern: dumpen innehåller
API-nycklarna och lösenorden krypterade med den. Med en ny nyckel läses de
som tomma och måste skrivas in igen under System.

### Begränsningar att känna till

`restart: unless-stopped` i `docker-compose.yml` startar om containrar som
kraschar. Volymen `erp_postgres_data` säkerhetskopieras inte i sig — använd
[`scripts/backup-db.sh`](scripts/backup-db.sh) via cron för nattliga
`pg_dump`-dumpar (30 dagars historik som standard). Lägg raden i
servicekontots crontab (`crontab -e` som `naverp`), så hamnar dumparna i
`/home/naverp/backups/nav-erp/`:

```
30 2 * * * /home/naverp/Nav-ERP/scripts/backup-db.sh >> /home/naverp/backups/nav-erp/backup.log 2>&1
```

Återställ med
`gunzip -c dump.sql.gz | docker compose exec -T postgres psql -U erp -d erp`.

De nattliga dumparna ligger på **samma disk** som databasen. Bokföringslagen
kräver att räkenskapsinformationen bevaras på ett betryggande sätt i sju år,
så sätt också upp den **krypterade externa säkerhetskopian** (gpg + valfritt
rclone-mål, med årsarkiv som innehåller räkenskapsårets SIE-fil):

```bash
scripts/offsite-backup-setup.sh
```

Se manualens kapitel [Drift & utveckling](docs/manual/drift-utveckling.md#krypterad-extern-backup-bokforingslagen)
för detaljer, återställning och krav på förvaringsort.

## Status

**Version 0.8.45 — inte redo för produktion**, se varningen överst. En tidig version (0.x) är till för den som vill prova systemet och ge återkoppling. Funktionerna nedan är
byggda och testade, men systemet har ännu inte använts i skarp drift.

Backend (Fas 1–5 enligt byggordningen) är klart, testat och kör: Article/BOM,
Stock, grundläggande auth (sessionscookie), Purchase, Sales, Manufacturing,
TimeReport (inkl. stämpling/närvaro), Payroll (frånvaro, övertid/OB, tidattest
och löneunderlag/PAXml-export), Costing, Economy (grundbokföring,
automatkontering, kund-/leverantörsreskontra, moms och ekonomirapporter),
Import (CSV-/Excel-import av register, med nedladdningsbara Excelmallar och
förklaring per kolumn), System, Mail (SMTP-utskick +
PDF-generering) samt ett publikt OAuth2 client-credentials-API för en extern
konfigurator. Frontend har in-/utloggning
(inkl. engångsregistrering av första admin-kontot på `/register`), en
Översikt-dashboard byggd kring materialflödet (inköp → lager → tillverkning →
försäljning) med bevakningslista, där varje användare väljer sina egna kort
(veckans leveranser och inleveranser, beläggning, fakturor, offerter,
avvikelser m.fl.), sidan **Aviseringar** (negativa saldon,
försenade ordrar, förfallna fakturor, offerter att följa upp m.fl.,
grupperade per område, med valfri daglig sammanställning per e-post), en ram med ikonlist och modulpanel,
flikar per funktion och lista och kort, modulhubbar med grupperade listkort, och modul-UI för hela byggordningen.
Alla registerlistor har serversidig fritextsökning, filtrering och
paginering (`?search/filter/limit/offset` → `{ rows, total }`), så
registren skalar till tusentals poster; artikelval i order- och
BOM-formulär görs med en sökbar artikelväljare i stället för dropdowns.
Alla register och strukturer är fullt redigerbara i efterhand:

- **Artikelregister** — lista/skapa/redigera (inkl. artikelnummer, typ och
  fantomflagga), varugrupper (1–4-siffrig kod, styr kontering och
  momssats), artikelkoder för urval och gruppering, artikelkort med flikar
  för Struktur (BOM, redigerbara rader med cykelskydd), Rutt (redigerbara
  operationer), lagersaldo, kalkyl (för-/efterkalkyl-underlag och
  **Pröva påslag**) och
  **filer** (ritningar i PDF/JPEG/PNG, max 20 MB, som följer med
  TO-utskriften och kan bifogas i ordermejl); **flikarna anpassas efter
  artikeltyp** — Beredning visas bara för tillverkade artiklar, medan köpta
  och tjänsteartiklar i stället får en **Inköp-flik** med redigerbar
  leverantörskatalog (pris, valuta, ledtid och leverantörens artikelnummer
  per leverantör, en huvudleverantör) samt läs-loggar för inleveranser,
  inköpspriser och leverantörsfakturor; artikelregistret kan **CSV-importeras**
  (admin, egen guide med kolumnmappning, förhandsgranskning
  och atomiskt genomförande — samma flöde som leverantörs- och kundimporten);
  artikeln har även **extra benämning** (flerradig, utskrivbar på valda
  dokument), **säkerhetslager** för inköps- och tillverkningsförslagen, **Pos.** på
  strukturraden och **cykeltid** och **transportkostnad** (lego) på
  operationen; **Streckkod (EAN)** på artikeln, **etiketter** för artiklar
  och lagerplatser (A4-ark eller etikettskrivare, Code 128 eller QR) och
  **prishistorik** för standardkostnad, försäljningspris och
  leverantörskatalog; **material** (Artiklar → Material) med fysisk
  densitet och stålhandelns **handelsdensitet**, hämtade ur **Navs
  materiallista** (omkring 160 material som är vanliga i svenska
  verkstäder: stål, rostfritt, gjutjärn, aluminium, koppar och mässing,
  plast och gummi, på svenska) eller egna, och leverantörens egen
  handelsdensitet,
  och materialens **andra beteckningar** i andra länders standarder
  (AISI 304, SS 2333 …), sökbara överallt där material väljs;
  artikelns **form och mått** (plåt, stång, rör — fyrkantrör efter KKR,
  VKR eller precisionsrör — eller balk med katalogens vikt per meter)
  ger teoretisk och verklig vikt; en **plåtdetalj** får sin area ur den
  utbredda plåtens **DXF-fil**, och inköpsraden visar vikten och
  **priset per kg**
- **Inköp** — leverantörer med leverantörskort (flikar Allmänt /
  Villkor & frakt / Kontakter: adress med postnummer/postort,
  organisationsnummer, VAT-nummer, leverans-/betalningsvillkor, speditör
  med kundnummer, samt flera kontakter med huvudkontaktsmarkering) och
  **CSV-import av leverantörer** (admin),
  **förfrågningar** (RFQ med egen FO-nummerserie: utkast → skickad →
  besvarad → beställd, konverteras till inköpsorder med raderna
  kopierade) och inköpsorder med fullt statusflöde (utkast → bekräftad →
  mottagning → stängd); orderrader kan läggas till, ändras och tas bort
  ända tills ordern är helt mottagen (antal spärras mot redan mottaget);
  **inleveransrutin** som rapporterar mottagning av hela ordern på en
  gång med beställt, mottaget och **rest** per rad och förifyllda
  restantal; **önskat** och **bekräftat leveransdatum** på ordern med
  möjlighet till eget datum per rad (planeringen räknar med det bekräftade
  före det önskade; önskat datum skrivs ut på inköpsorderns och förfrågans
  PDF; leverantörens bekräftelse — **Bekräftad av leverantör** Ja/Delvis/Nej —
  syns i inköpsorderlistan, och raderna bekräftas var för sig med
  **Bekräfta rader…**); ny förfrågan/inköpsorder kan skapas
  direkt från leverantörskortet; **leverantörsfakturor** (leverantörs-
  reskontra med egen LF-nummerserie och statusflöde utkast → godkänd →
  betald, där fakturarader kan IO-matchas mot inköpsorderrader med pris-
  och antalsavvikelse, och underlaget kan hämtas direkt från en inlevererad
  inköpsorder; momsen förifylls ur nettot och fakturan kan betalas till en
  annan leverantör än inköpsorderns; leverantörens faktura laddas upp som **underlag** (PDF/bild)
  redan vid registreringen och kan inte tas bort efter attest; listan visar
  var varje faktura står i betalningen — att betala, i betalfil, skickad
  till banken eller betald — och fakturorna betalas direkt från listan eller
  kortet); leverantörernas
  **e-fakturor via Peppol** hämtas färdigtolkade till Fakturainkorgen med
  originalet sparat; **avsändning till legoleverantör** med pallkort, en
  egen leveransadress på inköpsordern, **byt leverantör** på en
  inköpsorder som ännu inte tagits emot, **leverantörens ordernummer** på
  inköpsordern och **ordererkännanden**: leverantörens orderbekräftelse som
  PDF eller foto, från inköpsordern, en egen inkorg eller en egen
  e-postlåda, tolkas med regler eller AI och bekräftar ordern med
  leverantörens ordernummer och leveransdatum, och kan per rad föra det nya
  priset till leverantörskatalogen och artikelns standardpris; **påminnelser
  till leverantören** om ordererkännande eller leverans, en eller flera
  samtidigt; inköpsordern visar vad varje rad köps till och varnar när den
  kommer för sent för behovet
- **Försäljning** — kunder med kundkort (samma flikupplägg som
  leverantörskortet plus fliken **Adresser**: besöksadress på Allmänt,
  fakturaadress med **e-post för faktura**, en **fakturakund** när fakturan
  ska gå till en annan kund än beställaren, och flera valbara
  **leveransadresser** med förvaldsmarkering) och **kundens artikelnummer**
  (utskrivet som "Ert art.nr" på dokumenten), **CSV-import av kunder** (admin, samma guide som leverantörs- och artikelimporten),
  offert/order med fullt
  statusflöde (offert → bekräftad → tillverkning → levererad →
  fakturerad); ordern bär **kundens ordernummer**, **referens** och vald
  **leveransadress** (redigerbara på orderkortet tills levererad,
  utskrivna som "Ert ordernummer"/"Er referens" och leveransadressblock
  på offert/orderbekräftelse och plocklista; en ny leveransadress kan
  skrivas in direkt på ordern, som engångsadress eller sparad på kunden); orderrader redigerbara
  tills ordern är levererad (antal spärras mot redan levererat) och med
  eget **leveransdatum** per rad, där samma artikel får ligga på flera
  rader; kund- och leverantörsdokumenten skrivs på **svenska eller
  engelska** efter motpartens **Språk**;
  **utleveransrutin** som rapporterar leverans av hela ordern på en
  gång (med **rest** per rad, saldot **I lager** och radens
  tillverkningsorder, och en varning innan något levereras som inte är
  tillverkat) och skapar följesedel, med utskrivbar **plocklista** (PDF med restantal och
  lagerplatssaldon per artikel), **pallkort** per följesedel (streck- eller
  QR-kod, eget antal per kolli), **tillåten överleverans** (systemets förval
  eller per kund) och möjlighet att **ångra en utleverans**
  per leveransrad så länge den inte är fakturerad; ny offert eller kundorder (skapas
  direkt som bekräftad) från kundkortet eller listan; offerter med
  **giltighetstid** som kan markeras **Förlorad** med förlustorsak; **byt kund**
  på offert och order innan något levererats eller fakturerats; kundpriser med
  **ställpris** som läggs på ordern som en egen ställkostnadsrad; **påslag per
  varugrupp, kund eller order** som ger ett **Kalkylpris** ur artikelns
  förkalkyl när kunden saknar kundpris och prislistepris (ett ändrat
  orderpåslag räknar om priskedjans rader efter bekräftelse, handskrivna
  priser ändras aldrig); kundfakturor med
  prislistor/kundpriser, och **utfärdade fakturor och påminnelser
  arkiveras som PDF** exakt som de skickades; **e-faktura via Peppol**
  (Peppol BIS Billing 3, faktura och kreditfaktura till företagskunder i
  Sverige och utomlands i fakturans valuta, skickad via accesspunkten
  B2Brouter automatiskt vid Utfärda eller med **Skicka e-faktura** på
  fakturakortet, med leveransstatus på fakturan); **frakt** från
  följesedeln: transport bokad via en förmedlare — **Sendify**, **nShift**
  eller **Shipmondo**, med förmedlarens priser eller företagets egna avtal —
  med prisjämförelse, fraktsedel och spårning, eller registrerad som
  **Eget fraktsätt** (egen bil, kunden hämtar, eget avtal) med speditör ur
  registret; frakten faktureras som en fraktrad
- **Grunddata** — delade register för leveransvillkor (förifyllbara med
  Combiterms), betalningsvillkor och speditörer, nåbara från både Inköp
  och Försäljning; villkoren ligger också på förfrågan, inköpsorder och
  offert/kundorder (snapshotas från partnern vid skapandet, redigerbara
  på dokumentkortet och utskrivna på PDF:erna)
- **Tillverkning** — resurser (maskiner/personal med timkostnad) och
  **alternativa resurser** per operation (beläggningen och
  Leveranstidskontrollen föreslår ett alternativ när ordinarie är full),
  **resursens operationer** — alla artiklars operationer på en resurs, där
  **Byt resurs** flyttar valda operationer till en annan resurs, också på
  öppna tillverkningsordrar —, en **rapporteringslogg** med alla
  tillverkningsordrars rapporteringar att filtrera och exportera,
  tillverkningsorder med fullt statusflöde (planerad → frisläppt → pågår →
  klar → stängd), **strukturkomponenter kopplade till operationer** som
  dras automatiskt från lagret när operationen avrapporteras — för
  antal OK **+ kasserat** (kassation med obligatorisk orsak loggas per
  operation och rapporteras vid varje utstämpling i terminalen eller
  från TO-kortet; överrapportering drar mer), **utskrivbar TO**
  (PDF med operationer, material, signaturkolumner och artikelns
  ritningar inbakade), material och operationer som kan **ändras på en
  skapad order** utan att artikelns beredning rörs, efterkalkyl (lönen till
  resursens timkostnad den arbetsdagen) med **avvikelseanalys** mot orderns
  egen kalkyl,
  **legoinköp och förfrågningar** direkt från orderns legooperation (dagen
  godset ska vara tillbaka räknas bakåt från färdigdatumet); **föreslaget färdigdatum** på ny
  tillverkningsorder (arbetsdagen före artikelns första otäckta behov);
  härledd **koppling till halvfabrikatens ordrar** (**Täcks av** och
  **Går till** på TO-kortet, märket **Halvfabrikat sent**, **Flytta
  halvfabrikaten** och **Skapa saknade halvfabrikat**);
  **Inköpsförslag** (under Inköp: köpta artiklar och lego) och
  **Tillverkningsförslag** (under Tillverkning) ur samma behovsberäkning, med
  **tidsfasade** orderförslag (ett förslag per behovsvecka med senaste dag
  att beställa eller starta utifrån **ledtiden**), **prognos** för prognosstyrda artiklar (snittet av
  förbrukningen eller ett eget antal per månad, förbrukad av order) och
  **Skapa ordrar** (resultatet
  återanvänds en minut, **Uppdatera** räknar om), **artikelöversikt**
  med lagersaldo och löpande disponibelt antal, beläggning per
  resurs, vecka eller dag och **produktionsplanering per dag**
  (operationerna planeras på resursernas lediga kapacitet dag för dag med
  **Planera**, nästa operation nästa arbetsdag plus kötid, flyttas till en
  dag och låses för hand, och en ny tillverkningsorder planeras direkt);
  **körplan** per resurs och dag där arbetsledaren ordnar dagens arbeten;
  **Leveranstidskontroll** på kundordern räknar fram tidigaste
  leveransdatum ur lager, inköp och kapacitet, svarar om orderns
  leveransdatum och kundens **önskade leveransdatum** håller (med marginal
  eller arbetsdagar sent och vad som begränsar) och kan skapa
  tillverkningsordrarna för det som saknas, med färdigdatum mot kundens datum; **Skapa det som saknas** på
  kundordern och tillverkningsordern skapar tillverkningsordrar, inköp och
  lego i ett svep, och fliken **Försörjning** på kundordern samlar det som
  saknas, är sent eller inte skickat; artikelns **Styrning** avgör om den
  köps och tillverkas mot order eller fylls på mot lager
- **Tidrapportering & personal** — **stämpelterminal** (helskärmsvy för en
  delad skärm i verkstaden: närvarostämpling kom/gå med sifferknappsats,
  in-/utstämpling på order/operationer som materialiserar tidrapporter,
  ATF-uttag; valfri **kod på 4 siffror** efter anställningsnumret;
  **meddelanden** på en anslagstavla för alla och till enskilda anställda,
  som kvitterar eller svarar i terminalen; valfri uppdelning av tiden i **Ställ** och **Produktion**
  med **Ställ klart**; valfritt krav på **anledning vid sen ankomst och tidig
  hemgång** och val mellan utbetald och sparad övertid vid Gå hem; gå hem pausar pågående arbeten så att bortavaron inte
  räknas in i rapporterad tid; planerat, klart och **kvar** visas per
  operation), manuella
  tidrapporter, personalregister med personalkort (kontakt-, anställnings-
  och löneuppgifter, schema och ATF-saldo), **scheman & kalendrar**
  (dagsscheman med raster/pauser, veckoscheman, helgdagar med förifyllda
  svenska helgdagar; standardschema per anställd med kalenderöverstyrning
  per vecka eller enskild dag och valfri **utjämning av ATF och
  inarbetning** i veckoschemat — veckans sista arbetsdag blir kortare och
  förlängs i veckor med helgdag eller sjuk-/VAB-dagar), **ATF**
  (arbetstidsförkortning med intjäning i minuter/vecka, tidbank eller
  veckouttag per anställd), **radering eller anonymisering** av en
  anställd (GDPR),
  **produktionsgrupper** som kopplar personal och resurser samt, under
  **Personal & lön**, **löneunderlaget**: frånvarohantering
  (frånvarokoder mappade mot lönearter, registrering per anställd/dag),
  **Stämplingar** där en anställds närvaro, frånvaro och arbete en dag
  rättas på ett ställe (arbetet ända ner till antalet på
  tillverkningsordern), tider som fylls i som tt:mm,
  automatisk beräkning av övertid/mertid och OB ur schema mot närvaro,
  **tidattest med periodlåsning** (arbetsledaren attesterar per anställd
  och period, en låst period spärrar ändringar), löneunderlagsrapport per
  anställd och löneperiod som PDF/CSV, samt **PAXml-export** mot externa
  lönesystem
- **Lager** — saldon över alla artiklar, redigerbara lager/lagerplatser
  (fasta eller tillfälliga) med automatisk reservplats `***` (inflöden utan
  vald plats bokförs på artikelns huvudplats, annars på första alternativa
  plats, annars `***`; utleverans och materialuttag tas där saldot finns, i
  ordningen huvudplats, alternativa platser, övriga), **spärrade
  lagerplatser** för karantän (saldot räknas inte i planeringen och tas
  aldrig automatiskt, men värderas som vanligt), ett lagerplatsregister med
  sök och saldo per plats, transaktionslogg (inflödesrader
  bär inköpskostnaden `unit_cost` i SEK), inventering (som kan bokföras per
  dagen då underlaget skapades), **spårbarhet** med batch- eller
  serienummer per artikel (utgångsdatum och FEFO, serienummer ur egna
  serier vid inleverans eller utleverans, batch och nummer på följesedel,
  pallkort och faktura, och sidan Spårbarhet bakåt till leverantören och
  framåt till kunden), **skanning** med
  handskanner eller mobilens kamera (Lager → Skanna, även GS1-koder med
  batch, serienummer och utgångsdatum, och räkning av
  artiklarna i inleverans, plock/utleverans och inventering), **import av
  lagersaldon**, **ABC-analys** på förbrukningsvärde samt
  **lagervärdering** (`/lager/vardering`, administratörer): lagrets värde
  per valfritt datum med fyra metoder — standardpris, senaste inköp,
  vägt snitt eller FIFO — uppdelat per varugrupp eller artikelkod och nedladdningsbart som PDF
- **Ekonomi** (rättigheten Ekonomi) — full redovisning: **Kontoplan** med
  BAS-seedning i ett klick, **Räkenskapsår** med automatiskt genererade
  perioder och låsning, **Verifikat** i egna verifikatserier (bokförs
  append-only, kan omföras, utskrivbara som verifikatlista), härledd
  **Huvudbok** (enkonto eller kontointervall), **automatkontering** som
  bokför kund- och leverantörsfakturor direkt vid fakturering styrd av
  **konteringsregler** (varugrupp + momskod mot standardkonton), kund-
  och leverantörsreskontra med betalningsregistrering (OCR-matchning,
  tolerans, kvittning) och betalningspåminnelser, **Momsrapport** per
  månad/kvartal med Skatteverkets rutor och bokförd momsomföring, härledda
  **Balansräkning** och **Resultaträkning**, **Anläggningsregister** med
  planenliga avskrivningar, **Bokslut** (en guide i sex steg som stänger
  räkenskapsåret, med lagerförändring och produkter i arbete) samt **SIE-filer** (SIE4-export per räkenskapsår och
  import av ingående balanser). Anpassat efter **bokföringslagen**:
  **underlag** (kvitto, kontoutdrag) kan bifogas verifikat, och bokförda
  verifikat, deras rader och underlag samt arkiverade fakturor skyddas av
  en **spärr i databasen** mot ändring och radering — rättelser görs med
  omföring
- **E-post & dokument** — utgående e-post via extern SMTP-server
  (konfigureras under Systeminställningar med testmejl-knapp):
  förfrågningar, inköpsordrar, offerter och orderbekräftelser mejlas som
  PDF-bilagor (pdfkit, med företagsuppgifter och logotyp) direkt från
  korten, med statuskoppling (förfrågan → skickad, inköpsorder →
  bekräftad, orderbekräftelse bekräftar offerten — endast när utskicket
  lyckas), valbara ritningsbilagor (artikelfiler), nedladdningsbara
  PDF:er, utskickshistorik per kort och en central e-postlogg med
  omskick av misslyckade utskick; **e-postmallar** och en **e-postsignatur**
  med företagets logotyp per användare under Mina inställningar
- **Rapporter** — bland annat **orderförteckning** för kundorder och
  inköp (ordervärde och restvärde per order eller rad, som PDF och CSV),
  **offertuppföljning** (hit rate i antal och värde), marginal,
  **kalkylutfall** mot förkalkylen och som **avvikelseanalys** (pris,
  mängd, ställtid, stycktid och påslag per order, artikel eller resurs)
  samt **produkter i arbete** per valfritt datum (administratörer, som PDF)
- **System** (admin) — företagsinformation med logotyp, nummerserier
  (även för **artikelnummer**, med egna serier per varugrupp),
  användare och behörighetsgrupper (med konton för **endast läsning**),
  API-klienter (OAuth2) för integrationer, **tillägg** (externa
  program med egen API-nyckel som får signerade webhooks och kan visa
  egna sidor och flikar i Nav, se [exemplet](examples/nav-plugin-exempel/)),
  **egna färgteman**, e-postlogg, samt
  systeminställningar (t.ex. parallella stämplingar, ATF-intjäning och
  E-post/SMTP)
- **Gränssnitt** — svenskt webbgränssnitt med färgtemana **Ljust**,
  **Mörkt** och **Dracula** och egna teman (all text klarar WCAG AA i
  alla teman — även egna teman kontrolleras); en egen **mobildel** för
  telefon och surfplatta med inleverans, utleverans, inköps-, kund- och
  tillverkningsorder, artikel och saldo, flytt, rapportering och **stämpling av arbeten** (närvaro
  stämplas bara på terminalen; på surfplattan står listan bredvid ordern, och
  hela Nav öppnas per användare och enhet); ett **översiktsfönster** som följer
  klicken i förslagen och Dagplan, och översikter för inköps-, kund-
  och tillverkningsorder; en ram som i
  ett program med **ikonlist och modulpanel**, **flikar per funktion** och
  **lista och kort** (en smal lista bredvid dokumentet för tio register),
  dokumentkort där huvudet ändras direkt och nya rader skrivs in sist i
  radlistan, och en sammanfattning av artikeln bredvid artikelregistret;
  egna **favoriter** i menyn och grupperade per modul på Översikten — även
  förvalda per behörighetsgrupp och genvägar som **+ Ny kundorder**;
  **meddelanden** mellan användarna med kuvert i toppremsan, en tråd per
  konversation och en valfri länk till sidan man står på
- **Hjälp** — inbyggd användarmanual på `/hjalp` (renderad från
  [`docs/manual/`](docs/manual/) och publicerad på
  [naverp.se/hjalp](https://naverp.se/hjalp/)) med kapitel för alla rutiner
  och inställningar och **sökning** i alla kapitel

Se
[`docs/architecture.md`](docs/architecture.md#8-byggordning--faser) för
full byggordning och [`TODO.md`](TODO.md) för det som återstår.

## Återkoppling och bidrag

Nav|ERP är en tidig version (0.x), och återkoppling från dig som provar är det som
hjälper mest:

- **Fel och förslag:** öppna ett [ärende](https://github.com/ubbe76/Nav-ERP/issues/new/choose)
  med mallen Felrapport eller Förslag.
- **Säkerhetsbrister:** rapportera privat enligt [SECURITY.md](SECURITY.md) —
  aldrig i ett öppet ärende.
- **Kod:** pull requests är välkomna, se [CONTRIBUTING.md](CONTRIBUTING.md).

## Licens

Copyright © 2026 Urban Källefors

nav | ERP är fri programvara: du kan sprida den och/eller ändra den under
villkoren i GNU General Public License, publicerad av Free Software
Foundation, antingen version 3 av licensen eller (efter ditt val) valfri
senare version. Programmet sprids i hopp om att det ska vara användbart,
men UTAN NÅGON GARANTI; inte ens underförstådd garanti om SÄLJBARHET eller
LÄMPLIGHET FÖR ETT VISST ÄNDAMÅL. Se [`LICENSE`](LICENSE) för den
fullständiga licenstexten (SPDX: `GPL-3.0-or-later`).

### Tredjepartsinnehåll

- **Dracula** — färgtemat *Dracula* i webbens temaväljare bygger på
  [Dracula-paletten](https://draculatheme.com) och används under
  MIT-licensen, © 2023 Dracula Theme. Licenstexten finns i
  [`licenses/Dracula-MIT.txt`](licenses/Dracula-MIT.txt).
- **Liberation Sans** — typsnittet som bäddas in i alla PDF-dokument
  (`apps/api/assets/fonts`, version 2.1.5 från
  [liberationfonts/liberation-fonts](https://github.com/liberationfonts/liberation-fonts))
  är © 2010 Google Corporation och © 2012 Red Hat, Inc. och används under
  SIL Open Font License 1.1. Licenstexten finns i
  [`apps/api/assets/fonts/LICENSE`](apps/api/assets/fonts/LICENSE).
- **Space Grotesk** och **Figtree** — webbens rubrik- och brödtextsnitt
  (`apps/web/app/fonts`, variabla woff2 ur
  [google/fonts](https://github.com/google/fonts)) är © 2020 The Space
  Grotesk Project Authors och © 2022 The Figtree Project Authors och används
  under SIL Open Font License 1.1. Licenstexterna finns bredvid filerna
  ([`OFL-SpaceGrotesk.txt`](apps/web/app/fonts/OFL-SpaceGrotesk.txt),
  [`OFL-Figtree.txt`](apps/web/app/fonts/OFL-Figtree.txt)).

## Historik

Projektet startades som ett scaffolding-paket avsett att bootstrap:as med
Claude Code CLI — se
[`docs/claude-code-getting-started.md`](docs/claude-code-getting-started.md)
för den ursprungliga onboarding-guiden.
