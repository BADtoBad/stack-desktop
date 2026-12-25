#!/bin/bash
# Bundle already built universal apps for the GitHub release.
set -euo pipefail
cd "$(dirname "$0")/.."
standard="${1:-release/standard}/Stack Studio.app"
demo="${2:-release/demo}/Stack Studio.app"
out="${3:-release/assets}"
version="$(plutil -extract version raw src-tauri/tauri.conf.json)"
mkdir -p "$out"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
for bundle in "$standard" "$demo"; do
  codesign --verify --deep --strict "$bundle"
  test "$(plutil -extract CFBundleShortVersionString raw "$bundle/Contents/Info.plist")" = "$version"
  for bin in StackStudio stack-studio-mcp; do
    lipo "$bundle/Contents/MacOS/$bin" -verify_arch arm64
    lipo "$bundle/Contents/MacOS/$bin" -verify_arch x86_64
  done
done
test ! -e "$standard/Contents/Resources/Demo Library"
ditto --norsrc --noextattr "$demo/Contents/Resources/Demo Library" "$temp/Studio Sounds"
python3 - "$temp/Studio Sounds" <<'PY'
import json, pathlib, sys, wave, hashlib
root = pathlib.Path(sys.argv[1])
catalog = json.loads((root / 'library.json').read_text())
sounds = {root / entry['path'] for entry in catalog}
assert len(sounds) == len(catalog) == 96
assert len(list(root.glob('*/cover.png'))) == 12
assert set(p for p in root.rglob('*') if p.is_file()) == sounds | set(root.glob('*/cover.png')) | {root/'library.json'}
assert len({hashlib.sha256(path.read_bytes()).digest() for path in sounds}) == 96
for path in sounds:
    with wave.open(str(path)) as f:
        assert f.getnchannels() == 2 and f.getframerate() == 44100 and f.getsampwidth() == 2 and f.getnframes() > 0
PY
bundle_zip() {
  ditto --norsrc --noextattr -c -k --keepParent "$1" "$temp/$2.zip"
  unzip -tq "$temp/$2.zip"
  mv "$temp/$2.zip" "$out/"
}
bundle_zip "$standard" "Stack-Studio-$version-macOS"
bundle_zip "$demo" "Stack-Studio-$version-Demo-macOS"
bundle_zip "$temp/Studio Sounds" "Studio-Sounds-$version"
cd "$out"
shasum -a 256 "Stack-Studio-$version-macOS.zip" "Stack-Studio-$version-Demo-macOS.zip" "Studio-Sounds-$version.zip" > SHA256SUMS.txt
shasum -c SHA256SUMS.txt
