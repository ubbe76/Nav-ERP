#!/usr/bin/env bash
# Nav|ERP — install in a container on Proxmox VE.
#
# In the Proxmox server's shell (the node's Shell in the web interface, as
# root):
#
#   curl -fsSL https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera-proxmox.sh | bash
#
# What it does, in order (the user's wish 2026-12-10, after asking about the
# Proxmox VE helper scripts — not submitted there, our own):
#   1. checks the host (Proxmox VE, root, x86) and picks the container's
#      settings: the next free id, 2 cores, 2 GB memory, 20 GB disk on the
#      storage for containers, the bridge vmbr0 with an address from DHCP —
#      all shown, and created only after a yes,
#   2. downloads the newest Debian template Nav is tried on (pveam),
#   3. creates an unprivileged container with nesting and keyctl (what
#      Docker needs in an LXC container) that starts with the host and has
#      its time zone, starts it and waits for its network,
#   4. updates Debian in it and runs installera.sh there with --ja: Docker,
#      the account naverp, Nav, the nightly backup and the `nav` command —
#      its summary (address, one-time code, SECRETS_KEY) is shown as it is,
#   5. gives the web interface's Console a root shell in the container
#      (cmode shell — the way in, the container has no password; whoever
#      reaches the console in Proxmox is already its administrator), puts
#      nav where pct exec finds it and writes the address and the commands
#      into the container's notes.
#
# Options (all optional):
#   --id <nummer>          the container's id (default the next free)
#   --namn <namn>          its host name (default nav-erp)
#   --lagring <namn>       the storage for its disk (default local-lvm,
#                          local-zfs or the one with the most room)
#   --disk <GB>            disk size (default 20)
#   --minne <MB>           memory (default 2048)
#   --karnor <antal>       CPU cores (default 2)
#   --brygga <namn>        network bridge (default vmbr0)
#   --vlan <nummer>        VLAN tag on the container's network card
#   --ip <adress/prefix>   a fixed address, e.g. 192.168.1.50/24 (default DHCP)
#   --gateway <adress>     the gateway with --ip (default the host's)
#   --version <tagg>       a given Nav version (v0.8.44), not the latest
#   --port <nummer>        Nav's web port in the container (default 3000)
#   --ja                   no questions: the defaults (for automation)
#   --hjalp                this help
# Environment: NAV_INSTALLER_URL (installera.sh, default main on GitHub) —
# tests use a branch's; NAV_REPO_URL and NAV_IMAGE_TAG are passed on to
# installera.sh in the container.
set -euo pipefail

INSTALLER_URL=${NAV_INSTALLER_URL:-https://raw.githubusercontent.com/ubbe76/Nav-ERP/main/scripts/installera.sh}
LOG=/var/log/nav-proxmox.log
# Debian releases installera.sh is tried on, newest first. A newer one waits
# until Docker's apt repository has it and the script is tried on it.
DEBIAN_RELEASES="13 12"
MIN_PVE_MAJOR=8
MIN_FREE_GB=6

CTID=""
NAME=nav-erp
STORAGE=""
DISK_GB=20
MEMORY_MB=2048
SWAP_MB=512
CORES=2
BRIDGE=vmbr0
VLAN=""
IP_CIDR=""
GATEWAY=""
NAV_REF=""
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
# of the log and stops.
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

# A command in the container, with a clean environment: the host's locale
# (sv_SE …) is usually missing there and would fill the output with
# warnings.
in_ct() {
  pct exec "$CTID" -- env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    HOME=/root LANG=C.UTF-8 TERM="${TERM:-dumb}" "$@"
}

# --- Questions --------------------------------------------------------------
# Read from /dev/tty: with `curl … | bash` the script itself is on stdin.
# No terminal (or --ja) = the default.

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
Installerar Nav|ERP i en ny LXC på den här Proxmox-servern.

  bash installera-proxmox.sh [val]

  --id <nummer>          LXC:ns id (förval nästa lediga)
  --namn <namn>          LXC:ns namn (förval nav-erp)
  --lagring <namn>       lagringen för LXC:ns disk (förval local-lvm, local-zfs
                         eller den med mest ledigt)
  --disk <GB>            diskens storlek (förval 20)
  --minne <MB>           minne (förval 2048)
  --karnor <antal>       processorkärnor (förval 2)
  --brygga <namn>        nätverksbrygga (förval vmbr0)
  --vlan <nummer>        VLAN-tagg på LXC:ns nätverkskort
  --ip <adress/prefix>   en fast adress, t.ex. 192.168.1.50/24 (förval DHCP)
  --gateway <adress>     gatewayen till --ip (förval Proxmox-serverns)
  --version <tagg>       en viss version av Nav (v0.8.44) i stället för den senaste
  --port <nummer>        Navs port i LXC:n (förval 3000)
  --ja                   inga frågor — förvalen gäller
  --hjalp                den här hjälpen
HELP
}

while [ $# -gt 0 ]; do
  case "$1" in
    --id) CTID=${2:?--id behöver ett nummer}; shift 2 ;;
    --namn) NAME=${2:?--namn behöver ett namn}; shift 2 ;;
    --lagring) STORAGE=${2:?--lagring behöver en lagring}; shift 2 ;;
    --disk) DISK_GB=${2:?--disk behöver en storlek i GB}; shift 2 ;;
    --minne) MEMORY_MB=${2:?--minne behöver en storlek i MB}; shift 2 ;;
    --karnor | --kärnor) CORES=${2:?--karnor behöver ett antal}; shift 2 ;;
    --brygga) BRIDGE=${2:?--brygga behöver ett namn}; shift 2 ;;
    --vlan) VLAN=${2:?--vlan behöver ett nummer}; shift 2 ;;
    --ip) IP_CIDR=${2:?--ip behöver en adress}; shift 2 ;;
    --gateway) GATEWAY=${2:?--gateway behöver en adress}; shift 2 ;;
    --version) NAV_REF=${2:?--version behöver en version}; shift 2 ;;
    --port) PORT=${2:?--port behöver ett portnummer}; shift 2 ;;
    --ja) ASSUME_YES=1; shift ;;
    --hjalp | --hjälp | -h | --help) usage; exit 0 ;;
    *) echo "Okänt val: $1 (se --hjalp)" >&2; exit 2 ;;
  esac
done

is_number() { [[ "$1" =~ ^[0-9]+$ ]]; }

# --- 1. The host and the container's settings -------------------------------

[ "$(id -u)" = 0 ] || {
  echo "Skriptet körs som root i Proxmox-serverns skal (Shell på servern i Proxmox webbgränssnitt)." >&2
  exit 1
}
: > "$LOG"
chmod 600 "$LOG"
echo "Nav|ERP Proxmox-installation $(date -Is)" >> "$LOG"

printf '%sNav|ERP — installation på Proxmox VE%s\n' "$BOLD" "$RESET"
printf 'Skriptet skapar en ny LXC på den här servern och installerar Nav i den.\n'

step "Kontrollerar Proxmox-servern"

for tool in pct pveam pvesm pvesh pveversion; do
  command -v "$tool" > /dev/null 2>&1 ||
    die "Hittar inte $tool — skriptet körs på en Proxmox VE-server. På en vanlig Linux-server: installera.sh (se naverp.se/kom-igang)."
done
PVE_VERSION=$(pveversion 2> /dev/null | sed -n 's|^pve-manager/\([0-9][0-9.]*\).*|\1|p')
[ -n "$PVE_VERSION" ] || die "Kunde inte läsa Proxmox-versionen (pveversion)."
if [ "${PVE_VERSION%%.*}" -lt "$MIN_PVE_MAJOR" ]; then
  warn "Proxmox VE $PVE_VERSION — skriptet är provat på version $MIN_PVE_MAJOR och senare."
  confirm "Fortsätta ändå?" nej || die "För gammal Proxmox VE."
fi
ok "Proxmox VE $PVE_VERSION"

ARCH=$(dpkg --print-architecture 2> /dev/null || uname -m)
case "$ARCH" in
  amd64 | x86_64) ok "Arkitektur amd64" ;;
  *) die "Processorarkitekturen $ARCH stöds inte — Proxmox mallar för Debian finns för x86 (amd64)." ;;
esac

for value in "$DISK_GB" "$MEMORY_MB" "$CORES"; do
  is_number "$value" && [ "$value" -gt 0 ] || die "Ogiltigt värde: $value (disk, minne och kärnor är heltal)."
done
[ "$MEMORY_MB" -ge 1536 ] || warn "$MEMORY_MB MB minne — Nav behöver omkring 1 GB, och 2 GB rekommenderas."
[ -z "$VLAN" ] || { is_number "$VLAN" && [ "$VLAN" -ge 1 ] && [ "$VLAN" -le 4094 ]; } || die "Ogiltig VLAN-tagg: $VLAN"
[ -z "$PORT" ] || { is_number "$PORT" && [ "$PORT" -ge 1 ] && [ "$PORT" -le 65535 ]; } || die "Ogiltig port: $PORT"

ip link show "$BRIDGE" > /dev/null 2>&1 ||
  die "Hittar ingen nätverksbrygga $BRIDGE på servern. Välj en annan med --brygga (se Nätverk under servern i Proxmox)."
ok "Nätverksbrygga $BRIDGE"

if [ -n "$CTID" ]; then
  is_number "$CTID" || die "Ogiltigt id: $CTID"
  pvesh get /cluster/nextid --vmid "$CTID" > /dev/null 2>&1 ||
    die "Id $CTID används redan av en LXC eller virtuell maskin. Välj ett annat med --id."
else
  CTID=$(pvesh get /cluster/nextid 2> /dev/null) || die "Kunde inte få ett ledigt id (pvesh get /cluster/nextid)."
fi
ok "Id $CTID"

existing=$(pct list 2> /dev/null | awk -v name="$NAME" 'NR > 1 && $NF == name { print $1; exit }' || true)
if [ -n "$existing" ]; then
  warn "Det finns redan en LXC som heter $NAME (id $existing) — kanske en tidigare installation."
  note "Den rörs inte. Uppdatera Nav i den med: pct exec $existing -- nav uppdatera"
  confirm "Skapa en till ändå?" nej || die "Det finns redan en LXC $NAME."
fi

# Storages that hold container disks on this node, active: name and free KiB.
storages=$(pvesm status --content rootdir 2> /dev/null | awk 'NR > 1 && $3 == "active" { print $1, $6 }')
[ -n "$storages" ] || die "Hittar ingen aktiv lagring för LXC (innehållet Container) på servern."
if [ -z "$STORAGE" ]; then
  for preferred in local-lvm local-zfs; do
    if awk -v s="$preferred" '$1 == s { found = 1 } END { exit !found }' <<< "$storages"; then
      STORAGE=$preferred
      break
    fi
  done
  [ -n "$STORAGE" ] || STORAGE=$(sort -k2 -n -r <<< "$storages" | awk 'NR == 1 { print $1 }')
  if [ "$(wc -l <<< "$storages")" -gt 1 ]; then
    note "Lagringar för containrar: $(awk '{ printf "%s%s (%d GB ledigt)", sep, $1, $2 / 1048576; sep = ", " }' <<< "$storages")"
    STORAGE=$(ask "Lagring för Navs LXC" "$STORAGE")
  fi
fi
free_kib=$(awk -v s="$STORAGE" '$1 == s { print $2 }' <<< "$storages")
[ -n "$free_kib" ] || die "Lagringen $STORAGE finns inte, är inte aktiv eller tar inte containrar."
free_gb=$((free_kib / 1048576))
# Nav itself takes about 4 GB at once (Debian, Docker, the images). A thin
# storage (local-lvm, ZFS) gives the container's disk only what is written,
# so less room than the disk's size is a warning, not a stop.
[ "$free_gb" -ge "$MIN_FREE_GB" ] ||
  die "Lagringen $STORAGE har bara $free_gb GB ledigt — Nav behöver minst $MIN_FREE_GB GB. Välj en annan med --lagring."
if [ "$free_gb" -lt "$DISK_GB" ]; then
  warn "Lagringen $STORAGE har $free_gb GB ledigt, mindre än LXC:ns disk på $DISK_GB GB."
  note "På en tunt allokerad lagring (local-lvm, ZFS) tar disken bara det som skrivs — Nav tar"
  note "omkring 4 GB och databasen växer med tiden. Håll ett öga på lagringen i Proxmox."
  confirm "Fortsätta?" ja || die "Avbrutet — ingenting har skapats. Välj en annan lagring med --lagring eller en mindre disk med --disk."
fi
ok "Lagring $STORAGE ($free_gb GB ledigt)"

host_gateway() { ip -4 route show default 2> /dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "via") { print $(i + 1); exit } }'; }

if [ -z "$IP_CIDR" ]; then
  note "LXC:n får sin adress från routern (DHCP). Nav behöver samma adress hela tiden —"
  note "reservera den i routern efteråt, eller ge LXC:n en fast adress nu."
  IP_CIDR=$(ask "Fast adress, t.ex. 192.168.1.50/24, eller dhcp" dhcp)
fi
if [ -n "$IP_CIDR" ] && [ "$IP_CIDR" != dhcp ]; then
  [[ "$IP_CIDR" == */* ]] || IP_CIDR="$IP_CIDR/24"
  [[ "$IP_CIDR" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+/[0-9]+$ ]] || die "Ogiltig adress: $IP_CIDR (t.ex. 192.168.1.50/24)"
  [ -n "$GATEWAY" ] || GATEWAY=$(host_gateway)
  [ -n "$GATEWAY" ] || GATEWAY=$(ask "Gateway" "")
  [[ "$GATEWAY" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Ogiltig gateway: ${GATEWAY:-(ingen)} — ange den med --gateway."
  if ping -c 1 -W 1 "${IP_CIDR%/*}" > /dev/null 2>&1; then
    warn "Något svarar redan på ${IP_CIDR%/*} — två enheter med samma adress fungerar inte."
    confirm "Använda adressen ändå?" nej || die "Adressen ${IP_CIDR%/*} används redan. Välj en annan med --ip."
  fi
  NET0="name=eth0,bridge=$BRIDGE,ip=$IP_CIDR,gw=$GATEWAY"
  NET_TEXT="$IP_CIDR, gateway $GATEWAY"
else
  IP_CIDR=""
  NET0="name=eth0,bridge=$BRIDGE,ip=dhcp"
  NET_TEXT="adress från DHCP"
fi
[ -z "$VLAN" ] || { NET0="$NET0,tag=$VLAN"; NET_TEXT="$NET_TEXT, VLAN $VLAN"; }

# Written out rather than with printf's widths, which count å, ä and ö twice.
cat << EOF

    LXC:n som skapas:
      Id och namn    $CTID $NAME
      Processor      $CORES kärnor
      Minne          $MEMORY_MB MB
      Disk           $DISK_GB GB på $STORAGE
      Nätverk        $BRIDGE, $NET_TEXT
      Övrigt         utan privilegier, med nesting och keyctl (för Docker),
                     startar när Proxmox-servern startar
EOF
confirm "Skapa LXC:n och installera Nav?" ja || die "Avbrutet — ingenting har skapats."

# --- 2. The template --------------------------------------------------------

step "Debian-mallen"
template_storages=$(pvesm status --content vztmpl 2> /dev/null | awk 'NR > 1 && $3 == "active" { print $1 }')
[ -n "$template_storages" ] || die "Hittar ingen aktiv lagring för mallar (innehållet Container template) på servern."
TEMPLATE_STORAGE=$(grep -x local <<< "$template_storages" || head -1 <<< "$template_storages")
run "Hämta listan över mallar" pveam update
available=$(pveam available --section system 2> /dev/null | awk '{ print $2 }')
TEMPLATE=""
for release in $DEBIAN_RELEASES; do
  TEMPLATE=$(grep -E "^debian-$release-standard_.*_amd64\.tar\.(zst|xz|gz)$" <<< "$available" | sort -V | tail -1 || true)
  [ -n "$TEMPLATE" ] && break
done
[ -n "$TEMPLATE" ] || die "Hittar ingen mall för Debian $DEBIAN_RELEASES i Proxmox mallista (pveam available)."
if grep -qF "vztmpl/$TEMPLATE" <<< "$(pveam list "$TEMPLATE_STORAGE" 2> /dev/null)"; then
  ok "$TEMPLATE finns redan på $TEMPLATE_STORAGE"
else
  note "Hämtar $TEMPLATE …"
  run "Hämta $TEMPLATE" pveam download "$TEMPLATE_STORAGE" "$TEMPLATE"
  ok "$TEMPLATE hämtad till $TEMPLATE_STORAGE"
fi

# --- 3. The container -------------------------------------------------------

step "LXC:n"
run "Skapa LXC:n $CTID" pct create "$CTID" "$TEMPLATE_STORAGE:vztmpl/$TEMPLATE" \
  --hostname "$NAME" --cores "$CORES" --memory "$MEMORY_MB" --swap "$SWAP_MB" \
  --rootfs "$STORAGE:$DISK_GB" --net0 "$NET0" \
  --unprivileged 1 --features nesting=1,keyctl=1 \
  --onboot 1 --timezone host --tags nav-erp --cmode shell
ok "LXC $CTID ($NAME) skapad"
run "Starta LXC:n" pct start "$CTID"

CT_IP=""
for _ in $(seq 1 60); do
  CT_IP=$(in_ct ip -4 -o addr show dev eth0 scope global 2> /dev/null | awk '{ split($4, a, "/"); print a[1]; exit }' || true)
  [ -n "$CT_IP" ] && break
  sleep 2
done
[ -n "$CT_IP" ] || die "LXC:n fick ingen adress på två minuter. Får $BRIDGE adresser från routern (DHCP)? Ange annars en fast med --ip. LXC:n $CTID finns kvar — ta bort den med: pct destroy $CTID"
ok "LXC:n har adressen $CT_IP"
for _ in $(seq 1 30); do
  in_ct getent hosts deb.debian.org > /dev/null 2>&1 && break
  sleep 2
done
in_ct getent hosts deb.debian.org > /dev/null 2>&1 ||
  die "LXC:n når inte internet (deb.debian.org). Kontrollera gatewayen och DNS. LXC:n $CTID finns kvar — ta bort den med: pct destroy $CTID"
ok "LXC:n når internet"

note "Uppdaterar Debian i LXC:n …"
run "Uppdatera paketlistan i LXC:n" in_ct apt-get update
run "Uppdatera Debian i LXC:n" in_ct env DEBIAN_FRONTEND=noninteractive \
  apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold full-upgrade
ok "Debian är uppdaterat"

# --- 4. Nav in the container ------------------------------------------------

step "Installerar Nav i LXC:n"
installer=$(mktemp)
trap 'rm -f "$installer"' EXIT
curl -fsSL "$INSTALLER_URL" -o "$installer" || die "Kunde inte hämta installationsskriptet ($INSTALLER_URL)."
run "Kopiera installationsskriptet till LXC:n" pct push "$CTID" "$installer" /root/installera-nav.sh --perms 0700

installer_env=()
[ -z "${NAV_REPO_URL:-}" ] || installer_env+=("NAV_REPO_URL=$NAV_REPO_URL")
[ -z "${NAV_IMAGE_TAG:-}" ] || installer_env+=("NAV_IMAGE_TAG=$NAV_IMAGE_TAG")
installer_args=(--ja)
[ -z "$NAV_REF" ] || installer_args+=(--version "$NAV_REF")
[ -z "$PORT" ] || installer_args+=(--port "$PORT")
echo "\$ pct exec $CTID -- bash /root/installera-nav.sh ${installer_args[*]}" >> "$LOG"
if ! in_ct "${installer_env[@]}" bash /root/installera-nav.sh "${installer_args[@]}" < /dev/null; then
  printf '\n' >&2
  note "LXC:n $CTID finns kvar. Installationens logg i LXC:n:"
  note "  pct exec $CTID -- cat /var/log/nav-installera.log"
  note "Rätta felet och kör om installationen där (den börjar om säkert):"
  note "  pct exec $CTID -- bash /root/installera-nav.sh --ja"
  die "Installationen i LXC:n misslyckades."
fi

# --- 5. Notes and the summary -----------------------------------------------

# pct exec, pct enter and the Console (cmode shell: lxc-attach --clear-env)
# all run with PATH /sbin:/bin:/usr/sbin:/usr/bin — not /usr/local/bin, where
# installera.sh puts nav (nav.sh follows the links to its checkout).
in_ct ln -sf /usr/local/bin/nav /usr/sbin/nav

WEB_ORIGIN=$(in_ct sed -n 's/^WEB_ORIGIN=//p' /home/naverp/Nav-ERP/.env 2> /dev/null | head -1 || true)
WEB_ORIGIN=${WEB_ORIGIN:-http://$CT_IP:${PORT:-3000}}
pct set "$CTID" --description "# Nav|ERP

Öppna Nav: [$WEB_ORIGIN]($WEB_ORIGIN)

Kommandot **nav** i LXC:ns konsol (Console ovan), eller i Proxmox-serverns skal med \`pct enter $CTID\`:

- \`nav status\` — läget
- \`nav uppdatera\` — ny version (säkerhetskopierar först)
- \`nav säkerhetskopia\` — säkerhetskopiera databasen nu
- \`nav hjälp\` — alla kommandon

[naverp.se](https://naverp.se) · [Kom igång](https://naverp.se/kom-igang/)" > /dev/null 2>&1 || true

dhcp_note=""
[ -n "$IP_CIDR" ] || dhcp_note="
  Adressen:      $CT_IP kommer från routern (DHCP). Reservera den i routern
                 så att den inte byts — Nav behöver samma adress. Byts den
                 ändå: nav adress <ny adress> i LXC:n."

cat << EOF

${BOLD}Nav körs i LXC $CTID ($NAME) på den här Proxmox-servern.${RESET}

  Kommandot nav: i LXC:ns konsol (Console i Proxmox), eller härifrån:
                   pct enter $CTID          och sedan  nav status
                   pct exec $CTID -- nav status
  LXC:n startar när Proxmox-servern startar.$dhcp_note
  Säkerhetskopian varje natt hamnar i LXC:n. Säkerhetskopiera också
  hela LXC:n med Proxmox (Datacenter → Backup) till en annan disk eller
  en Proxmox Backup Server.

Installationens logg: $LOG (och /var/log/nav-installera.log i LXC:n)
EOF
