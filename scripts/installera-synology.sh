#!/usr/bin/env bash
# Nav|ERP — install on a Synology NAS with Container Manager (DSM 7.2 or
# later). Turn on SSH in DSM (Control Panel → Terminal & SNMP), log in as an
# administrator and run:
#
#   curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-synology.sh | sudo bash
#
# or, to read it first:
#
#   curl -fsSL -o installera-synology.sh https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-synology.sh
#   less installera-synology.sh
#   sudo bash installera-synology.sh
#
# The Synology counterpart of scripts/installera-mac.sh (the user
# 2026-12-10, a DS723+: "Skapa skriptet nu"). What it does, in order:
#   1. checks the NAS (DSM 7.2 or later, processor, memory) and Container
#      Manager (running, with docker compose — an older Container Manager's
#      docker-compose v2 is linked in as the plugin),
#   2. finds the shared folder docker (Container Manager's) and installs in
#      docker/nav-erp, with the backups in docker/nav-erp-backups — on the
#      volume, where Hyper Backup reaches them; root's home is on DSM's small
#      system partition,
#   3. downloads the latest release as an archive — DSM has no git,
#   4. writes .env (as the other installers, plus NAV_BACKUP_DIR, which
#      nav.sh and backup-db.sh read),
#   5. pulls the prebuilt images and starts Nav — the containers start with
#      Container Manager after a restart (restart: unless-stopped),
#   6. takes a first backup and links the nav command,
#   7. shows the address, the one-time code, SECRETS_KEY and how to add the
#      nightly backup as a scheduled task in DSM: DSM documents no way to
#      create one from the command line, and it rewrites /etc/crontab itself.
#
# Runs as root: Container Manager's Docker is root's. DSM mixes BusyBox and
# GNU tools, so the script keeps to what both have — no sed -i, stat,
# readlink -f or sort -V (install-script.test.ts checks).
#
# Options (all optional):
#   --version <version>    a given version (v0.8.45), not the latest
#   --adress <adress>      the address users open (http:// and the port are added)
#   --port <nummer>        the web's port on the NAS (default 3000)
#   --katalog <mapp>       where Nav is installed (default <volume>/docker/nav-erp)
#   --ja                   no questions: the defaults
#   --hjalp                this help
# Environment (tests): NAV_ARCHIVE_URL (the archive, {ref} = the version),
# NAV_RELEASES_API (the latest-release lookup), NAV_IMAGE_TAG (the image
# version), NAV_IMAGES_TAR (images loaded with `docker load` before the pull).
set -euo pipefail

LOG=/var/log/nav-installera.log
MIN_MEMORY_MB=1800     # a 2 GB model reports about 1.9 GB
MIN_DISK_GB=10         # the images (about 1 GB a version) and the database
DEFAULT_ARCHIVE_URL='https://github.com/ubbe76/Nav-ERP/archive/{ref}.tar.gz'
RELEASES_API=${NAV_RELEASES_API:-https://api.github.com/repos/ubbe76/Nav-ERP/releases/latest}
CM_DIR=/var/packages/ContainerManager

NAV_DIR=""
NAV_REF=""
ADDRESS=""
PORT=""
ASSUME_YES=0
DOCKER_SHARE=""

# Container Manager's docker (linked into /usr/local/bin, which sudo's PATH
# may lack) and DSM's own tools (synopkg).
PATH="$PATH:/usr/local/bin:/usr/local/sbin:$CM_DIR/target/usr/bin:/usr/syno/bin:/usr/syno/sbin"

# --- Output -----------------------------------------------------------------

if [ -t 1 ]; then
  BOLD=$'\e[1m'; GREEN=$'\e[32m'; YELLOW=$'\e[33m'; RED=$'\e[31m'; RESET=$'\e[0m'
else
  BOLD=""; GREEN=""; YELLOW=""; RED=""; RESET=""
fi
step() { printf '\n%s==> %s%s\n' "$BOLD" "$1" "$RESET"; echo "==> $1" >> "$LOG"; }
ok() { printf '    %s✓%s %s\n' "$GREEN" "$RESET" "$1"; echo "ok: $1" >> "$LOG"; }
note() { printf '    %s\n' "$1"; echo "    $1" >> "$LOG"; }
warn() { printf '    %s!%s %s\n' "$YELLOW" "$RESET" "$1"; echo "varning: $1" >> "$LOG"; }
die() {
  printf '\n%sInstallationen avbröts:%s %s\n' "$RED" "$RESET" "$1" >&2
  echo "AVBRUTEN: $1" >> "$LOG"
  printf 'Allt som hände står i %s.\n' "$LOG" >&2
  exit 1
}

# Runs a command with its output in the log only; on failure shows the end
# of the log and stops. Its input is /dev/null, so it never eats what the
# user types ahead for the next question.
run() {
  local what=$1
  shift
  echo "\$ $*" >> "$LOG"
  if ! "$@" < /dev/null >> "$LOG" 2>&1; then
    printf '\n%sDet här gick inte:%s %s\n' "$RED" "$RESET" "$what" >&2
    tail -n 20 "$LOG" | sed 's/^/    /' >&2
    die "$what misslyckades."
  fi
}

in_nav() { (cd "$NAV_DIR" && "$@"); }

# --- Questions --------------------------------------------------------------
# Read from /dev/tty: with `curl … | sudo bash` the script itself is on
# stdin. No terminal (or --ja) = the default.

have_tty() { [ "$ASSUME_YES" = 0 ] && { : < /dev/tty; } 2> /dev/null; }

ask() { # ask "Fråga" "förval" → the answer on stdout
  local question=$1 default=$2 answer=""
  if have_tty; then
    printf '    %s [%s]: ' "$question" "$default" > /dev/tty
    IFS= read -r answer < /dev/tty || answer=""
  fi
  echo "${answer:-$default}"
}

confirm() { # confirm "Fråga" ja|nej → status 0 for yes
  local question=$1 default=$2 answer=""
  if have_tty; then
    local hint="J/n"
    [ "$default" = nej ] && hint="j/N"
    printf '    %s [%s]: ' "$question" "$hint" > /dev/tty
    IFS= read -r answer < /dev/tty || answer=""
  fi
  answer=$(printf '%s' "${answer:-$default}" | tr '[:upper:]' '[:lower:]')
  case "$answer" in j | ja | y | yes) return 0 ;; *) return 1 ;; esac
}

# --- Options ----------------------------------------------------------------

usage() {
  cat << 'HELP'
Installerar Nav|ERP på den här Synology-NAS:en (med Container Manager).

  sudo bash installera-synology.sh [val]

  --version <version>    en viss version (v0.8.45) i stället för den senaste
  --adress <adress>      adressen användarna öppnar, t.ex. 192.168.1.20
  --port <nummer>        webbens port på NAS:en (förval 3000)
  --katalog <mapp>       var Nav installeras (förval <volym>/docker/nav-erp)
  --ja                   inga frågor — förvalen gäller
  --hjalp                den här hjälpen
HELP
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version) NAV_REF=${2:?--version behöver en version}; shift 2 ;;
    --adress) ADDRESS=${2:?--adress behöver en adress}; shift 2 ;;
    --port) PORT=${2:?--port behöver ett portnummer}; shift 2 ;;
    --katalog) NAV_DIR=${2:?--katalog behöver en mapp}; shift 2 ;;
    --ja) ASSUME_YES=1; shift ;;
    --hjalp | --hjälp | -h | --help) usage; exit 0 ;;
    *) echo "Okänt val: $1 (se --hjalp)" >&2; exit 2 ;;
  esac
done

# --- 1. The NAS -------------------------------------------------------------

[ -f /etc.defaults/VERSION ] && [ -d /usr/syno ] || {
  echo "Det här skriptet är för en Synology NAS med DSM. På en Linux-server:" >&2
  echo "  curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh | sudo bash" >&2
  exit 1
}
[ "$(id -u)" = 0 ] || {
  echo "Kör skriptet med sudo — Container Manager kräver administratörsrätt:" >&2
  echo "  curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-synology.sh | sudo bash" >&2
  exit 1
}
: > "$LOG"
chmod 600 "$LOG"
echo "Nav|ERP installation $(date '+%Y-%m-%dT%H:%M:%S%z')" >> "$LOG"

printf '%sNav|ERP — installation på Synology NAS%s\n' "$BOLD" "$RESET"
printf 'Skriptet installerar Nav på den här NAS:en för ert lokala nätverk.\n'

step "Kontrollerar NAS:en"

dsm_value() { sed -n "s/^$1=//p" /etc.defaults/VERSION | tr -d '"' | head -1; }
DSM_MAJOR=$(dsm_value majorversion)
DSM_MINOR=$(dsm_value minorversion)
DSM_VERSION=$(dsm_value productversion)
[[ "$DSM_MAJOR" =~ ^[0-9]+$ ]] && [[ "$DSM_MINOR" =~ ^[0-9]+$ ]] || die "Kan inte läsa DSM-versionen i /etc.defaults/VERSION."
if [ "$DSM_MAJOR" -lt 7 ] || { [ "$DSM_MAJOR" = 7 ] && [ "$DSM_MINOR" -lt 2 ]; }; then
  die "DSM ${DSM_VERSION:-$DSM_MAJOR.$DSM_MINOR} är för gammalt — Container Manager kräver DSM 7.2 eller senare. Uppdatera DSM (Control Panel → Update & Restore) och kör skriptet igen."
fi
MODEL=$( (sed -n 's/^upnpmodelname=//p' /etc/synoinfo.conf 2> /dev/null || true) | tr -d '"' | head -1)
ok "${MODEL:-Synology} med DSM ${DSM_VERSION:-$DSM_MAJOR.$DSM_MINOR}"

case "$(uname -m)" in
  x86_64 | amd64) ok "x86-processor (amd64)" ;;
  aarch64 | arm64) ok "ARM-processor (arm64)" ;;
  *) die "Processorn ($(uname -m)) stöds inte — Nav finns för x86 (amd64) och 64-bitars ARM (arm64)." ;;
esac

MEMORY_MB=$(awk '/^MemTotal:/ { printf "%d", $2 / 1024 }' /proc/meminfo)
if [ "$MEMORY_MB" -lt "$MIN_MEMORY_MB" ]; then
  warn "NAS:en har $MEMORY_MB MB minne — DSM och Nav behöver tillsammans minst 2 GB."
  confirm "Fortsätta ändå?" nej || die "För lite minne."
else
  ok "Minne $MEMORY_MB MB"
  [ "$MEMORY_MB" -ge 3500 ] ||
    note "Det räcker för Nav, men DSM och NAS:ens andra paket delar på minnet. Kör NAS:en mycket annat är mer minne bra."
fi

# --- Container Manager ------------------------------------------------------

step "Container Manager"
command -v docker > /dev/null 2>&1 ||
  die "Container Manager saknas. Installera det i DSM under Package Center (sök på Container Manager) och kör skriptet igen."
if ! docker info > /dev/null 2>&1; then
  note "Startar Container Manager…"
  synopkg start ContainerManager >> "$LOG" 2>&1 || true
  for _ in $(seq 1 40); do docker info > /dev/null 2>&1 && break; sleep 3; done
fi
docker info > /dev/null 2>&1 || die "Container Manager svarar inte. Starta det i Package Center och kör skriptet igen."

# `docker compose` came with Container Manager 24.0.2-1542. An older one has
# only the docker-compose program; a v2 is the same program as the plugin,
# so it is linked where the docker command looks for plugins.
link_compose_plugin() {
  local standalone
  standalone=$(command -v docker-compose 2> /dev/null || true)
  [ -n "$standalone" ] || return 0
  grep -Eq 'version v?2\.' <<< "$("$standalone" version 2> /dev/null || true)" || return 0
  mkdir -p /usr/local/lib/docker/cli-plugins
  ln -sf "$standalone" /usr/local/lib/docker/cli-plugins/docker-compose
}
docker compose version > /dev/null 2>&1 || link_compose_plugin
docker compose version > /dev/null 2>&1 ||
  die "Container Manager saknar docker compose. Uppdatera Container Manager i Package Center och kör skriptet igen."
CM_VERSION=$( (sed -n 's/^version=//p' "$CM_DIR/INFO" 2> /dev/null || true) | tr -d '"' | head -1)
ok "Container Manager ${CM_VERSION:+$CM_VERSION }är igång ($(docker --version | sed 's/,.*//'), Compose $(docker compose version --short 2> /dev/null || echo v2))"

# --- Where Nav goes ---------------------------------------------------------

step "Var Nav installeras"
if [ -z "$NAV_DIR" ]; then
  # Container Manager's shared folder, on whichever volume it was made.
  for share in /volume[0-9]*/docker; do
    if [ -d "$share" ]; then
      DOCKER_SHARE=$share
      break
    fi
  done
  [ -n "$DOCKER_SHARE" ] ||
    die "Hittar inte den delade mappen docker, som Container Manager skapar när det öppnas första gången. Öppna Container Manager i DSM, eller ange en mapp med --katalog /volume1/<delad mapp>/nav-erp."
  NAV_DIR=$DOCKER_SHARE/nav-erp
fi
NAV_DIR=${NAV_DIR%/}
# On a volume: DSM's system partition is a few GB and a DSM reinstall
# replaces it.
case "$NAV_DIR" in
  /volume[0-9]*/?*) ;;
  *) die "Installera Nav i en delad mapp på en volym (/volume1/…), inte på DSM:s systemdisk: $NAV_DIR" ;;
esac
[ -d "$(dirname "$NAV_DIR")" ] || die "Mappen $(dirname "$NAV_DIR") finns inte — skapa den delade mappen i DSM först."
BACKUP_DIR=$NAV_DIR-backups

if [ -f "$NAV_DIR/.env" ]; then
  installed=$(sed -n 's/^NAV_VERSION=//p' "$NAV_DIR/.env" | head -1)
  printf '\nNav är redan installerat i %s%s.\n' "$NAV_DIR" "${installed:+ (version $installed)}"
  printf 'Inget har ändrats. Uppdatera med:  sudo nav uppdatera\n'
  printf 'Se läget med:                       sudo nav status\n'
  exit 0
fi
if [ -e "$NAV_DIR" ] && [ -n "$(ls -A "$NAV_DIR" 2> /dev/null)" ] && [ ! -f "$NAV_DIR/scripts/installera-synology.sh" ]; then
  die "$NAV_DIR finns redan och är inte en installation av Nav. Välj en annan mapp med --katalog."
fi

# The images and the database live in Docker's own folder (@docker on the
# volume Container Manager was installed on).
DOCKER_ROOT=$(docker info --format '{{.DockerRootDir}}' 2> /dev/null || true)
[ -d "$DOCKER_ROOT" ] || DOCKER_ROOT=$(dirname "$NAV_DIR")
DISK_GB=$(df -Pk "$DOCKER_ROOT" | awk 'NR == 2 { printf "%d", $4 / 1024 / 1024 }')
if [ "$DISK_GB" -lt "$MIN_DISK_GB" ]; then
  warn "Bara $DISK_GB GB ledigt — programmet tar omkring 2 GB och databasen växer med tiden."
  confirm "Fortsätta ändå?" nej || die "För lite ledigt diskutrymme."
else
  ok "Ledigt på volymen $DISK_GB GB"
fi
ok "Nav installeras i $NAV_DIR, säkerhetskopiorna i $BACKUP_DIR"

# Compose names the project after the directory, and the database volume
# after the project: a volume left from an earlier installation in the same
# directory has another password and would stop the database.
PROJECT=$(basename "$NAV_DIR" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')
if docker volume inspect "${PROJECT}_erp_postgres_data" > /dev/null 2>&1; then
  die "Det finns redan en databas från en tidigare installation (Docker-volymen ${PROJECT}_erp_postgres_data). Behövs den inte: sudo docker volume rm ${PROJECT}_erp_postgres_data — eller installera i en annan mapp med --katalog."
fi

# A port someone listens on, any address — the kernel's own table (DSM's
# netstat and ss differ between versions) — or one a container publishes
# (Docker need not have a listening process for it).
port_busy() {
  local files=/proc/net/tcp
  [ -r /proc/net/tcp6 ] && files="$files /proc/net/tcp6"
  # shellcheck disable=SC2086 # two file names
  awk -v port="$(printf ':%04X' "$1")" '
    $4 == "0A" && substr($2, length($2) - 4) == port { busy = 1 }
    END { exit !busy }' $files && return 0
  grep -q ":$1->" <<< "$(docker ps --format '{{.Ports}}' 2> /dev/null || true)"
}
if [ -z "$PORT" ]; then
  PORT=3000
  if port_busy "$PORT"; then
    candidate=3001
    while port_busy "$candidate" && [ "$candidate" -lt 3100 ]; do candidate=$((candidate + 1)); done
    warn "Port 3000 används redan av ett annat program på NAS:en."
    PORT=$(ask "Port för Nav" "$candidate")
  fi
fi
[[ "$PORT" =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "Ogiltig port: $PORT"
port_busy "$PORT" && die "Port $PORT används redan av ett annat program. Välj en annan med --port."
ok "Port $PORT är ledig"
# The database's and the API's ports on the NAS's own loopback — DSM or a
# package may already have 5432. The next free one, no question.
free_port() {
  local port=$1
  while port_busy "$port" || [ "$port" = "$PORT" ]; do port=$((port + 1)); done
  echo "$port"
}
POSTGRES_PORT=$(free_port 5432)
API_PORT=$(free_port 4000)
[ "$POSTGRES_PORT" = 5432 ] || note "Port 5432 används redan (DSM:s eller ett pakets PostgreSQL?) — Navs databas får port $POSTGRES_PORT."
[ "$API_PORT" = 4000 ] || note "Port 4000 används redan — Navs API får port $API_PORT."

# --- The address users open -------------------------------------------------

detect_ip() {
  local ip
  ip=$(ip -4 route get 1.1.1.1 2> /dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit } }' || true)
  [ -n "$ip" ] || ip=$(ifconfig eth0 2> /dev/null | sed -n 's/.*inet \(addr:\)\{0,1\}\([0-9.]*\).*/\2/p' | head -1 || true)
  echo "${ip:-localhost}"
}

# Private (RFC 1918), CGNAT/Tailscale (100.64/10), loopback and link-local
# addresses — and names, which the script cannot judge — count as local.
is_public_ipv4() {
  local ip=$1 a b
  [[ "$ip" =~ ^([0-9]+)\.([0-9]+)\.[0-9]+\.[0-9]+$ ]] || return 1
  a=${BASH_REMATCH[1]}
  b=${BASH_REMATCH[2]}
  [ "$a" = 10 ] && return 1
  [ "$a" = 127 ] && return 1
  [ "$a" = 172 ] && [ "$b" -ge 16 ] && [ "$b" -le 31 ] && return 1
  [ "$a" = 192 ] && [ "$b" = 168 ] && return 1
  [ "$a" = 169 ] && [ "$b" = 254 ] && return 1
  [ "$a" = 100 ] && [ "$b" -ge 64 ] && [ "$b" -le 127 ] && return 1
  return 0
}

step "Adress"
NAS_IP=$(detect_ip)
if [ -z "$ADDRESS" ]; then
  note "Användarna öppnar Nav i webbläsaren på NAS:ens adress i ert nätverk."
  ADDRESS=$(ask "Adress (IP-adress eller namn)" "$NAS_IP")
fi
# Accept "192.168.1.20", "nas.lokal", "http://nas.lokal:3000" alike.
HOST=${ADDRESS#http://}
HOST=${HOST#https://}
HOST=${HOST%%/*}
HOST=${HOST%%:*}
[ -n "$HOST" ] || die "Ogiltig adress: $ADDRESS"
WEB_ORIGIN="http://$HOST:$PORT"
for ip in $HOST $NAS_IP; do
  if is_public_ipv4 "$ip"; then
    warn "NAS:en har en publik adress ($ip). Nav blir då nåbart från hela internet på port $PORT."
    note "Nav är gjort för det lokala nätverket. Nå det hellre på distans via ett privat nät som"
    note "Tailscale — se guiderna på naverp.se/guider/."
    confirm "Installera ändå?" nej || die "NAS:en har en publik adress."
    break
  fi
done
ok "Nav öppnas på $WEB_ORIGIN"

# --- 2. The program ---------------------------------------------------------

step "Hämtar Nav"
if [ -z "$NAV_REF" ]; then
  NAV_REF=$(curl -fsSL "$RELEASES_API" 2>> "$LOG" | sed -n 's/^ *"tag_name": *"\([^"]*\)".*/\1/p' | head -1 || true)
  [ -n "$NAV_REF" ] || die "Hittar ingen version av Nav — har NAS:en kontakt med internet?"
fi
# The images are tagged without the v (v0.8.45 ⇒ 0.8.45).
IMAGE_TAG=${NAV_IMAGE_TAG:-${NAV_REF#v}}
ARCHIVE_URL=${NAV_ARCHIVE_URL:-$DEFAULT_ARCHIVE_URL}
ARCHIVE_URL=$(printf '%s' "$ARCHIVE_URL" | sed "s#{ref}#$NAV_REF#g")
rm -rf "$NAV_DIR"
mkdir -p "$NAV_DIR"
echo "\$ curl $ARCHIVE_URL | tar -x" >> "$LOG"
curl -fsSL "$ARCHIVE_URL" 2>> "$LOG" | tar -xzf - -C "$NAV_DIR" --strip-components 1 2>> "$LOG" || {
  rm -rf "$NAV_DIR"
  die "Kunde inte hämta Nav $NAV_REF ($ARCHIVE_URL)."
}
# Versions before this script have no nav command for a Synology — refused
# rather than half installed.
[ -f "$NAV_DIR/scripts/installera-synology.sh" ] || {
  rm -rf "$NAV_DIR"
  die "Nav $NAV_REF är äldre än Synology-installationen och kan inte installeras med det här skriptet. Välj en nyare version med --version."
}
ok "Nav $NAV_REF i $NAV_DIR"

# --- 3. The settings (.env) -------------------------------------------------

step "Inställningar"
# The same alphabet as the api's own one-time codes (no 0/O, 1/I/L).
setup_code() {
  local alphabet=ABCDEFGHJKMNPQRSTUVWXYZ23456789 raw="" n
  for _ in $(seq 1 12); do
    n=$(od -An -N2 -tu2 /dev/urandom | tr -d ' ')
    raw="$raw${alphabet:$((n % ${#alphabet})):1}"
  done
  echo "${raw:0:4}-${raw:4:4}-${raw:8:4}"
}
# KEY=value in place of the template's line (or appended).
set_env() {
  local key=$1 value=$2 file=$NAV_DIR/.env
  if grep -q "^$key=" "$file"; then
    (umask 077 && awk -v key="$key" -v value="$value" 'BEGIN { FS = OFS = "=" } $1 == key { print key "=" value; next } { print }' "$file" > "$file.ny")
    cat "$file.ny" > "$file"
    rm -f "$file.ny"
  else
    printf '%s=%s\n' "$key" "$value" >> "$file"
  fi
}
SETUP_CODE=$(setup_code)
SECRETS_KEY=$(openssl rand -hex 32)
(umask 077 && cp "$NAV_DIR/.env.example" "$NAV_DIR/.env")
set_env POSTGRES_PASSWORD "$(openssl rand -hex 24)"
set_env JWT_SECRET "$(openssl rand -hex 32)"
set_env SECRETS_KEY "$SECRETS_KEY"
set_env SETUP_CODE "$SETUP_CODE"
set_env WEB_ORIGIN "$WEB_ORIGIN"
# Plain HTTP on the local network: a Secure session cookie would never be
# sent and the login would fail without a word (README, COOKIE_SECURE).
set_env COOKIE_SECURE false
set_env WEB_PORT "$PORT"
set_env API_PORT "$API_PORT"
set_env POSTGRES_PORT "$POSTGRES_PORT"
set_env NAV_VERSION "$IMAGE_TAG"
set_env NAV_BACKUP_DIR "$BACKUP_DIR"
chmod 600 "$NAV_DIR/.env"
# A shared folder's DSM permissions (its ACL) may still let others in.
case "$(ls -l "$NAV_DIR/.env")" in
  -rw-------*) ok ".env skrivet med nya slumpade lösenord och nycklar (bara root kan läsa den)" ;;
  *)
    ok ".env skrivet med nya slumpade lösenord och nycklar"
    warn "DSM:s behörigheter för den delade mappen gäller också .env. Låt bara administratörer nå $(dirname "$NAV_DIR") (Control Panel → Shared Folder)."
    ;;
esac

# --- 4. Images and start ----------------------------------------------------

step "Hämtar programmet"
note "Färdigbyggda images för version $IMAGE_TAG från ghcr.io — omkring 1 GB."
# `docker compose pull` exits 0 with only a warning when a buildable
# service's image is missing in the registry — so what counts is whether
# the images the compose file names are here afterwards.
images_present() {
  local image
  for image in $(in_nav docker compose config --images api web 2>> "$LOG"); do
    docker image inspect "$image" > /dev/null 2>&1 || return 1
  done
}
# The service's health from its container: `docker compose ps --format`
# takes a template only in newer Compose, and Container Manager's is older.
health_of() {
  local id
  id=$(in_nav docker compose ps -q "$1" 2> /dev/null | head -1 || true)
  [ -z "$id" ] || docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$id" 2> /dev/null || true
}
if [ -n "${NAV_IMAGES_TAR:-}" ]; then
  run "Läsa in $NAV_IMAGES_TAR" docker load -i "$NAV_IMAGES_TAR"
fi
in_nav docker compose pull --quiet postgres api web >> "$LOG" 2>&1 || true
if images_present; then
  ok "Hämtat"
else
  # A NAS is slow at building (and a 2 GB one runs out of memory) — no build.
  die "Det finns inga färdigbyggda images för Nav $NAV_REF. Välj en annan version med --version."
fi

step "Startar Nav"
echo "\$ docker compose up -d --no-build" >> "$LOG"
if ! in_nav docker compose up -d --no-build >> "$LOG" 2>&1; then
  # The first start migrates the empty database before the api answers.
  note "Databasen skapas — första starten tar några minuter…"
  for _ in $(seq 1 150); do
    [ "$(health_of api)" = healthy ] && break
    sleep 4
  done
  run "Starta" in_nav docker compose up -d --no-build
fi
note "Väntar på att databasen, API:t och webben ska svara (första starten skapar databasen)…"
healthy=0
for _ in $(seq 1 120); do
  if [ "$(health_of web)" = healthy ]; then
    healthy=1
    break
  fi
  sleep 4
done
if [ "$healthy" != 1 ]; then
  in_nav docker compose ps >> "$LOG" 2>&1 || true
  in_nav docker compose logs --tail 50 api web >> "$LOG" 2>&1 || true
  die "Nav svarade inte inom åtta minuter. Se loggarna med: sudo $NAV_DIR/scripts/nav.sh loggar"
fi
ok "Nav svarar"

# --- 5. The first backup and the nav command --------------------------------

step "Säkerhetskopia och kommandot nav"
# The dumps hold all of the company's data: root's only, whatever the
# shared folder's permissions. backup-db.sh reads NAV_BACKUP_DIR from .env,
# as the nightly task will.
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
run "Ta den första säkerhetskopian" "$NAV_DIR/scripts/backup-db.sh"
ok "Säkerhetskopian fungerar — den hamnar i $BACKUP_DIR (30 dagar sparas)"

if mkdir -p /usr/local/bin && ln -sf "$NAV_DIR/scripts/nav.sh" /usr/local/bin/nav; then
  NAV="sudo nav"
  ok "Kommandot nav finns (sudo nav hjälp)"
else
  NAV="sudo $NAV_DIR/scripts/nav.sh"
  warn "Kommandot nav kunde inte läggas i /usr/local/bin — använd $NAV"
fi

# --- 6. Done ----------------------------------------------------------------

cat << EOF

${GREEN}${BOLD}Nav är installerat — version ${NAV_REF#v}${RESET}

  Öppna Nav:     ${BOLD}$WEB_ORIGIN/register${RESET}
                 och skapa den första användaren, som blir administratör.
  Engångskod:    ${BOLD}$SETUP_CODE${RESET}
                 Sidan frågar efter den. Visas igen med: $NAV kod

  Krypteringsnyckeln (SECRETS_KEY):
                 ${BOLD}$SECRETS_KEY${RESET}
                 Spara den i en lösenordshanterare, utanför NAS:en. Den låser
                 upp API-nycklar och lösenord som sparas i Nav, och en
                 återställning på en annan server behöver den.

  ${BOLD}Säkerhetskopia varje natt — lägg in den i DSM en gång:${RESET}
                 Control Panel → Task Scheduler → Create → Scheduled Task →
                 User-defined script.
                 General:        ett namn, t.ex. Nav säkerhetskopia, och User: root
                 Schedule:       Run on the following days: Daily, kl. 02:30
                 Task Settings:  User-defined script:
                                 bash $NAV_DIR/scripts/nav.sh backup
                                 Kryssa gärna i att e-post skickas när
                                 skriptet avslutas onormalt.

  Varje dag:     $NAV status       läget
                 $NAV uppdatera    ny version (säkerhetskopierar först)
                 $NAV hjälp        alla kommandon

  Prova först:   $NAV exempeldata   ett påhittat företag att prova med
                 $NAV börja-om      töm databasen när ni vill börja på riktigt

  Bra att veta:
  - Nav startar av sig självt när NAS:en startar. I Container Manager syns
    Navs containrar (${PROJECT}-…). Sköt dem med kommandot nav, inte där.
  - Bokföringslagen kräver en säkerhetskopia på en annan plats än NAS:en.
    Lägg till $BACKUP_DIR i en Hyper Backup-uppgift
    till en extern disk eller en molntjänst.
  - Ge NAS:en en fast adress (Control Panel → Network), eller en reservation
    i routern. Ändras adressen: $NAV adress <ny adress>
  - Har du slagit på DSM:s brandvägg: tillåt port $PORT, annars når de andra
    datorerna inte Nav.
  - Kommandot nav körs över SSH. Behöver du inte SSH däremellan kan du stänga
    av det i Control Panel → Terminal & SNMP.
  - Nå Nav hemifrån eller på resa utan att öppna NAS:en mot internet:
    se guiderna på https://naverp.se/guider/
  - Komma igång i Nav: Hjälp i menyn, eller https://naverp.se/kom-igang/

Installationens logg: $LOG
EOF
