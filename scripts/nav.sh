#!/usr/bin/env bash
# Nav|ERP — the `nav` command for an installation made by
# scripts/installera.sh (linked as /usr/local/bin/nav). Everyday tasks
# without Docker knowledge: status, update, backup, logs, start/stop.
#
#   sudo nav status | uppdatera [version] | säkerhetskopia | loggar [tjänst]
#   sudo nav starta | stoppa | omstart | kod | adress | version | hjälp
#
# Runs as the service account that owns the checkout (naverp): started by
# root or with sudo it switches to it, so files and the docker group are
# always the service account's.
set -euo pipefail

SCRIPT=$(readlink -f "${BASH_SOURCE[0]}")
NAV_DIR=$(cd "$(dirname "$SCRIPT")/.." && pwd)
NAV_USER=$(stat -c %U "$NAV_DIR")

if [ "$(id -un)" != "$NAV_USER" ]; then
  if [ "$(id -u)" = 0 ]; then
    exec runuser -u "$NAV_USER" -- env HOME="$(getent passwd "$NAV_USER" | cut -d: -f6)" "$SCRIPT" "$@"
  fi
  echo "Kör kommandot med sudo (sudo nav $*) eller som $NAV_USER." >&2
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

current_version() {
  local tag
  tag=$(env_value NAV_VERSION)
  echo "${tag:-$(git describe --tags --always 2> /dev/null || echo okänd)}"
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
  tags=$(git ls-remote --tags --refs origin 'v*' | sed 's#.*refs/tags/##')
  latest=$(grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' <<< "$tags" | sort -V | tail -1 || true)
  echo "${latest:-$(sort -V <<< "$tags" | tail -1)}"
}

cmd_status() {
  printf '%sNav|ERP%s version %s\n' "$BOLD" "$RESET" "$(current_version)"
  printf 'Adress:  %s\n' "$(env_value WEB_ORIGIN)"
  printf 'Katalog: %s\n\n' "$NAV_DIR"
  docker compose ps --format 'table {{.Service}}\t{{.Status}}'
  echo
  if wait_healthy_once; then ok "Nav svarar"; else warn "Nav svarar inte just nu — se: sudo nav loggar"; fi
  local last
  last=$(ls -1t "$HOME"/backups/nav-erp/erp-*.sql.gz 2> /dev/null | head -1 || true)
  if [ -n "$last" ]; then
    ok "Senaste säkerhetskopia: $(basename "$last") ($(du -h "$last" | cut -f1))"
  else
    warn "Ingen säkerhetskopia än — ta en med: sudo nav säkerhetskopia"
  fi
}

wait_healthy_once() { [ "$(docker compose ps --format '{{.Health}}' web 2> /dev/null)" = healthy ]; }

cmd_uppdatera() {
  local target=${1:-} current
  current=$(current_version)
  [ -n "$target" ] || target=$(latest_release)
  [ -n "$target" ] || die "Hittar ingen version att uppdatera till — har servern kontakt med internet?"
  [[ "$target" == v* ]] || target="v$target"
  if [ "${target#v}" = "$current" ]; then
    ok "Nav har redan version ${target#v} — inget att uppdatera."
    return 0
  fi
  if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    git status --short --untracked-files=no
    die "Filerna ovan är ändrade i $NAV_DIR — uppdateringen skulle skriva över dem. Ta bort ändringarna (git checkout -- <fil>) och försök igen."
  fi
  printf '%sUppdaterar Nav %s → %s%s\n' "$BOLD" "$current" "${target#v}" "$RESET"
  echo "Nyheterna i versionen: https://naverp.se/versioner/"

  echo "Säkerhetskopierar databasen först…"
  "$NAV_DIR/scripts/backup-db.sh" || die "Säkerhetskopian misslyckades — ingenting är uppdaterat."

  git fetch --quiet --depth 1 origin "refs/tags/$target:refs/tags/$target" || die "Hittar inte version $target."
  # A version before the installer has no nav command to come back with.
  git cat-file -e "$target:scripts/nav.sh" 2> /dev/null ||
    die "Version ${target#v} är äldre än installationsskriptet — nav kan inte gå tillbaka dit."
  git checkout --quiet "$target"
  # A key that a new version's .env.example has and this .env lacks is
  # added empty (its default) — never overwriting an existing value.
  local key
  while IFS= read -r key; do
    grep -q "^$key=" .env || printf '%s=\n' "$key" >> .env
  done < <(sed -n 's/^\([A-Z_][A-Z0-9_]*\)=.*/\1/p' .env.example)
  if grep -q '^NAV_VERSION=' .env; then
    sed -i "s/^NAV_VERSION=.*/NAV_VERSION=${target#v}/" .env
  else
    printf 'NAV_VERSION=%s\n' "${target#v}" >> .env
  fi

  echo "Hämtar version ${target#v}…"
  docker compose pull --quiet postgres api web || true
  if ! images_present; then
    warn "Det finns inga färdigbyggda images för $target — bygger på servern (10–15 minuter)."
    docker compose build api
    docker compose build web
  fi
  docker compose up -d --no-build
  echo "Väntar på att Nav ska svara (nya databasändringar körs nu)…"
  if wait_healthy; then
    ok "Nav är uppdaterat till version ${target#v}."
  else
    die "Nav svarar inte efter uppdateringen. Se: sudo nav loggar api — säkerhetskopian före uppdateringen ligger i $HOME/backups/nav-erp."
  fi
  # Old images and build cache take room; the running ones are kept.
  docker image prune -f > /dev/null 2>&1 || true
}

cmd_sakerhetskopia() {
  "$NAV_DIR/scripts/backup-db.sh"
  ok "Säkerhetskopian ligger i $HOME/backups/nav-erp"
}

cmd_loggar() {
  local service=${1:-}
  echo "Visar loggarna — avsluta med Ctrl+C."
  if [ -n "$service" ]; then
    docker compose logs --tail 100 -f "$service"
  else
    docker compose logs --tail 100 -f api web
  fi
}

cmd_kod() {
  local code
  code=$(env_value SETUP_CODE)
  if [ -n "$code" ]; then
    echo "Engångskoden för den första användaren: $code"
    echo "(Den behövs bara på $(env_value WEB_ORIGIN)/register så länge ingen användare finns.)"
  else
    docker compose logs api | grep -i "engångskod" | tail -1 || echo "Ingen engångskod hittades."
  fi
}

cmd_hjalp() {
  cat << EOF
${BOLD}nav${RESET} — sköt Nav|ERP på den här servern (kör med sudo)

  sudo nav status              läget: version, adress, tjänsterna, senaste säkerhetskopia
  sudo nav uppdatera           uppdatera till senaste versionen (säkerhetskopierar först)
  sudo nav uppdatera 0.8.42    uppdatera (eller gå tillbaka) till en viss version
  sudo nav säkerhetskopia      ta en säkerhetskopia av databasen nu
  sudo nav loggar [api|web]    visa loggarna (Ctrl+C avslutar)
  sudo nav starta              starta Nav
  sudo nav stoppa              stoppa Nav (datan finns kvar)
  sudo nav omstart             starta om Nav
  sudo nav kod                 engångskoden för den första användaren
  sudo nav adress              adressen Nav öppnas på
  sudo nav version             versionen som körs

Programmet ligger i $NAV_DIR och ägs av kontot $NAV_USER.
Manualen: Hjälp i Nav. Fler versioner: https://naverp.se/versioner/
EOF
}

case "${1:-hjälp}" in
  status) cmd_status ;;
  uppdatera | update) shift; cmd_uppdatera "${1:-}" ;;
  säkerhetskopia | sakerhetskopia | backup) cmd_sakerhetskopia ;;
  loggar | logs) shift; cmd_loggar "${1:-}" ;;
  starta | start) docker compose up -d --no-build && ok "Nav startar — se läget med: sudo nav status" ;;
  stoppa | stop) docker compose stop && ok "Nav är stoppat. Starta igen med: sudo nav starta" ;;
  omstart | restart) docker compose restart && ok "Nav startar om" ;;
  kod) cmd_kod ;;
  adress) env_value WEB_ORIGIN ;;
  version) current_version ;;
  hjälp | hjalp | help | -h | --help) cmd_hjalp ;;
  *)
    echo "Okänt kommando: $1" >&2
    cmd_hjalp >&2
    exit 2
    ;;
esac
