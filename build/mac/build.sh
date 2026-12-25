#!/usr/bin/env bash
# (Mac version) Builds dist/VaultHub-Mac.dmg. Runs on a Mac (GitHub's macOS machines: see
# .github/workflows/mac.yml). Needs: curl, the Xcode command line tools (clang), python3.
set -euo pipefail

PY_MINOR="3.14"  # the same Python as the Windows app
ARCH="${ARCH:-aarch64}"  # Apple silicon (M1 and newer)
CHROMAPRINT_VERSION="1.5.1"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="$ROOT/build/work-mac"
APP="$WORK/VaultHub.app"
VERSION="$(sed -n 's/^VERSION = "\(.*\)"/\1/p' "$ROOT/src/version.py")"

rm -rf "$WORK" && mkdir -p "$WORK" "$ROOT/dist"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/app"
R="$APP/Contents/Resources/runtime"

echo "==> Getting Python $PY_MINOR for Mac ($ARCH)"
# python-build-standalone: a Python that can live inside an app (the same one uv uses).
# (gh comes with GitHub's Macs; elsewhere: brew install gh, and gh auth login)
gh release download -R astral-sh/python-build-standalone -D "$WORK" \
  --pattern "cpython-$PY_MINOR.*+*-$ARCH-apple-darwin-install_only_stripped.tar.gz"
tar -xzf "$WORK"/cpython-*.tar.gz -C "$WORK"
mv "$WORK/python" "$R"

echo "==> Installing yt-dlp, ffmpeg, deno, Pillow and pywebview into it"
"$R/bin/python3" -m pip install -q --disable-pip-version-check --prefer-binary \
  "yt-dlp[default]" imageio-ffmpeg deno pillow pywebview

echo "==> Moving ffmpeg to runtime/bin/ffmpeg/ffmpeg"
mkdir -p "$R/bin/ffmpeg"
mv "$R"/lib/python$PY_MINOR/site-packages/imageio_ffmpeg/binaries/ffmpeg-* "$R/bin/ffmpeg/ffmpeg"
chmod +x "$R/bin/ffmpeg/ffmpeg"

echo "==> Trimming things the app doesn't need"
L="$R/lib/python$PY_MINOR"
rm -rf "$L/test" "$L/idlelib" "$L/turtledemo" "$L/tkinter" "$L/ensurepip" "$L/pydoc_data" "$R/share" \
  "$L"/site-packages/pip "$L"/site-packages/pip-*.dist-info "$R"/lib/tcl* "$R"/lib/tk* "$R"/lib/itcl* "$R"/lib/thread*
find "$R" -name "__pycache__" -type d -prune -exec rm -rf {} +

echo "==> Copying the app"
cp "$ROOT"/src/*.py "$APP/Contents/Resources/app/"
cp -r "$ROOT/src/ui" "$APP/Contents/Resources/app/ui"
cp -r "$ROOT/src/resolve_template" "$APP/Contents/Resources/app/resolve_template"
cp "$ROOT/assets/icon.png" "$APP/Contents/Resources/app/"

echo "==> Getting fpcalc (audio fingerprints for the Copyright tab)"
curl -sSL "https://github.com/acoustid/chromaprint/releases/download/v$CHROMAPRINT_VERSION/chromaprint-fpcalc-$CHROMAPRINT_VERSION-macos-universal.tar.gz" \
  | tar -xz -C "$WORK"
cp "$WORK"/chromaprint-fpcalc-*/fpcalc "$APP/Contents/Resources/app/fpcalc"

echo "==> Making the VaultHub program (starts the Python inside the app)"
LIB="$(ls "$R"/lib/libpython$PY_MINOR*.dylib | head -1)"
install_name_tool -id "@rpath/$(basename "$LIB")" "$LIB"
clang -O2 -o "$APP/Contents/MacOS/VaultHub" "$ROOT/build/mac/launcher.c" \
  -I"$R/include/python$PY_MINOR" -L"$R/lib" -l"$(basename "$LIB" .dylib | sed 's/^lib//')" \
  -Wl,-rpath,@executable_path/../Resources/runtime/lib -mmacosx-version-min=12.0
# The same look and behavior whichever Mac builds it (an app made with the macOS 26 tools gets other window styling).
vtool -set-build-version macos 12.0 15.0 -replace -output "$APP/Contents/MacOS/VaultHub" "$APP/Contents/MacOS/VaultHub"
vtool -show-build "$APP/Contents/MacOS/VaultHub"

echo "==> The icon and Info.plist"
ICONSET="$WORK/VaultHub.iconset" && mkdir -p "$ICONSET"
for s in 16 32 128 256 512; do
  sips -z $s $s "$ROOT/assets/icon-1024.png" --out "$ICONSET/icon_${s}x${s}.png" > /dev/null
  sips -z $((s * 2)) $((s * 2)) "$ROOT/assets/icon-1024.png" --out "$ICONSET/icon_${s}x${s}@2x.png" > /dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/VaultHub.icns"
sed "s/@VERSION@/$VERSION/g" "$ROOT/build/mac/Info.plist" > "$APP/Contents/Info.plist"

echo "==> Signing it (ad hoc: free, no Apple account; Macs ask once to Open Anyway)"
codesign --force --deep --sign - "$APP"

echo "==> Making the .dmg (drag VaultHub into Applications)"
DMG="$WORK/dmg" && mkdir -p "$DMG"
cp -R "$APP" "$DMG/"
ln -s /Applications "$DMG/Applications"
# (hdiutil sometimes says "Resource busy" for no reason: try again)
for try in 1 2 3 4 5; do
  hdiutil create -volname "VaultHub" -srcfolder "$DMG" -ov -format UDZO "$ROOT/dist/VaultHub-Mac.dmg" > /dev/null && break
  [ "$try" = 5 ] && exit 1
  sleep $((try * 5))
done
ls -lh "$ROOT/dist"
