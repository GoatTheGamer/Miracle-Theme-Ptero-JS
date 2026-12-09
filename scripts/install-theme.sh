#!/usr/bin/env bash
# =============================================================================
# Miracle Cloud theme installer for an existing ptero-js panel.
#
# Copies the Miracle Cloud theme, the appearance manager and the Minecraft
# plugin manager into a panel that is already installed, patches the small
# integration points, type-checks the result and restarts the panel service.
#
# Usage:
#   bash scripts/install-theme.sh [--dir /path/to/ptero-js] [--skip-check] [--no-restart]
#   bash install.sh theme            (same thing, target defaults to the panel dir)
#
# Rollback: every file that is changed is copied to
#   <panel>/.theme-backup/<timestamp>/
# =============================================================================
set -Eeuo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${APP_DIR:-}"
SKIP_CHECK=0
NO_RESTART=0

while [[ $# -gt 0 ]]; do
    case "$1" in
        --dir) TARGET="${2:-}"; shift 2 ;;
        --dir=*) TARGET="${1#*=}"; shift ;;
        --skip-check) SKIP_CHECK=1; shift ;;
        --no-restart) NO_RESTART=1; shift ;;
        -h|--help)
            echo "Usage: bash scripts/install-theme.sh [--dir PATH] [--skip-check] [--no-restart]"
            exit 0
            ;;
        *) echo "Unknown option: $1"; exit 1 ;;
    esac
done

red() { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
blue() { printf '\033[36m%s\033[0m\n' "$*"; }
warn() { printf '\033[33m%s\033[0m\n' "$*"; }

# A panel folder has the entry point, the backend and the client assets.
is_panel() {
    local dir="${1%/}"
    [[ -n "$dir" && -d "$dir" ]] || return 1
    [[ -f "$dir/server.ts" ]] || return 1
    [[ -f "$dir/package.json" ]] || return 1
    [[ -d "$dir/backend/src/api" ]] || return 1
    return 0
}

CANDIDATES=()
add_candidate() {
    local dir="${1%/}"
    [[ -n "$dir" ]] || return 1
    is_panel "$dir" || return 1
    local real
    real="$(cd "$dir" && pwd -P)"
    for existing in ${CANDIDATES[@]+"${CANDIDATES[@]}"}; do
        [[ "$existing" == "$real" ]] && return 1
    done
    CANDIDATES+=("$real")
    return 0
}

detect_panels() {
    CANDIDATES=()
    # 1. Explicit choice or the folder this script was started from.
    add_candidate "${APP_DIR:-}" || true
    if [[ "${PWD:-}" != "$SRC_DIR" ]]; then add_candidate "$PWD" || true; fi

    # 2. The folder of any running panel process. This is the strongest signal.
    for proc in /proc/[0-9]*; do
        [[ -r "$proc/cmdline" ]] || continue
        if tr '\0' ' ' < "$proc/cmdline" 2>/dev/null | grep -q "server\.ts"; then
            add_candidate "$(readlink -f "$proc/cwd" 2>/dev/null)" || true
        fi
    done

    # 3. Common install locations.
    for dir in /root/ptero-js /opt/ptero-js /var/www/ptero-js /srv/ptero-js \
               "${HOME:-/root}/ptero-js" /root/ptero-js-main /opt/ptero-js-main; do
        add_candidate "$dir" || true
    done
    for dir in /home/*/ptero-js /home/*/*/ptero-js; do
        add_candidate "$dir" || true
    done

    # 4. A short search under the usual roots.
    for root in /root /opt /srv /var/www /home /workspace; do
        [[ -d "$root" ]] || continue
        while IFS= read -r entry; do
            add_candidate "$(dirname "$entry")" || true
        done < <(find "$root" -maxdepth 3 -type f -name server.ts 2>/dev/null | head -20)
    done
}

# The theme payload must sit next to this script. Check that first, so the
# installer never half-copies files and then restarts the panel.
REQUIRED_FILES=(
    backend/src/appearance/presets.ts
    backend/src/appearance/service.ts
    backend/src/appearance/router.ts
    backend/src/plugins/router.ts
    backend/src/plugins/service.ts
    backend/src/plugins/sources.ts
    backend/src/views/server/plugins.ejs
    backend/src/views/admin/appearance.ejs
    frontend/public/themes/miracle/miracle.css
    frontend/public/themes/miracle/admin.css
    frontend/public/themes/miracle/panel.css
    frontend/public/themes/miracle/miracle.js
    frontend/public/themes/miracle/logo.svg
    scripts/theme-patch.mjs
)
MISSING_FILES=()
for req in "${REQUIRED_FILES[@]}"; do
    [[ -f "$SRC_DIR/$req" ]] || MISSING_FILES+=("$req")
done
if [[ ${#MISSING_FILES[@]} -gt 0 ]]; then
    red "The Miracle Cloud theme files are not in this folder:"
    red "  $SRC_DIR"
    for miss in "${MISSING_FILES[@]}"; do echo "  missing: $miss"; done
    echo
    echo "Run the installer from the theme package folder. That folder contains"
    echo "backend/src/appearance and frontend/public/themes/miracle."
    echo "Example:"
    echo "  tar -xzf miracle-cloud-theme.tar.gz"
    echo "  cd miracle-cloud-theme"
    echo "  bash install.sh theme"
    exit 2
fi

if [[ -n "$TARGET" && "${TARGET%/}" != "${APP_DIR:-}" ]]; then
    # --dir was given explicitly: use it, but still check it.
    if ! is_panel "$TARGET"; then
        red "Not a ptero-js panel: $TARGET"
        red "A panel folder needs server.ts, package.json and backend/src/api/."
        exit 2
    fi
else
    blue "Looking for an installed ptero-js panel..."
    detect_panels
    if [[ ${#CANDIDATES[@]} -eq 0 ]]; then
        red "No ptero-js panel found."
        echo "Searched: running processes, /root, /opt, /srv, /var/www, /home, /workspace."
        echo "Run the installer with the panel folder:"
        echo "  bash scripts/install-theme.sh --dir /path/to/ptero-js"
        exit 2
    fi
    TARGET="${CANDIDATES[0]}"
    if [[ ${#CANDIDATES[@]} -gt 1 ]]; then
        warn "Found ${#CANDIDATES[@]} ptero-js panels."
        if [[ -t 0 ]]; then
            echo "Choose the panel to install the theme into:"
            select choice in "${CANDIDATES[@]}"; do
                if [[ -n "${choice:-}" ]]; then TARGET="$choice"; break; fi
                echo "Enter a number from the list."
            done
        else
            for c in "${CANDIDATES[@]}"; do
                if [[ "$c" == "$TARGET" ]]; then echo "  * $c"; else echo "    $c"; fi
            done
            warn "Using the first one. Use --dir to choose another folder."
        fi
    else
        green "Found panel: $TARGET"
    fi
fi
TARGET="${TARGET%/}"

if [[ ! -f "$TARGET/package.json" || ! -f "$TARGET/server.ts" ]]; then
    red "Not a ptero-js panel: $TARGET"
    exit 2
fi

if [[ "$TARGET" == "$SRC_DIR" ]]; then
    blue "Installing the theme in place: $TARGET"
else
    blue "Installing the Miracle Cloud theme into: $TARGET"
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR="$TARGET/.theme-backup/$STAMP"
mkdir -p "$BACKUP_DIR"

backup() {
    local rel="$1"
    if [[ -f "$TARGET/$rel" ]]; then
        mkdir -p "$BACKUP_DIR/$(dirname "$rel")"
        cp -p "$TARGET/$rel" "$BACKUP_DIR/$rel"
    fi
}

copy_file() {
    local rel="$1"
    if [[ ! -f "$SRC_DIR/$rel" ]]; then
        red "Source file missing: $rel"
        exit 5
    fi
    # In-place install: the source and the target are the same file.
    if [[ -f "$TARGET/$rel" && "$SRC_DIR/$rel" -ef "$TARGET/$rel" ]]; then
        return
    fi
    mkdir -p "$TARGET/$(dirname "$rel")"
    backup "$rel"
    cp -p "$SRC_DIR/$rel" "$TARGET/$rel"
}

copy_tree() {
    local rel="$1"
    if [[ ! -d "$SRC_DIR/$rel" ]]; then
        red "Source folder missing: $rel"
        exit 5
    fi
    while IFS= read -r -d '' file; do
        local sub="${file#$SRC_DIR/}"
        if [[ -f "$TARGET/$sub" && "$file" -ef "$TARGET/$sub" ]]; then
            continue
        fi
        mkdir -p "$TARGET/$(dirname "$sub")"
        backup "$sub"
        cp -p "$file" "$TARGET/$sub"
    done < <(find "$SRC_DIR/$rel" -type f -print0)
}

echo
blue "1/4  Copying theme files"
copy_tree "backend/src/appearance"
copy_tree "backend/src/plugins"
copy_tree "backend/src/views/server"
copy_tree "frontend/public/themes/miracle"
copy_file "backend/src/views/admin/appearance.ejs"
copy_file "scripts/theme-patch.mjs"
copy_file "scripts/install-theme.sh"
mkdir -p "$TARGET/storage/branding"

echo
blue "2/4  Patching the panel integration points"
NODE_BIN=""
for candidate in "$TARGET/runtime/node/bin/node" "$(command -v node || true)"; do
    if [[ -n "$candidate" && -x "$candidate" ]]; then NODE_BIN="$candidate"; break; fi
done
if [[ -z "$NODE_BIN" ]]; then
    red "Node.js was not found. Install Node.js 22 or later, then run this script again."
    exit 3
fi

PATCH_STATUS=0
"$NODE_BIN" "$TARGET/scripts/theme-patch.mjs" "$TARGET" || PATCH_STATUS=$?
if [[ $PATCH_STATUS -ne 0 ]]; then
    warn "Some edits need your attention. The files above were backed up to:"
    warn "  $BACKUP_DIR"
fi

echo
if [[ $SKIP_CHECK -eq 0 ]]; then
    blue "3/4  Type-checking the panel"
    if [[ -x "$TARGET/node_modules/.bin/tsc" ]]; then
        if ( cd "$TARGET" && ./node_modules/.bin/tsc --noEmit ); then
            green "Type check passed."
        else
            red "Type check failed. Files are backed up in $BACKUP_DIR"
            exit 4
        fi
    else
        warn "TypeScript is not installed in the panel (node_modules/.bin/tsc). Run npm install, then re-check."
    fi
else
    blue "3/4  Type check skipped (--skip-check)"
fi

echo
if [[ $NO_RESTART -eq 1 ]]; then
    blue "4/4  Restart skipped (--no-restart). Restart the panel yourself."
else
    blue "4/4  Restarting the panel"
    PM2_BIN=""
    for candidate in "$TARGET/runtime/node/bin/pm2" "$(command -v pm2 || true)"; do
        if [[ -n "$candidate" && -x "$candidate" ]]; then PM2_BIN="$candidate"; break; fi
    done
    if [[ -n "$PM2_BIN" ]]; then
        APP_NAME="ptero-js"
        if "$PM2_BIN" describe "$APP_NAME" >/dev/null 2>&1; then
            "$PM2_BIN" restart "$APP_NAME" --update-env && green "Panel restarted."
            "$PM2_BIN" save >/dev/null 2>&1 || true
        else
            warn "PM2 has no process called \"$APP_NAME\". Restart the panel with your own method."
        fi
    else
        warn "PM2 was not found. Restart the panel with your own method (systemd, node, docker)."
    fi
fi

cat <<EOF

$(green "Miracle Cloud theme installed.")

Next steps:
  1. Open the panel as an administrator: /admin/appearance
  2. Set your name, logo, favicon and background, then press "Save appearance".
  3. Minecraft plugins: open any server, then the "Plugins" entry in its sidebar.
  4. Optional: add a CurseForge API key in /admin/settings.

Backup of the previous files: $BACKUP_DIR
EOF

if [[ $PATCH_STATUS -ne 0 ]]; then
    exit "$PATCH_STATUS"
fi
