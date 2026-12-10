#!/usr/bin/env bash
# Nav|ERP — install on a Linux server (Ubuntu and Debian, x86 or 64-bit ARM).
#
#   curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh | sudo bash
#
# or, to read it first:
#
#   curl -fsSL -o installera.sh https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh
#   less installera.sh
#   sudo bash installera.sh
#
# What it does, in order (the user's wish 2026-12-09: someone new to Linux
# and Docker should not be scared off by the installation):
#   1. checks the server (system, architecture, memory, disk, a free port),
#   2. installs Docker Engine + the compose plugin from Docker's own apt
#      repository when missing,
#   3. creates the service account `naverp` (in the docker group) — the
#      README's setup, never root and never a personal account,
#   4. clones the latest release (a v* tag) to /home/naverp/Nav-ERP,
#   5. writes .env itself: random database password, JWT_SECRET, SECRETS_KEY
#      and one-time code, the address users open, COOKIE_SECURE=false for
#      plain HTTP on the local network, free ports for the web, the API and
#      the database, the image version — nothing to edit,
#   6. pulls the prebuilt images (ghcr.io, .github/workflows/images.yml) and
#      starts the stack — or builds them on the server when the version has
#      none (api, then web: one at a time needs half the memory),
#   7. waits until Nav answers, sets up the nightly backup (cron, as
#      naverp) and the `nav` command (scripts/nav.sh),
#   8. shows the address, the one-time code and SECRETS_KEY to keep.
#
# Nav is set up for the local network. Nothing is opened towards the
# internet: a server with a public address is warned about and needs an
# explicit yes. Remote access: the guides on naverp.se (Tailscale …).
#
# Safe to run again: an existing installation (its .env) is never touched —
# the script points to `nav uppdatera` instead.
#
# Options (all optional):
#   --version <tagg|gren>  a given version (v0.8.42) or branch, not the latest
#   --adress <adress>      the address users open, e.g. 192.168.1.50 or
#                          nav.lokal (http:// and the port are added)
#   --port <nummer>        the web's port on the server (default 3000)
#   --ja                   no questions: the defaults (for automation)
#   --hjalp                this help
# Environment: NAV_REPO_URL (default the GitHub repository) — tests clone a
# local copy; NAV_IMAGE_TAG overrides the image version (a branch's images);
# NAV_IMAGES_TAR loads images saved with `docker save` before the pull (a
# server without access to ghcr.io).
set -euo pipefail

NAV_USER=naverp
NAV_HOME=/home/$NAV_USER
NAV_DIR=$NAV_HOME/Nav-ERP
REPO_URL=${NAV_REPO_URL:-https://github.com/ubbe76/Nav-ERP.git}
LOG=/var/log/nav-installera.log
MIN_MEMORY_MB=1500     # running Nav: ~350 MB idle, ~800 MB under load
BUILD_MEMORY_MB=3800   # building on the server, one image at a time
MIN_DISK_GB=10
# What users type afterwards: `sudo nav …`, or `nav …` where there is no
# sudo — a minimal Debian used as root, the Proxmox container
# (installera-proxmox.sh).
NAV_CMD="sudo nav"
AS_NAV_LOGIN="sudo -iu $NAV_USER"
if ! command -v sudo > /dev/null 2>&1; then
  NAV_CMD="nav"
  AS_NAV_LOGIN="su - $NAV_USER -c"
fi

NAV_REF=""
ADDRESS=""
PORT=""
ASSUME_YES=0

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
# of the log and stops. Its input is /dev/null: apt or dpkg must never wait
# on a hidden question, nor eat what the user types ahead for the next one.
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

# As the service account, in its checkout. runuser (util-linux) rather
# than sudo: a minimal Debian run as root has no sudo.
as_user() { runuser -u "$NAV_USER" -- env HOME="$NAV_HOME" "$@"; }
as_nav() { (cd "$NAV_DIR" && as_user "$@"); }

# --- Questions --------------------------------------------------------------
# Read from /dev/tty: with `curl … | sudo bash` the script itself is on
# stdin. No terminal (or --ja) = the default.

have_tty() { [ "$ASSUME_YES" = 0 ] && { : < /dev/tty; } 2>/dev/null; }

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
Installerar Nav|ERP på den här servern (Ubuntu eller Debian).

  sudo bash installera.sh [val]

  --version <tagg|gren>  en viss version (v0.8.42) eller gren i stället för den senaste
  --adress <adress>      adressen användarna öppnar, t.ex. 192.168.1.50 eller nav.lokal
  --port <nummer>        webbens port på servern (förval 3000)
  --ja                   inga frågor — förvalen gäller
  --hjalp                den här hjälpen
HELP
}

while [ $# -gt 0 ]; do
  case "$1" in
    --version) NAV_REF=${2:?--version behöver en version}; shift 2 ;;
    --adress) ADDRESS=${2:?--adress behöver en adress}; shift 2 ;;
    --port) PORT=${2:?--port behöver ett portnummer}; shift 2 ;;
    --ja) ASSUME_YES=1; shift ;;
    --hjalp | --hjälp | -h | --help) usage; exit 0 ;;
    *) echo "Okänt val: $1 (se --hjalp)" >&2; exit 2 ;;
  esac
done

# --- 1. The server ----------------------------------------------------------

[ "$(id -u)" = 0 ] || {
  echo "Skriptet behöver administratörsrättigheter. Kör det med sudo:" >&2
  echo "  curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh | sudo bash" >&2
  exit 1
}
: > "$LOG"
chmod 600 "$LOG"
echo "Nav|ERP installation $(date -Is)" >> "$LOG"

printf '%sNav|ERP — installation%s\n' "$BOLD" "$RESET"
printf 'Skriptet installerar Nav på den här servern för ert lokala nätverk.\n'

step "Kontrollerar servern"

[ -r /etc/os-release ] || die "Hittar inte /etc/os-release — okänt operativsystem. Skriptet stöder Ubuntu och Debian."
# Read in a subshell: os-release defines VERSION, NAME … which must not
# leak into the script's own variables.
eval "$(
  # shellcheck disable=SC1091
  . /etc/os-release
  printf 'OS_ID=%q OS_LIKE=%q OS_CODENAME=%q OS_UBUNTU_CODENAME=%q OS_NAME=%q' \
    "${ID:-}" "${ID_LIKE:-}" "${VERSION_CODENAME:-}" "${UBUNTU_CODENAME:-}" "${PRETTY_NAME:-}"
)"
DOCKER_DIST=""
DOCKER_CODENAME=""
case "$OS_ID" in
  ubuntu) DOCKER_DIST=ubuntu; DOCKER_CODENAME=${OS_UBUNTU_CODENAME:-$OS_CODENAME} ;;
  debian | raspbian) DOCKER_DIST=debian; DOCKER_CODENAME=$OS_CODENAME ;;
  *)
    # Derivatives (Linux Mint, Pop!_OS …) name the Ubuntu or Debian release
    # they are built on.
    if [ -n "$OS_UBUNTU_CODENAME" ] && [[ " $OS_LIKE " == *" ubuntu "* ]]; then
      DOCKER_DIST=ubuntu; DOCKER_CODENAME=$OS_UBUNTU_CODENAME
    elif [[ " $OS_LIKE " == *" debian "* ]] && [ -n "$OS_CODENAME" ]; then
      DOCKER_DIST=debian; DOCKER_CODENAME=$OS_CODENAME
    fi
    ;;
esac
[ -n "$DOCKER_DIST" ] && [ -n "$DOCKER_CODENAME" ] ||
  die "${OS_NAME:-Systemet} stöds inte av skriptet än — bara Ubuntu och Debian. Följ den manuella installationen i README (Driftsätta på en annan server)."
ok "${OS_NAME:-$OS_ID}"

ARCH=$(dpkg --print-architecture 2>/dev/null || uname -m)
case "$ARCH" in
  amd64 | x86_64) ARCH=amd64 ;;
  arm64 | aarch64) ARCH=arm64 ;;
  *) die "Processorarkitekturen $ARCH stöds inte — Nav körs på x86 (amd64) och 64-bitars ARM (arm64)." ;;
esac
ok "Arkitektur $ARCH"

[ -d /run/systemd/system ] || warn "Servern verkar inte köra systemd — Docker kan behöva startas för hand."

export DEBIAN_FRONTEND=noninteractive
# What a minimal Ubuntu or Debian may lack: crontab (cron) for the nightly
# backup, ss/ip (iproute2) for the port and the address, the CA bundle for
# https.
packages=()
for tool in curl git openssl ss ip crontab; do
  if ! command -v "$tool" > /dev/null 2>&1; then
    case "$tool" in ss | ip) packages+=(iproute2) ;; crontab) packages+=(cron) ;; *) packages+=("$tool") ;; esac
  fi
done
[ -e /etc/ssl/certs/ca-certificates.crt ] || packages+=(ca-certificates)
if [ ${#packages[@]} -gt 0 ]; then
  mapfile -t packages < <(printf '%s\n' "${packages[@]}" | sort -u)
  run "Uppdatera paketlistan" apt-get update
  run "Installera ${packages[*]}" apt-get install -y "${packages[@]}"
  if [[ " ${packages[*]} " == *" cron "* ]] && [ -d /run/systemd/system ]; then
    run "Starta cron" systemctl enable --now cron
  fi
fi
ok "curl, git, openssl, iproute2 och cron finns"


MEMORY_MB=$(awk '/^MemTotal:/ { printf "%d", $2 / 1024 }' /proc/meminfo)
if [ "$MEMORY_MB" -lt "$MIN_MEMORY_MB" ]; then
  warn "Servern har $MEMORY_MB MB minne — Nav behöver omkring 1 GB, och 2 GB rekommenderas."
  confirm "Fortsätta ändå?" nej || die "För lite minne."
else
  ok "Minne $MEMORY_MB MB"
fi

DISK_GB=$(df -P -BG / | awk 'NR == 2 { gsub("G", "", $4); print $4 }')
if [ "$DISK_GB" -lt "$MIN_DISK_GB" ]; then
  warn "Bara $DISK_GB GB ledigt på disken — programmet tar omkring 4 GB och databasen växer med tiden. Räkna med minst 20 GB."
  confirm "Fortsätta ändå?" nej || die "För lite ledigt diskutrymme."
else
  ok "Ledigt på disken $DISK_GB GB"
fi

if [ -f "$NAV_DIR/.env" ]; then
  installed=$(sed -n 's/^NAV_VERSION=//p' "$NAV_DIR/.env" | head -1)
  printf '\nNav är redan installerat i %s%s.\n' "$NAV_DIR" "${installed:+ (version $installed)}"
  printf 'Inget har ändrats. Uppdatera med:  %s uppdatera\n' "$NAV_CMD"
  printf 'Se läget med:                       %s status\n' "$NAV_CMD"
  exit 0
fi

port_busy() { [ -n "$(ss -Hltn "sport = :$1" 2> /dev/null)" ]; }
if [ -z "$PORT" ]; then
  PORT=3000
  if port_busy "$PORT"; then
    candidate=3001
    while port_busy "$candidate" && [ "$candidate" -lt 3100 ]; do candidate=$((candidate + 1)); done
    warn "Port 3000 används redan av ett annat program på servern."
    PORT=$(ask "Port för Nav" "$candidate")
  fi
fi
[[ "$PORT" =~ ^[0-9]+$ ]] && [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ] || die "Ogiltig port: $PORT"
port_busy "$PORT" && die "Port $PORT används redan av ett annat program. Välj en annan med --port."
ok "Port $PORT är ledig"
# The database's and the API's ports on the server's own loopback (backups
# and host-side scripts reach them there). Another PostgreSQL or program on
# 5432/4000 would stop the start — the next free one instead, no question.
free_port() {
  local port=$1
  while port_busy "$port" || [ "$port" = "$PORT" ]; do port=$((port + 1)); done
  echo "$port"
}
POSTGRES_PORT=$(free_port 5432)
API_PORT=$(free_port 4000)
[ "$POSTGRES_PORT" = 5432 ] || note "Port 5432 används redan (en annan PostgreSQL?) — Navs databas får port $POSTGRES_PORT på servern."
[ "$API_PORT" = 4000 ] || note "Port 4000 används redan — Navs API får port $API_PORT på servern."

# --- The address users open -------------------------------------------------

detect_ip() {
  local ip
  ip=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit } }')
  [ -n "$ip" ] || ip=$(hostname -I 2>/dev/null | awk '{ print $1 }')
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
SERVER_IP=$(detect_ip)
if [ -z "$ADDRESS" ]; then
  note "Användarna öppnar Nav i webbläsaren på serverns adress i ert nätverk."
  ADDRESS=$(ask "Adress (IP-adress eller namn)" "$SERVER_IP")
fi
# Accept "192.168.1.50", "nav.lokal", "http://nav.lokal:3000" alike.
HOST=${ADDRESS#http://}
HOST=${HOST#https://}
HOST=${HOST%%/*}
HOST=${HOST%%:*}
[ -n "$HOST" ] || die "Ogiltig adress: $ADDRESS"
WEB_ORIGIN="http://$HOST:$PORT"
for ip in $HOST $SERVER_IP; do
  if is_public_ipv4 "$ip"; then
    warn "Servern har en publik adress ($ip). Nav blir då nåbart från hela internet på port $PORT."
    note "Nav är gjort för det lokala nätverket. Nå det hellre på distans via ett privat nät som"
    note "Tailscale — se guiderna på naverp.se/guider/ — och stäng porten i leverantörens brandvägg."
    confirm "Installera ändå?" nej || die "Servern har en publik adress."
    break
  fi
done
ok "Nav öppnas på $WEB_ORIGIN"

# --- 2. Docker --------------------------------------------------------------

step "Docker"
if docker compose version > /dev/null 2>&1; then
  ok "Docker finns redan ($(docker --version | sed 's/,.*//'))"
else
  if command -v docker > /dev/null 2>&1; then
    # Docker from the distribution (docker.io) without the compose plugin.
    note "Docker finns men saknar Docker Compose — installerar det."
    run "Uppdatera paketlistan" apt-get update
    apt-get install -y docker-compose-v2 >> "$LOG" 2>&1 ||
      apt-get install -y docker-compose-plugin >> "$LOG" 2>&1 ||
      die "Kunde inte installera Docker Compose. Installera Docker enligt https://docs.docker.com/engine/install/ och kör skriptet igen."
  else
    note "Installerar Docker från Dockers eget paketförråd (download.docker.com) — det tar ett par minuter."
    run "Uppdatera paketlistan" apt-get update
    run "Installera ca-certificates och curl" apt-get install -y ca-certificates curl
    install -m 0755 -d /etc/apt/keyrings
    run "Hämta Dockers signeringsnyckel" curl -fsSL "https://download.docker.com/linux/$DOCKER_DIST/gpg" -o /etc/apt/keyrings/docker.asc
    chmod a+r /etc/apt/keyrings/docker.asc
    echo "deb [arch=$ARCH signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$DOCKER_DIST $DOCKER_CODENAME stable" \
      > /etc/apt/sources.list.d/docker.list
    run "Uppdatera paketlistan" apt-get update
    run "Installera Docker" apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
  fi
  if [ -d /run/systemd/system ]; then
    run "Starta Docker" systemctl enable --now docker
  fi
  docker compose version > /dev/null 2>&1 || die "Docker Compose fungerar inte efter installationen."
  ok "Docker installerat ($(docker --version | sed 's/,.*//'))"
fi
for _ in $(seq 1 30); do docker info > /dev/null 2>&1 && break; sleep 1; done
docker info > /dev/null 2>&1 || die "Docker-tjänsten svarar inte (docker info)."

# --- 3. The service account -------------------------------------------------

step "Servicekontot $NAV_USER"
if id "$NAV_USER" > /dev/null 2>&1; then
  ok "Kontot finns redan"
else
  run "Skapa kontot $NAV_USER" useradd --create-home --shell /bin/bash --comment "Nav|ERP" "$NAV_USER"
  ok "Kontot $NAV_USER skapat — det äger programmet, inställningarna och säkerhetskopiorna"
fi
run "Lägg $NAV_USER i gruppen docker" usermod -aG docker "$NAV_USER"

# --- 4. The program ---------------------------------------------------------

step "Hämtar Nav"
if [ -z "$NAV_REF" ]; then
  tags=$(git ls-remote --tags --refs "$REPO_URL" 'v*' 2>> "$LOG" | sed 's#.*refs/tags/##')
  # A release (v1.2.3) before a pre-release (v1.2.3-alpha): version sort
  # would put the suffix last.
  NAV_REF=$(grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' <<< "$tags" | sort -V | tail -1 || true)
  [ -n "$NAV_REF" ] || NAV_REF=$(sort -V <<< "$tags" | tail -1)
  [ -n "$NAV_REF" ] || die "Hittar ingen version av Nav på $REPO_URL — har servern kontakt med internet?"
fi
# The images are tagged without the v (v0.8.42 ⇒ 0.8.42); a branch's images
# (Images run by hand) carry the branch name.
IMAGE_TAG=${NAV_IMAGE_TAG:-${NAV_REF#v}}
if [ -d "$NAV_DIR" ]; then
  # A checkout without .env (an interrupted run): start it over.
  [ -z "$(ls -A "$NAV_DIR")" ] || [ -d "$NAV_DIR/.git" ] || die "$NAV_DIR finns redan och är inte en installation av Nav — flytta den och kör igen."
  rm -rf "$NAV_DIR"
fi
run "Klona Nav $NAV_REF" as_user git clone --quiet --depth 1 --branch "$NAV_REF" "$REPO_URL" "$NAV_DIR"
# Versions before the installer have neither nav.sh nor the image names in
# docker-compose.yml — refused rather than half installed.
grep -q 'NAV_VERSION' "$NAV_DIR/docker-compose.yml" && [ -f "$NAV_DIR/scripts/nav.sh" ] || {
  rm -rf "$NAV_DIR"
  die "Nav $NAV_REF är äldre än installationsskriptet och kan inte installeras med det — välj en nyare version med --version, eller installera för hand enligt README."
}
ok "Nav $NAV_REF i $NAV_DIR"

# --- 5. The settings (.env) -------------------------------------------------

step "Inställningar"
# The same alphabet as the api's own one-time codes (no 0/O, 1/I/L).
setup_code() {
  local alphabet=ABCDEFGHJKMNPQRSTUVWXYZ23456789 raw="" n
  for _ in $(seq 1 12); do
    n=$(od -An -N2 -tu2 /dev/urandom | tr -d ' ')
    raw+=${alphabet:$((n % ${#alphabet})):1}
  done
  echo "${raw:0:4}-${raw:4:4}-${raw:8:4}"
}
# KEY=value in place of the template's line (or appended).
set_env() {
  local key=$1 value=$2 file=$NAV_DIR/.env
  if grep -q "^$key=" "$file"; then
    awk -v key="$key" -v value="$value" 'BEGIN { FS = OFS = "=" } $1 == key { print key "=" value; next } { print }' "$file" > "$file.tmp"
    mv "$file.tmp" "$file"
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
chown "$NAV_USER:$NAV_USER" "$NAV_DIR/.env"
chmod 600 "$NAV_DIR/.env"
ok ".env skrivet med nya slumpade lösenord och nycklar (bara $NAV_USER kan läsa den)"

# --- 6. Images and start ----------------------------------------------------

step "Hämtar programmet"
note "Färdigbyggda images för version $IMAGE_TAG från ghcr.io — omkring 1 GB."
# `docker compose pull` exits 0 with only a warning when a buildable
# service's image is missing in the registry — so what counts is whether
# the images the compose file names are here afterwards.
images_present() {
  local image
  for image in $(as_nav docker compose config --images api web 2>> "$LOG"); do
    docker image inspect "$image" > /dev/null 2>&1 || return 1
  done
}
# NAV_IMAGES_TAR: images saved with `docker save` (a server without access
# to ghcr.io, and the installer's own test) — loaded before the pull.
if [ -n "${NAV_IMAGES_TAR:-}" ]; then
  run "Läsa in $NAV_IMAGES_TAR" docker load -i "$NAV_IMAGES_TAR"
fi
as_nav docker compose pull --quiet postgres api web >> "$LOG" 2>&1 || true
if images_present; then
  ok "Hämtat"
else
  warn "Det finns inga färdigbyggda images för $NAV_REF — programmet byggs på servern i stället."
  note "Det tar 10–15 minuter och kräver omkring 2 GB ledigt minne."
  if [ "$MEMORY_MB" -lt "$BUILD_MEMORY_MB" ] && [ "$(awk '/^SwapTotal:/ { print $2 }' /proc/meminfo)" = 0 ]; then
    warn "Servern har $MEMORY_MB MB minne och ingen swap — bygget kan ta slut på minne."
    if confirm "Skapa en swapfil på 4 GB (/swapfile)?" ja; then
      run "Skapa swapfilen" fallocate -l 4G /swapfile
      chmod 600 /swapfile
      run "Formatera swapfilen" mkswap /swapfile
      run "Slå på swapfilen" swapon /swapfile
      grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
      ok "Swapfil på 4 GB"
    fi
  fi
  run "Hämta databasen" as_nav docker compose pull --quiet postgres
  # One image at a time: both at once needs 3.2 GB (README, demo server).
  run "Bygga api" as_nav docker compose build api
  ok "api byggt"
  run "Bygga web" as_nav docker compose build web
  ok "web byggt"
  images_present || die "Programmet finns inte efter bygget."
fi

step "Startar Nav"
echo "\$ docker compose up -d --no-build" >> "$LOG"
if ! as_nav docker compose up -d --no-build >> "$LOG" 2>&1; then
  # The first start migrates the empty database before the api answers; a
  # Docker that gives up on the api's health early leaves web in Created —
  # wait for the api and start again.
  note "Databasen skapas — första starten tar några minuter…"
  for _ in $(seq 1 150); do
    [ "$(as_nav docker compose ps --format '{{.Health}}' api 2> /dev/null)" = healthy ] && break
    sleep 4
  done
  run "Starta" as_nav docker compose up -d --no-build
fi
note "Väntar på att databasen, API:t och webben ska svara (första starten skapar databasen)…"
healthy=0
for _ in $(seq 1 90); do
  if [ "$(as_nav docker compose ps --format '{{.Health}}' web 2> /dev/null)" = healthy ]; then
    healthy=1
    break
  fi
  sleep 4
done
if [ "$healthy" != 1 ]; then
  as_nav docker compose ps >> "$LOG" 2>&1 || true
  as_nav docker compose logs --tail 50 api web >> "$LOG" 2>&1 || true
  die "Nav svarade inte inom sex minuter. Se loggarna med: $NAV_CMD loggar"
fi
ok "Nav svarar"

# --- 7. Backup and the nav command ------------------------------------------

step "Säkerhetskopia och kommandot nav"
as_user mkdir -p "$NAV_HOME/backups/nav-erp"
CRON_LINE="30 2 * * * $NAV_DIR/scripts/backup-db.sh >> $NAV_HOME/backups/nav-erp/backup.log 2>&1"
existing_cron=$(crontab -u "$NAV_USER" -l 2> /dev/null || true)
if ! grep -qF "scripts/backup-db.sh" <<< "$existing_cron"; then
  printf '%s\n%s\n' "$existing_cron" "$CRON_LINE" | sed '/^$/d' | crontab -u "$NAV_USER" -
fi
ok "Databasen säkerhetskopieras varje natt kl. 02.30 till $NAV_HOME/backups/nav-erp (30 dagar sparas)"
ln -sf "$NAV_DIR/scripts/nav.sh" /usr/local/bin/nav
ok "Kommandot nav finns ($NAV_CMD hjälp)"

# --- 8. Done ----------------------------------------------------------------

cat << EOF

${GREEN}${BOLD}Nav är installerat — version ${NAV_REF#v}${RESET}

  Öppna Nav:     ${BOLD}$WEB_ORIGIN/register${RESET}
                 och skapa den första användaren, som blir administratör.
  Engångskod:    ${BOLD}$SETUP_CODE${RESET}
                 Sidan frågar efter den. Visas igen med: $NAV_CMD kod

  Krypteringsnyckeln (SECRETS_KEY):
                 ${BOLD}$SECRETS_KEY${RESET}
                 Spara den i en lösenordshanterare, utanför servern. Den låser
                 upp API-nycklar och lösenord som sparas i Nav, och en
                 återställning på en ny server behöver den.

  Varje dag:     $NAV_CMD status       läget
                 $NAV_CMD uppdatera    ny version (säkerhetskopierar först)
                 $NAV_CMD hjälp        alla kommandon

  Nästa steg:
  - Vill ni prova med ett påhittat företag först: $NAV_CMD exempeldata
    (och $NAV_CMD börja-om när ni vill börja på riktigt)
  - Bokföringslagen kräver en säkerhetskopia på en annan plats än servern:
      $AS_NAV_LOGIN $NAV_DIR/scripts/offsite-backup-setup.sh
  - Nå Nav hemifrån eller på resa utan att öppna servern mot internet:
      se guiderna på https://naverp.se/guider/
  - Komma igång i Nav: Hjälp i menyn, eller https://naverp.se/kom-igang/

Installationens logg: $LOG
EOF
