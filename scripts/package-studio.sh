#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="${1:-$PWD/release}"
mkdir -p "$DEST"
DEST="$(cd "$DEST" && pwd)"
TARGET_DIR="${CARGO_TARGET_DIR:-$PWD/src-tauri/target}"
UNIVERSAL="${UNIVERSAL:-0}"
WITH_DEMO="${WITH_DEMO:-0}"
if [[ "${SKIP_BUILD:-0}" != 1 ]]; then
  VITE_STUDIO_DEMO="$WITH_DEMO" npm run build
  # Explicit targets also keep remapped release builds separate from local dev builds.
  export MACOSX_DEPLOYMENT_TARGET=13.0 CARGO_PROFILE_RELEASE_STRIP=symbols
  if [[ -z "${CARGO_ENCODED_RUSTFLAGS:-}" && -z "${RUSTFLAGS:-}" ]]; then
    export CARGO_ENCODED_RUSTFLAGS="--remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=/cargo"$'\x1f'"--remap-path-prefix=$TARGET_DIR=/target"$'\x1f'"--remap-path-prefix=$PWD=/stack-studio"$'\x1f'"--remap-path-prefix=$HOME=/home"
  fi
  args=(build --locked --release)
  if [[ "$WITH_DEMO" == 1 ]]; then args+=(--features demo-library); fi
  if [[ "$UNIVERSAL" == 1 ]]; then
    args+=(--target aarch64-apple-darwin --target x86_64-apple-darwin)
  fi
  (cd src-tauri && cargo "${args[@]}")
fi
APP="$DEST/Stack Studio.app"
TMP="$(mktemp -d "$DEST/studio.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT
C="$TMP/Stack Studio.app/Contents"
mkdir -p "$C/MacOS" "$C/Resources"
copy_binary() {
  if [[ "$UNIVERSAL" == 1 ]]; then
    lipo -create "$TARGET_DIR/aarch64-apple-darwin/release/$1" \
      "$TARGET_DIR/x86_64-apple-darwin/release/$1" -output "$C/MacOS/$2"
    lipo "$C/MacOS/$2" -verify_arch arm64
    lipo "$C/MacOS/$2" -verify_arch x86_64
  else
    cp "$TARGET_DIR/release/$1" "$C/MacOS/$2"
  fi
}
copy_binary stack StackStudio
copy_binary stack-studio-mcp stack-studio-mcp
cp src/assets/logo/Stack.icns LICENSE "$C/Resources/"
if [[ "$WITH_DEMO" == 1 ]]; then
  if [[ -n "${DEMO_LIBRARY:-}" ]]; then
    ditto "$DEMO_LIBRARY" "$C/Resources/Demo Library"
  else
    python3 scripts/studio-library.py "$C/Resources/Demo Library"
  fi
elif LC_ALL=C grep -aqF 'demo-film' "$C/MacOS/StackStudio"; then
  echo "Refusing to ship a demo-enabled binary in a clean release." >&2
  exit 1
fi
python3 - "$C" "$APP" "$WITH_DEMO" <<'PY'
import json, pathlib, plistlib, sys
c,app=map(pathlib.Path,sys.argv[1:3])
config=json.load(open('src-tauri/tauri.conf.json'))
if config['identifier'] != 'studio.local.stackstudio':
    sys.exit('Changing the application identifier requires a library data migration first.')
version=config['version']
plistlib.dump(dict(CFBundleName='Stack Studio',CFBundleDisplayName='Stack Studio',CFBundleExecutable='StackStudio',
 CFBundleIconFile='Stack.icns', CFBundleVersion=version,CFBundleShortVersionString=version,
 CFBundleIdentifier=config['identifier'],CFBundlePackageType='APPL',LSMinimumSystemVersion='13.0',
 NSPrincipalClass='NSApplication',NSHighResolutionCapable=True,NSHumanReadableCopyright=(c/'Resources/LICENSE').read_text().splitlines()[2]),(c/'Info.plist').open('wb'))
if sys.argv[3] != '1': sys.exit(0)  # Clean installs generate MCP config in-app.
cmd=str(app/'Contents/MacOS/stack-studio-mcp')
(app.parent/'Stack Studio MCP.json').write_text(json.dumps({'mcpServers':{'stack-studio':{'command':cmd,'args':[]}}},indent=2,ensure_ascii=False)+'\n')
(app.parent/'Stack Studio MCP.toml').write_text('[mcp_servers.stack-studio]\ncommand = '+json.dumps(cmd,ensure_ascii=False)+'\nargs = []\n')
PY
codesign --force --sign - --timestamp=none "$C/MacOS/stack-studio-mcp"
codesign --force --sign - --timestamp=none "$TMP/Stack Studio.app"
codesign --verify --deep --strict "$TMP/Stack Studio.app"
if [[ -e "$APP" ]]; then
  test "$(plutil -extract CFBundleIdentifier raw "$APP/Contents/Info.plist")" = 'studio.local.stackstudio'
  mv "$APP" "$TMP/old.app"
fi
mv "$TMP/Stack Studio.app" "$APP"
if [[ "${SKIP_ZIP:-0}" != 1 ]]; then
  ditto --norsrc --noextattr -c -k --keepParent "$APP" "$TMP/Stack Studio.zip"
  mv "$TMP/Stack Studio.zip" "$DEST/Stack Studio.zip"
fi
if [[ "${MAKE_DMG:-0}" == 1 ]]; then
  mkdir "$TMP/image"
  ditto --norsrc --noextattr "$APP" "$TMP/image/Stack Studio.app"
  ln -s /Applications "$TMP/image/Applications"
  hdiutil create -volname 'Stack Studio' -srcfolder "$TMP/image" -fs HFS+ \
    -format UDZO -ov "$TMP/Stack Studio.dmg"
  hdiutil verify "$TMP/Stack Studio.dmg"
  mv "$TMP/Stack Studio.dmg" "$DEST/Stack Studio.dmg"
fi
echo "$APP"
