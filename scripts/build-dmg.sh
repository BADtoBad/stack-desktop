#!/bin/bash
set -euo pipefail
# The portable release never includes demo content, even in a developer shell.
export UNIVERSAL=1 MAKE_DMG=1 WITH_DEMO=0
exec "$(dirname "$0")/package-studio.sh" "$@"
