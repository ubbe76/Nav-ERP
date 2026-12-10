#!/usr/bin/env bash
# Nav|ERP — install on a Mac (macOS, Apple silicon or Intel) with Docker
# Desktop. Run in Terminal, as the account Nav should belong to:
#
#   curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-mac.sh | bash
#
# or, to read it first:
#
#   curl -fsSL -o installera-mac.sh https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-mac.sh
#   less installera-mac.sh
#   bash installera-mac.sh
#
# The Mac counterpart of scripts/installera.sh (the user 2026-12-10: "Ja
# tack. Och jag har en Mac att testa på."). What it does, in order:
#   1. checks the Mac (macOS, processor, memory, disk, free ports),
#   2. installs Docker Desktop from docker.com when missing (its terms are
#      accepted with the user's yes; needs the account's password) and
#      starts it,
#   3. downloads the latest release as an archive to ~/Nav-ERP — no git: a
#      Mac without Xcode's command line tools has none, and its git command
#      opens an installation dialog,
#   4. writes .env itself (as installera.sh: random secrets, the address,
#      COOKIE_SECURE=false for plain HTTP, free ports, the image version),
#   5. pulls the prebuilt images and starts Nav,
#   6. adds two launchd jobs for the account: Docker Desktop at login (Nav's
#      containers restart with it) and the nightly backup at 02.30 (launchd
#      runs a missed job when the Mac wakes; cron does not),
#   7. offers to keep the Mac awake on power (pmset) and links the `nav`
#      command (scripts/nav.sh — on a Mac without sudo),
#   8. shows the address, the one-time code and SECRETS_KEY to keep.
#
# Not run as root: Docker Desktop is the logged-in user's. Nav is set up
# for the local network; a public address needs an explicit yes.
#
# Written for the Mac's own bash 3.2 and BSD tools: no associative arrays,
# ${x,,}, mapfile, sed -i, stat, readlink -f or sort -V — and no empty
# array expanded under set -u (bash 3.2 calls it unbound).
# install-script.test.ts checks.
#
# Options (all optional):
#   --version <version>    a given version (v0.8.43), not the latest
#   --adress <adress>      the address users open (http:// and the port are added)
#   --port <nummer>        the web's port on the Mac (default 3000)
#   --katalog <mapp>       where Nav is installed (default ~/Nav-ERP)
#   --ja                   no questions: the defaults (Docker Desktop must
#                          already be installed — its terms need a yes)
#   --hjalp                this help
# Environment (tests): NAV_ARCHIVE_URL (the archive, {ref} = the version),
# NAV_RELEASES_API (the latest-release lookup), NAV_IMAGE_TAG (the image
# version), NAV_IMAGES_TAR (images loaded with `docker load` before the pull).
set -euo pipefail

NAV_DIR=$HOME/Nav-ERP
LOG=$HOME/Library/Logs/nav-installera.log
MIN_MEMORY_MB=3500     # Docker Desktop's virtual machine plus Nav
MIN_DISK_GB=15         # Docker Desktop, the images and the database
DEFAULT_ARCHIVE_URL='https://github.com/ubbe76/Nav-ERP/archive/{ref}.tar.gz'
RELEASES_API=${NAV_RELEASES_API:-https://api.github.com/repos/ubbe76/Nav-ERP/releases/latest}
LAUNCH_AGENTS=$HOME/Library/LaunchAgents
BACKUP_JOB=se.naverp.backup
START_JOB=se.naverp.start

NAV_REF=""
ADDRESS=""
PORT=""
ASSUME_YES=0
USED_SUDO=0

# Docker Desktop's command line, also before its link in /usr/local/bin is
# made (and for an install without administrator rights).
PATH="$PATH:/usr/local/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin"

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
# user types ahead for the next question (sudo asks on the terminal itself).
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
# Read from /dev/tty: with `curl … | bash` the script itself is on stdin.
# No terminal (or --ja) = the default.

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

# The account's password once, on the terminal (sudo asks there itself);
# the commands after it run with sudo -n inside its five minutes.
sudo_ready() {
  sudo -n true 2> /dev/null && return 0
  have_tty || return 1
  note "Ange lösenordet för ditt konto på Macen (det syns inte när du skriver)."
  sudo -v < /dev/tty 2> /dev/tty || return 1
  USED_SUDO=1
}

# --- Options ----------------------------------------------------------------

usage() {
  cat << 'HELP'
Installerar Nav|ERP på den här Macen (med Docker Desktop).

  bash installera-mac.sh [val]

  --version <version>    en viss version (v0.8.43) i stället för den senaste
  --adress <adress>      adressen användarna öppnar, t.ex. 192.168.1.50 eller macmini.local
  --port <nummer>        webbens port på Macen (förval 3000)
  --katalog <mapp>       var Nav installeras (förval ~/Nav-ERP)
  --ja                   inga frågor — förvalen gäller (Docker Desktop måste redan finnas)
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

# --- 1. The Mac -------------------------------------------------------------

[ "$(uname -s)" = Darwin ] || {
  echo "Det här skriptet är för en Mac. På en Linux-server:" >&2
  echo "  curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh | sudo bash" >&2
  exit 1
}
[ "$(id -u)" != 0 ] || {
  echo "Kör skriptet som ditt vanliga konto, utan sudo — Docker Desktop och Nav hör till kontot du är inloggad med:" >&2
  echo "  curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-mac.sh | bash" >&2
  exit 1
}
case "$NAV_DIR" in /*) ;; *) NAV_DIR=$PWD/$NAV_DIR ;; esac
NAV_DIR=${NAV_DIR%/}
mkdir -p "$(dirname "$LOG")"
: > "$LOG"
chmod 600 "$LOG"
echo "Nav|ERP installation $(date '+%Y-%m-%dT%H:%M:%S%z')" >> "$LOG"

printf '%sNav|ERP — installation på Mac%s\n' "$BOLD" "$RESET"
printf 'Skriptet installerar Nav på den här Macen för ert lokala nätverk.\n'

step "Kontrollerar Macen"

MACOS=$(sw_vers -productVersion 2> /dev/null || echo okänd)
ok "macOS $MACOS"

# Apple silicon also when the shell runs under Rosetta (uname says x86_64).
if [ "$(sysctl -n hw.optional.arm64 2> /dev/null || echo 0)" = 1 ]; then
  ARCH=arm64
  ok "Apple-processor (arm64)"
else
  ARCH=amd64
  ok "Intel-processor (amd64)"
fi

MEMORY_MB=$(($(sysctl -n hw.memsize) / 1024 / 1024))
if [ "$MEMORY_MB" -lt "$MIN_MEMORY_MB" ]; then
  warn "Macen har $MEMORY_MB MB minne — Docker Desktop och Nav behöver omkring 4 GB."
  confirm "Fortsätta ändå?" nej || die "För lite minne."
else
  ok "Minne $MEMORY_MB MB"
fi

DISK_GB=$(df -Pk "$HOME" | awk 'NR == 2 { printf "%d", $4 / 1024 / 1024 }')
if [ "$DISK_GB" -lt "$MIN_DISK_GB" ]; then
  warn "Bara $DISK_GB GB ledigt — Docker Desktop och programmet tar omkring 6 GB och databasen växer med tiden. Räkna med minst 20 GB."
  confirm "Fortsätta ändå?" nej || die "För lite ledigt diskutrymme."
else
  ok "Ledigt på disken $DISK_GB GB"
fi

if [ -f "$NAV_DIR/.env" ]; then
  installed=$(sed -n 's/^NAV_VERSION=//p' "$NAV_DIR/.env" | head -1)
  printf '\nNav är redan installerat i %s%s.\n' "$NAV_DIR" "${installed:+ (version $installed)}"
  printf 'Inget har ändrats. Uppdatera med:  nav uppdatera\n'
  printf 'Se läget med:                       nav status\n'
  exit 0
fi
if [ -e "$NAV_DIR" ] && [ -n "$(ls -A "$NAV_DIR" 2> /dev/null)" ] && [ ! -f "$NAV_DIR/scripts/installera-mac.sh" ]; then
  die "$NAV_DIR finns redan och är inte en installation av Nav. Välj en annan mapp med --katalog, t.ex. --katalog ~/Nav."
fi

# A port someone listens on, any address. netstat (not lsof, which without
# sudo sees only the account's own programs) prints *.3000 or 127.0.0.1.3000.
port_busy() {
  netstat -an -p tcp 2> /dev/null | awk -v port=".$1" '
    $NF == "LISTEN" && substr($4, length($4) - length(port) + 1) == port { busy = 1 }
    END { exit !busy }'
}
if [ -z "$PORT" ]; then
  PORT=3000
  if port_busy "$PORT"; then
    candidate=3001
    while port_busy "$candidate" && [ "$candidate" -lt 3100 ]; do candidate=$((candidate + 1)); done
    warn "Port 3000 används redan av ett annat program på Macen."
    PORT=$(ask "Port för Nav" "$candidate")
  fi
fi
[[ "$PORT" =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "Ogiltig port: $PORT"
port_busy "$PORT" && die "Port $PORT används redan av ett annat program. Välj en annan med --port."
ok "Port $PORT är ledig"
# The database's and the API's ports on the Mac's own loopback — a Mac with
# PostgreSQL from Homebrew already has 5432. The next free one, no question.
free_port() {
  local port=$1
  while port_busy "$port" || [ "$port" = "$PORT" ]; do port=$((port + 1)); done
  echo "$port"
}
POSTGRES_PORT=$(free_port 5432)
API_PORT=$(free_port 4000)
[ "$POSTGRES_PORT" = 5432 ] || note "Port 5432 används redan (en annan PostgreSQL?) — Navs databas får port $POSTGRES_PORT."
[ "$API_PORT" = 4000 ] || note "Port 4000 används redan — Navs API får port $API_PORT."

# --- The address users open -------------------------------------------------

detect_ip() {
  local iface ip=""
  iface=$(route -n get default 2> /dev/null | awk '/interface:/ { print $2; exit }')
  [ -z "$iface" ] || ip=$(ipconfig getifaddr "$iface" 2> /dev/null || true)
  [ -n "$ip" ] || ip=$(ipconfig getifaddr en0 2> /dev/null || true)
  [ -n "$ip" ] || ip=$(ipconfig getifaddr en1 2> /dev/null || true)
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
MAC_IP=$(detect_ip)
# The Mac's Bonjour name (macmini.local): Macs, iPhones and iPads find it
# without the IP address, which the router may change.
LOCAL_NAME=$(scutil --get LocalHostName 2> /dev/null || true)
[ -z "$LOCAL_NAME" ] || LOCAL_NAME=$LOCAL_NAME.local
if [ -z "$ADDRESS" ]; then
  note "Användarna öppnar Nav i webbläsaren på Macens adress i ert nätverk."
  ADDRESS=$(ask "Adress (IP-adress eller namn)" "$MAC_IP")
fi
# Accept "192.168.1.50", "macmini.local", "http://macmini.local:3000" alike.
HOST=${ADDRESS#http://}
HOST=${HOST#https://}
HOST=${HOST%%/*}
HOST=${HOST%%:*}
[ -n "$HOST" ] || die "Ogiltig adress: $ADDRESS"
WEB_ORIGIN="http://$HOST:$PORT"
for ip in $HOST $MAC_IP; do
  if is_public_ipv4 "$ip"; then
    warn "Macen har en publik adress ($ip). Nav blir då nåbart från hela internet på port $PORT."
    note "Nav är gjort för det lokala nätverket. Nå det hellre på distans via ett privat nät som"
    note "Tailscale — se guiderna på naverp.se/guider/."
    confirm "Installera ändå?" nej || die "Macen har en publik adress."
    break
  fi
done
ok "Nav öppnas på $WEB_ORIGIN"

# --- 2. Docker Desktop ------------------------------------------------------

step "Docker Desktop"
if [ ! -d /Applications/Docker.app ] && ! command -v docker > /dev/null 2>&1; then
  note "Nav körs i Docker Desktop, som inte finns på Macen än. Skriptet kan hämta och installera det"
  note "från docker.com (omkring 600 MB). Docker Desktop är gratis för privatpersoner, utbildning"
  note "och företag med färre än 250 anställda och under 10 miljoner USD i årsomsättning; större"
  note "företag behöver ett betalt abonnemang. Villkoren:"
  note "https://www.docker.com/legal/docker-subscription-service-agreement/"
  have_tty || die "Docker Desktop saknas. Installera det från https://www.docker.com/products/docker-desktop/ och kör skriptet igen."
  confirm "Godkänner du villkoren och vill installera Docker Desktop nu?" ja ||
    die "Docker Desktop behövs. Installera det från https://www.docker.com/products/docker-desktop/ och kör skriptet igen."
  sudo_ready || die "Installationen av Docker Desktop kräver ett administratörskonto. Logga in som administratör, eller be en administratör installera Docker Desktop, och kör skriptet igen."
  WORK=$(mktemp -d)
  mkdir -p "$WORK/mnt"
  run "Hämta Docker Desktop" curl -fsSL -o "$WORK/Docker.dmg" "https://desktop.docker.com/mac/main/$ARCH/Docker.dmg"
  run "Öppna Docker.dmg" hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$WORK/mnt" "$WORK/Docker.dmg"
  # --user: the privileged setup now, so the first start asks for nothing.
  run "Installera Docker Desktop" sudo -n "$WORK/mnt/Docker.app/Contents/MacOS/install" --accept-license --user="$(id -un)"
  hdiutil detach -quiet "$WORK/mnt" >> "$LOG" 2>&1 || true
  rm -rf "$WORK"
  ok "Docker Desktop installerat"
fi
if ! docker info > /dev/null 2>&1; then
  open -g -a Docker >> "$LOG" 2>&1 || die "Docker Desktop går inte att starta. Öppna Docker i Program och kör skriptet igen."
  note "Startar Docker Desktop — första gången tar det någon minut. Visar Docker ett fönster kan du"
  note "hoppa över inloggningen: Nav behöver inget Docker-konto."
  for _ in $(seq 1 100); do docker info > /dev/null 2>&1 && break; sleep 3; done
fi
docker info > /dev/null 2>&1 || die "Docker Desktop svarar inte. Öppna Docker i Program, vänta tills det står att Docker är igång, och kör skriptet igen."
docker compose version > /dev/null 2>&1 || die "Docker Compose saknas i Docker Desktop — uppdatera Docker Desktop och kör skriptet igen."
ok "Docker Desktop är igång ($(docker --version | sed 's/,.*//'))"

# Compose names the project after the directory, and the database volume
# after the project: a volume left from an earlier installation in the same
# directory has another password and would stop the database.
PROJECT=$(basename "$NAV_DIR" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')
if docker volume inspect "${PROJECT}_erp_postgres_data" > /dev/null 2>&1; then
  die "Det finns redan en databas från en tidigare installation (Docker-volymen ${PROJECT}_erp_postgres_data). Behövs den inte: docker volume rm ${PROJECT}_erp_postgres_data — eller installera i en annan mapp med --katalog."
fi

# --- 3. The program ---------------------------------------------------------

step "Hämtar Nav"
if [ -z "$NAV_REF" ]; then
  NAV_REF=$(curl -fsSL "$RELEASES_API" 2>> "$LOG" | sed -n 's/^ *"tag_name": *"\([^"]*\)".*/\1/p' | head -1 || true)
  [ -n "$NAV_REF" ] || die "Hittar ingen version av Nav — har Macen kontakt med internet?"
fi
# The images are tagged without the v (v0.8.43 ⇒ 0.8.43).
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
# Versions before this script have no nav command for a Mac — refused
# rather than half installed.
[ -f "$NAV_DIR/scripts/installera-mac.sh" ] || {
  rm -rf "$NAV_DIR"
  die "Nav $NAV_REF är äldre än Mac-installationen och kan inte installeras med det här skriptet. Välj en nyare version med --version."
}
ok "Nav $NAV_REF i $NAV_DIR"

# --- 4. The settings (.env) -------------------------------------------------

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
chmod 600 "$NAV_DIR/.env"
ok ".env skrivet med nya slumpade lösenord och nycklar (bara ditt konto kan läsa den)"

# --- 5. Images and start ----------------------------------------------------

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
if [ -n "${NAV_IMAGES_TAR:-}" ]; then
  run "Läsa in $NAV_IMAGES_TAR" docker load -i "$NAV_IMAGES_TAR"
fi
in_nav docker compose pull --quiet postgres api web >> "$LOG" 2>&1 || true
if images_present; then
  ok "Hämtat"
else
  warn "Det finns inga färdigbyggda images för $NAV_REF — programmet byggs på Macen i stället (10–15 minuter)."
  run "Hämta databasen" in_nav docker compose pull --quiet postgres
  run "Bygga api" in_nav docker compose build api
  ok "api byggt"
  run "Bygga web" in_nav docker compose build web
  ok "web byggt"
  images_present || die "Programmet finns inte efter bygget."
fi

step "Startar Nav"
echo "\$ docker compose up -d --no-build" >> "$LOG"
if ! in_nav docker compose up -d --no-build >> "$LOG" 2>&1; then
  # The first start migrates the empty database before the api answers.
  note "Databasen skapas — första starten tar några minuter…"
  for _ in $(seq 1 150); do
    [ "$(in_nav docker compose ps --format '{{.Health}}' api 2> /dev/null)" = healthy ] && break
    sleep 4
  done
  run "Starta" in_nav docker compose up -d --no-build
fi
note "Väntar på att databasen, API:t och webben ska svara (första starten skapar databasen)…"
healthy=0
for _ in $(seq 1 90); do
  if [ "$(in_nav docker compose ps --format '{{.Health}}' web 2> /dev/null)" = healthy ]; then
    healthy=1
    break
  fi
  sleep 4
done
if [ "$healthy" != 1 ]; then
  in_nav docker compose ps >> "$LOG" 2>&1 || true
  in_nav docker compose logs --tail 50 api web >> "$LOG" 2>&1 || true
  die "Nav svarade inte inom sex minuter. Se loggarna med: $NAV_DIR/scripts/nav.sh loggar"
fi
ok "Nav svarar"

# --- 6. Start at login and the nightly backup (launchd) ---------------------

step "Start vid inloggning och säkerhetskopia"
mkdir -p "$LAUNCH_AGENTS" "$HOME/backups/nav-erp"

# Loads a job into the logged-in session (bootstrap), or the old way.
load_job() {
  local label=$1 plist=$LAUNCH_AGENTS/$1.plist
  plutil -lint "$plist" >> "$LOG" 2>&1 || die "$plist är ogiltig."
  launchctl bootout "gui/$(id -u)/$label" >> "$LOG" 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$plist" >> "$LOG" 2>&1 ||
    launchctl load -w "$plist" >> "$LOG" 2>&1 ||
    warn "Kunde inte starta $label — det startar vid nästa inloggning."
}

# Docker Desktop at login: Nav's containers (restart: unless-stopped) start
# with it. Harmless when Docker's own "start when you sign in" is on too.
cat > "$LAUNCH_AGENTS/$START_JOB.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$START_JOB</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/open</string>
    <string>-g</string>
    <string>-a</string>
    <string>Docker</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
EOF
load_job "$START_JOB"
ok "Docker Desktop och Nav startar när du loggar in på Macen"

# The nightly backup. launchd's PATH is minimal — Docker's command line is
# named. A run the Mac slept through runs when it wakes.
cat > "$LAUNCH_AGENTS/$BACKUP_JOB.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$BACKUP_JOB</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>$NAV_DIR/scripts/backup-db.sh</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/usr/local/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>2</integer>
    <key>Minute</key>
    <integer>30</integer>
  </dict>
  <key>StandardOutPath</key>
  <string>$HOME/backups/nav-erp/backup.log</string>
  <key>StandardErrorPath</key>
  <string>$HOME/backups/nav-erp/backup.log</string>
</dict>
</plist>
EOF
load_job "$BACKUP_JOB"
ok "Databasen säkerhetskopieras varje natt kl. 02.30 till ~/backups/nav-erp (30 dagar sparas)"

# --- 7. Awake on power, and the nav command ---------------------------------

step "Macen som server"
note "En Mac som somnar svarar inte. På ström kan den hållas vaken (skärmen släcks ändå),"
note "och starta igen av sig själv efter ett strömavbrott."
if confirm "Hålla Macen vaken på ström?" ja && sudo_ready; then
  run "Håll Macen vaken på ström" sudo -n pmset -c sleep 0
  # Not every Mac has it (a laptop has a battery instead). The log is the
  # user's own — the redirect is meant to stay outside sudo.
  # shellcheck disable=SC2024
  sudo -n pmset -a autorestart 1 >> "$LOG" 2>&1 || true
  ok "Macen somnar inte på ström"
else
  note "Oförändrat. Det går att ändra under Systeminställningar → Energi."
fi

NAV_LINK=""
if [ -w /usr/local/bin ] || { [ ! -e /usr/local/bin ] && [ -w /usr/local ]; }; then
  mkdir -p /usr/local/bin
  ln -sf "$NAV_DIR/scripts/nav.sh" /usr/local/bin/nav && NAV_LINK=/usr/local/bin/nav
elif sudo_ready; then
  # The user's own log, outside sudo.
  # shellcheck disable=SC2024
  if sudo -n mkdir -p /usr/local/bin >> "$LOG" 2>&1 &&
    sudo -n ln -sf "$NAV_DIR/scripts/nav.sh" /usr/local/bin/nav >> "$LOG" 2>&1; then
    NAV_LINK=/usr/local/bin/nav
  fi
fi
if [ -n "$NAV_LINK" ]; then
  NAV="nav"
  ok "Kommandot nav finns (nav hjälp)"
else
  NAV="$NAV_DIR/scripts/nav.sh"
  warn "Kommandot nav kunde inte läggas i /usr/local/bin — använd $NAV"
fi

# --- 8. Done ----------------------------------------------------------------

ALSO=""
[ -z "$LOCAL_NAME" ] || [ "$HOST" = "$LOCAL_NAME" ] || ALSO="http://$LOCAL_NAME:$PORT"
cat << EOF

${GREEN}${BOLD}Nav är installerat — version ${NAV_REF#v}${RESET}

  Öppna Nav:     ${BOLD}$WEB_ORIGIN/register${RESET}
                 och skapa den första användaren, som blir administratör.
EOF
[ -z "$ALSO" ] || cat << EOF
                 På Macar, iPhone och iPad fungerar också $ALSO
EOF
cat << EOF
  Engångskod:    ${BOLD}$SETUP_CODE${RESET}
                 Sidan frågar efter den. Visas igen med: $NAV kod

  Krypteringsnyckeln (SECRETS_KEY):
                 ${BOLD}$SECRETS_KEY${RESET}
                 Spara den i en lösenordshanterare, utanför Macen. Den låser
                 upp API-nycklar och lösenord som sparas i Nav, och en
                 återställning på en annan dator behöver den.

  Varje dag:     $NAV status       läget
                 $NAV uppdatera    ny version (säkerhetskopierar först)
                 $NAV hjälp        alla kommandon

  Prova först:   $NAV exempeldata   ett påhittat företag att prova med
                 $NAV börja-om      töm databasen när ni vill börja på riktigt

  Bra att veta:
  - Nav körs så länge du är inloggad på Macen och Docker Desktop är igång.
    Efter en omstart startar det när du loggar in. Ska Macen klara sig själv,
    slå på automatisk inloggning (Systeminställningar → Användare och grupper;
    går inte med FileVault).
  - Frågar Macen om Docker får ta emot anslutningar: svara Tillåt, annars når
    de andra datorerna inte Nav.
  - Bokföringslagen kräver en säkerhetskopia på en annan plats än datorn.
    Time Machine till en disk som förvaras någon annanstans tar med
    ~/backups/nav-erp.
  - Nå Nav hemifrån eller på resa utan att öppna Macen mot internet:
    se guiderna på https://naverp.se/guider/
  - Komma igång i Nav: Hjälp i menyn, eller https://naverp.se/kom-igang/

Installationens logg: $LOG
EOF
[ "$USED_SUDO" = 0 ] || sudo -k 2> /dev/null || true
