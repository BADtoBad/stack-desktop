#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if pgrep -x StackStudio >/dev/null; then
  osascript -e 'tell application id "studio.local.stackstudio" to quit'
  for i in {1..50}; do pgrep -x StackStudio >/dev/null || break; sleep .2; done
  if pgrep -x StackStudio >/dev/null; then exit 1; fi
fi
[[ ! -f ../build.env ]] || source ../build.env
UNIVERSAL=1 SKIP_ZIP=1 bash scripts/package-studio.sh
open -n "$PWD/release/Stack Studio.app"
if [[ "${1:-}" == --verify ]]; then sleep 3; pgrep -x StackStudio; fi
