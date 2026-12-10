#!/usr/bin/env bash
# Nav|ERP — the `nav` command for an installation made by
# scripts/installera.sh (a Linux server) or scripts/installera-mac.sh (a
# Mac), linked as /usr/local/bin/nav. Everyday tasks without Docker
# knowledge: status, update, backup, logs, start/stop.
#
#   sudo nav status | uppdatera [version] | säkerhetskopia | loggar [tjänst]
#   sudo nav starta | stoppa | omstart | kod | adress | version | hjälp
#   sudo nav exempeldata | börja-om
#
# (On a Mac without sudo: Nav belongs to the logged-in user there.)
#
# Runs as the account that owns the installation (naverp on Linux): started
# by root or with sudo it switches to it, so files and the docker group are
# always the owner's.
#
# Written for bash 3.2 and the BSD tools as well as GNU (a Mac): no sed -i,
# stat, readlink -f, getent or sort -V outside the Linux-only paths, no
# associative arrays or ${x,,} — install-script.test.ts checks.
#
# A Linux installation is a git checkout at a tag; a Mac installation is a
# release archive (a Mac without Xcode's tools has no git), updated by
# unpacking the new version next to it. Environment (tests): NAV_IMAGE_TAG
# overrides the image version, NAV_ARCHIVE_URL the archive ({ref} = the
# version) and NAV_RELEASES_API the latest-release lookup.
set -euo pipefail

# The script's own path through the `nav` link.
resolve() {
  local path=$1 dir
  while [ -L "$path" ]; do
    dir=$(cd "$(dirname "$path")" && pwd -P)
    path=$(readlink "$path")
    case "$path" in /*) ;; *) path=$dir/$path ;; esac
  done
  echo "$(cd "$(dirname "$path")" && pwd -P)/$(basename "$path")"
}
SCRIPT=$(resolve "${BASH_SOURCE[0]}")
NAV_DIR=$(cd "$(dirname "$SCRIPT")/.." && pwd -P)
# The owner of the installation (ls rather than stat, which differs).
NAV_USER=$(ls -ld "$NAV_DIR" | awk '{ print $3 }')

IS_MAC=0
[ "$(uname -s)" = Darwin ] && IS_MAC=1
if [ "$IS_MAC" = 1 ]; then
  # Docker Desktop's command line, also when its link in /usr/local/bin is
  # missing.
  PATH="$PATH:/usr/local/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin"
  NAV_CMD="nav"
  WHERE="den här datorn"
else
  # Without sudo (a minimal Debian used as root, the Proxmox container) the
  # command is typed as root, plainly.
  NAV_CMD="sudo nav"
  command -v sudo > /dev/null 2>&1 || NAV_CMD="nav"
  WHERE="den här servern"
fi

if [ "$(id -un)" != "$NAV_USER" ]; then
  if [ "$(id -u)" = 0 ]; then
    if command -v runuser > /dev/null 2>&1; then
      exec runuser -u "$NAV_USER" -- env HOME="$(getent passwd "$NAV_USER" | cut -d: -f6)" "$SCRIPT" "$@"
    fi
    exec sudo -u "$NAV_USER" -H "$SCRIPT" "$@"
  fi
  if [ "$IS_MAC" = 1 ]; then
    echo "Nav är installerat för kontot $NAV_USER — kör kommandot när du är inloggad som $NAV_USER." >&2
  else
    echo "Kör kommandot med sudo (sudo nav $*) eller som $NAV_USER." >&2
  fi
  exit 1
fi
cd "$NAV_DIR"

if [ -t 1 ]; then
  BOLD=$'\e[1m'; GREEN=$'\e[32m'; YELLOW=$'\e[33m'; RED=$'\e[31m'; RESET=$'\e[0m'
else
  BOLD=""; GREEN=""; YELLOW=""; RED=""; RESET=""
fi
ok() { printf '%s✓%s %s\n' "$GREEN" "$RESET" "$1"; }
warn() { printf '%s!%s %s\n' "$YELLOW" "$RESET" "$1"; }
die() {
  printf '%s%s%s\n' "$RED" "$1" "$RESET" >&2
  exit 1
}

env_value() { sed -n "s/^$1=//p" .env | head -1; }

# KEY=value in .env in place (or appended). Written back into the same file,
# so it keeps its owner and mode 600 — no sed -i, which differs between GNU
# and BSD.
set_env_value() {
  local key=$1 value=$2
  if grep -q "^$key=" .env; then
    (umask 077 && awk -v key="$key" -v value="$value" 'BEGIN { FS = OFS = "=" } $1 == key { print key "=" value; next } { print }' .env > .env.ny)
    cat .env.ny > .env
    rm -f .env.ny
  else
    printf '%s=%s\n' "$key" "$value" >> .env
  fi
}

current_version() {
  local tag
  tag=$(env_value NAV_VERSION)
  # git only in a checkout: on a Mac without Xcode's tools the git command
  # opens an installation dialog.
  if [ -z "$tag" ] && [ -d .git ]; then
    tag=$(git describe --tags --always 2> /dev/null || true)
  fi
  echo "${tag:-okänd}"
}

# Docker Desktop on a Mac is an app: after a restart it runs only when its
# login item has started it, and it can be quit. The commands that need
# Docker start it.
need_docker() {
  docker info > /dev/null 2>&1 && return 0
  if [ "$IS_MAC" = 1 ]; then
    echo "Startar Docker Desktop…"
    open -g -a Docker 2> /dev/null || die "Hittar inte Docker Desktop. Installera det igen från https://www.docker.com/products/docker-desktop/"
    local _
    for _ in $(seq 1 60); do
      docker info > /dev/null 2>&1 && return 0
      sleep 3
    done
    die "Docker Desktop svarar inte. Öppna Docker i Program och försök igen."
  fi
  die "Docker svarar inte (docker info). Starta det med: sudo systemctl start docker"
}

wait_healthy() {
  local _
  for _ in $(seq 1 90); do
    [ "$(docker compose ps --format '{{.Health}}' web 2> /dev/null)" = healthy ] && return 0
    sleep 4
  done
  return 1
}

# The same check as the installer: a buildable service's missing image is
# only a warning to `docker compose pull`.
images_present() {
  local image
  for image in $(docker compose config --images api web); do
    docker image inspect "$image" > /dev/null 2>&1 || return 1
  done
}

latest_release() {
  local tags latest
  if [ -d .git ]; then
    tags=$(git ls-remote --tags --refs origin 'v*' | sed 's#.*refs/tags/##')
    latest=$(grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' <<< "$tags" | sort -V | tail -1 || true)
    echo "${latest:-$(sort -V <<< "$tags" | tail -1)}"
  else
    # A release archive (a Mac): GitHub's latest release.
    curl -fsSL "${NAV_RELEASES_API:-https://api.github.com/repos/ubbe76/Nav-ERP/releases/latest}" 2> /dev/null |
      sed -n 's/^ *"tag_name": *"\([^"]*\)".*/\1/p' | head -1 || true
  fi
}

cmd_status() {
  printf '%sNav|ERP%s version %s\n' "$BOLD" "$RESET" "$(current_version)"
  printf 'Adress:  %s\n' "$(env_value WEB_ORIGIN)"
  printf 'Katalog: %s\n\n' "$NAV_DIR"
  need_docker
  docker compose ps --format 'table {{.Service}}\t{{.Status}}'
  echo
  if wait_healthy_once; then ok "Nav svarar"; else warn "Nav svarar inte just nu — se: $NAV_CMD loggar"; fi
  local last
  last=$(ls -1t "$HOME"/backups/nav-erp/erp-*.sql.gz 2> /dev/null | head -1 || true)
  if [ -n "$last" ]; then
    ok "Senaste säkerhetskopia: $(basename "$last") ($(du -h "$last" | cut -f1))"
  else
    warn "Ingen säkerhetskopia än — ta en med: $NAV_CMD säkerhetskopia"
  fi
}

wait_healthy_once() { [ "$(docker compose ps --format '{{.Health}}' web 2> /dev/null)" = healthy ]; }

# Linux: the git checkout moves to the tag.
update_checkout() {
  local target=$1
  git fetch --quiet --depth 1 origin "refs/tags/$target:refs/tags/$target" || die "Hittar inte version $target."
  # A version before the installer has no nav command to come back with.
  git cat-file -e "$target:scripts/nav.sh" 2> /dev/null ||
    die "Version ${target#v} är äldre än installationsskriptet — nav kan inte gå tillbaka dit."
  git checkout --quiet "$target"
}

# A release archive (a Mac): the new version is unpacked next to this one
# and takes its place; .env moves over, and the previous version stays as
# <katalog>.forra until the next update. The directory keeps its name, so
# Docker Compose's project (and its database volume) stays the same.
update_archive() {
  local target=$1 url new=$NAV_DIR.ny old=$NAV_DIR.forra
  # A separate default: "{ref}" inside ${…:-…} would close the expansion.
  local default_url='https://github.com/ubbe76/Nav-ERP/archive/{ref}.tar.gz'
  url=${NAV_ARCHIVE_URL:-$default_url}
  url=$(printf '%s' "$url" | sed "s#{ref}#$target#g")
  rm -rf "$new"
  mkdir -p "$new"
  if ! curl -fsSL "$url" | tar -xzf - -C "$new" --strip-components 1; then
    rm -rf "$new"
    die "Hittar inte version $target."
  fi
  # A version before the Mac installer has no nav command for a Mac.
  if [ ! -f "$new/scripts/installera-mac.sh" ]; then
    rm -rf "$new"
    die "Version ${target#v} är äldre än Mac-installationen — nav kan inte gå dit."
  fi
  (umask 077 && cp .env "$new/.env")
  rm -rf "$old"
  mv "$NAV_DIR" "$old"
  mv "$new" "$NAV_DIR"
  # This shell stood in the directory that moved.
  cd "$NAV_DIR"
}

cmd_uppdatera() {
  local target=${1:-} current
  need_docker
  current=$(current_version)
  [ -n "$target" ] || target=$(latest_release)
  [ -n "$target" ] || die "Hittar ingen version att uppdatera till — har datorn kontakt med internet?"
  case "$target" in v*) ;; *) target="v$target" ;; esac
  if [ "${target#v}" = "$current" ]; then
    ok "Nav har redan version ${target#v} — inget att uppdatera."
    return 0
  fi
  if [ -d .git ] && [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    git status --short --untracked-files=no
    die "Filerna ovan är ändrade i $NAV_DIR — uppdateringen skulle skriva över dem. Ta bort ändringarna (git checkout -- <fil>) och försök igen."
  fi
  printf '%sUppdaterar Nav %s → %s%s\n' "$BOLD" "$current" "${target#v}" "$RESET"
  echo "Nyheterna i versionen: https://naverp.se/versioner/"

  echo "Säkerhetskopierar databasen först…"
  "$NAV_DIR/scripts/backup-db.sh" || die "Säkerhetskopian misslyckades — ingenting är uppdaterat."

  if [ -d .git ]; then
    update_checkout "$target"
  else
    update_archive "$target"
  fi
  # A key that a new version's .env.example has and this .env lacks is
  # added empty (its default) — never overwriting an existing value.
  local key
  while IFS= read -r key; do
    grep -q "^$key=" .env || printf '%s=\n' "$key" >> .env
  done < <(sed -n 's/^\([A-Z_][A-Z0-9_]*\)=.*/\1/p' .env.example)
  set_env_value NAV_VERSION "${NAV_IMAGE_TAG:-${target#v}}"

  echo "Hämtar version ${target#v}…"
  docker compose pull --quiet postgres api web || true
  if ! images_present; then
    warn "Det finns inga färdigbyggda images för $target — bygger här i stället (10–15 minuter)."
    docker compose build api
    docker compose build web
  fi
  docker compose up -d --no-build
  echo "Väntar på att Nav ska svara (nya databasändringar körs nu)…"
  if wait_healthy; then
    ok "Nav är uppdaterat till version ${target#v}."
  else
    die "Nav svarar inte efter uppdateringen. Se: $NAV_CMD loggar api — säkerhetskopian före uppdateringen ligger i $HOME/backups/nav-erp."
  fi
  prune_old_images
}

# The previous versions' images (about 1 GB a version): every Nav image but
# the ones this version runs. `docker image prune` alone removes only images
# without a name, and every version's images keep theirs.
prune_old_images() {
  local keep image
  keep=" $(docker compose config --images api web | tr '\n' ' ') "
  for image in $(docker images --format '{{.Repository}}:{{.Tag}}' | grep '^ghcr.io/ubbe76/nav-erp-' || true); do
    case "$keep" in
      *" $image "*) ;;
      *) docker image rm "$image" > /dev/null 2>&1 || true ;;
    esac
  done
  docker image prune -f > /dev/null 2>&1 || true
}

cmd_sakerhetskopia() {
  need_docker
  "$NAV_DIR/scripts/backup-db.sh"
  ok "Säkerhetskopian ligger i $HOME/backups/nav-erp"
}

cmd_loggar() {
  local service=${1:-}
  need_docker
  echo "Visar loggarna — avsluta med Ctrl+C."
  if [ -n "$service" ]; then
    docker compose logs --tail 100 -f "$service"
  else
    docker compose logs --tail 100 -f api web
  fi
}

# The made-up company to try Nav with (src/cli/exempeldata.ts in the api
# image; the user 2026-12-10 moved it out of the web app). Only on an
# installation without articles, customers, suppliers and resources — the
# command says what is in the way and changes nothing then.
cmd_exempeldata() {
  need_docker
  docker compose exec -T api test -f apps/api/dist/exempeldata.js 2> /dev/null ||
    die "Den här versionen av Nav saknar exempeldata-kommandot — uppdatera först: $NAV_CMD uppdatera"
  echo "Skapar exempeldata — ett påhittat företag att prova Nav med…"
  docker compose exec -T api node apps/api/dist/exempeldata.js
  ok "Klart. Logga in på $(env_value WEB_ORIGIN) och titta runt."
}

# Empties the database and starts Nav as a new installation: after trying
# it with exempeldata, real use can start on the same installation. A
# backup first, and the user must type RADERA on the terminal.
cmd_borja_om() {
  local answer=""
  need_docker
  { : < /dev/tty; } 2> /dev/null || die "$NAV_CMD börja-om frågar innan den tömmer databasen — kör kommandot i en terminal."
  printf '%sDet här tömmer databasen helt.%s Alla artiklar, ordrar, kunder, leverantörer,\n' "$RED" "$RESET"
  echo "bokföring, användare och filer i Nav tas bort, och Nav startar som en ny installation."
  echo "En säkerhetskopia tas först och ligger kvar i $HOME/backups/nav-erp."
  printf 'Skriv RADERA för att fortsätta: ' > /dev/tty
  IFS= read -r answer < /dev/tty || answer=""
  [ "$answer" = RADERA ] || die "Avbrutet — ingenting har ändrats."

  echo "Säkerhetskopierar databasen först…"
  "$NAV_DIR/scripts/backup-db.sh" || die "Säkerhetskopian misslyckades — ingenting har ändrats."
  # -v: the compose file's named volume, the database (erp_postgres_data).
  docker compose down -v
  docker compose up -d --no-build
  echo "Väntar på att Nav ska svara (databasen skapas på nytt)…"
  wait_healthy || die "Nav svarar inte efter omstarten. Se: $NAV_CMD loggar api"
  ok "Databasen är tömd och Nav har startat som en ny installation."
  echo "Skapa den första användaren på $(env_value WEB_ORIGIN)/register — engångskoden visas med: $NAV_CMD kod"
  echo "Vill du prova med exempeldata igen: $NAV_CMD exempeldata"
}

# Without an argument the address users open; with one, a new address —
# the server got another one (DHCP), a name instead of the IP address, or
# https behind a proxy. The API reads WEB_ORIGIN when it starts, so the
# services are recreated.
cmd_adress() {
  local new=${1:-} origin host port
  if [ -z "$new" ]; then
    env_value WEB_ORIGIN
    return 0
  fi
  case "$new" in
    http://* | https://*) origin=${new%/} ;;
    *)
      host=${new%%/*}
      host=${host%%:*}
      port=$(env_value WEB_PORT)
      origin="http://$host:${port:-3000}"
      ;;
  esac
  case "$origin" in
    *[[:space:]]* | http:// | https:// | http://:* | https://:*) die "Ogiltig adress: $new (t.ex. 192.168.1.50 eller nav.lokal)" ;;
  esac
  if [ "$origin" = "$(env_value WEB_ORIGIN)" ]; then
    ok "Nav öppnas redan på $origin"
    return 0
  fi
  need_docker
  set_env_value WEB_ORIGIN "$origin"
  docker compose up -d --no-build
  echo "Väntar på att Nav ska svara…"
  wait_healthy || die "Nav svarar inte efter bytet. Se: $NAV_CMD loggar api"
  ok "Nav öppnas nu på $origin"
}

cmd_kod() {
  local code
  code=$(env_value SETUP_CODE)
  if [ -n "$code" ]; then
    echo "Engångskoden för den första användaren: $code"
    echo "(Den behövs bara på $(env_value WEB_ORIGIN)/register så länge ingen användare finns.)"
  else
    need_docker
    docker compose logs api | grep -i "engångskod" | tail -1 || echo "Ingen engångskod hittades."
  fi
}

cmd_hjalp() {
  cat << EOF
${BOLD}nav${RESET} — sköt Nav|ERP på $WHERE

  $NAV_CMD status              läget: version, adress, tjänsterna, senaste säkerhetskopia
  $NAV_CMD uppdatera           uppdatera till senaste versionen (säkerhetskopierar först)
  $NAV_CMD uppdatera 0.8.43    uppdatera (eller gå tillbaka) till en viss version
  $NAV_CMD säkerhetskopia      ta en säkerhetskopia av databasen nu
  $NAV_CMD loggar [api|web]    visa loggarna (Ctrl+C avslutar)
  $NAV_CMD starta              starta Nav
  $NAV_CMD stoppa              stoppa Nav (datan finns kvar)
  $NAV_CMD omstart             starta om Nav
  $NAV_CMD kod                 engångskoden för den första användaren
  $NAV_CMD adress              adressen Nav öppnas på
  $NAV_CMD adress <adress>     byt adressen (t.ex. när serverns adress har ändrats)
  $NAV_CMD version             versionen som körs
  $NAV_CMD exempeldata         skapa ett påhittat företag att prova med (bara på en tom installation)
  $NAV_CMD börja-om            töm databasen och börja om från början (säkerhetskopierar först)

Programmet ligger i $NAV_DIR och ägs av kontot $NAV_USER.
Manualen: Hjälp i Nav. Fler versioner: https://naverp.se/versioner/
EOF
}

case "${1:-hjälp}" in
  status) cmd_status ;;
  uppdatera | update) shift; cmd_uppdatera "${1:-}" ;;
  säkerhetskopia | sakerhetskopia | backup) cmd_sakerhetskopia ;;
  loggar | logs) shift; cmd_loggar "${1:-}" ;;
  starta | start) need_docker; docker compose up -d --no-build && ok "Nav startar — se läget med: $NAV_CMD status" ;;
  stoppa | stop) need_docker; docker compose stop && ok "Nav är stoppat. Starta igen med: $NAV_CMD starta" ;;
  omstart | restart) need_docker; docker compose restart && ok "Nav startar om" ;;
  kod) cmd_kod ;;
  adress) shift; cmd_adress "${1:-}" ;;
  version) current_version ;;
  exempeldata) cmd_exempeldata ;;
  börja-om | borja-om) cmd_borja_om ;;
  hjälp | hjalp | help | -h | --help) cmd_hjalp ;;
  *)
    echo "Okänt kommando: $1" >&2
    cmd_hjalp >&2
    exit 2
    ;;
esac
