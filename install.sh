#!/usr/bin/env bash
# Miracle Cloud theme installer (standalone package).
#
#   bash install.sh                   find the ptero-js panel and install the theme
#   bash install.sh /path/to/panel    install into a given panel folder
#   bash install.sh theme [...]       same, with or without the word "theme"
#   bash install.sh --skip-check --no-restart
#
# Files that the installer changes are backed up to
# <panel>/.theme-backup/<timestamp>/.
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ARGS=()

# Optional leading word "theme".
if [[ "${1:-}" == "theme" ]]; then shift; fi
# Optional panel folder as the first plain argument.
if [[ $# -gt 0 && "${1:-}" != -* ]]; then
    ARGS+=(--dir "$1")
    shift
fi

exec bash "$HERE/scripts/install-theme.sh" ${ARGS[@]+"${ARGS[@]}"} "$@"
