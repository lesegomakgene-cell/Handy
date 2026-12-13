#!/bin/bash
# Builds the laptop package: release/DrMakgenesNotes.zip
# (the app, the Windows and Mac launchers and the setup guide).
set -euo pipefail
cd "$(dirname "$0")/.."
npx vite build >/dev/null
out=$(mktemp -d)
mkdir -p "$out/DrMakgenesNotes"
cp -r laptop/. "$out/DrMakgenesNotes/"
cp -r dist "$out/DrMakgenesNotes/app"
mkdir -p release
rm -f release/DrMakgenesNotes.zip
(cd "$out" && zip -qr -X "$OLDPWD/release/DrMakgenesNotes.zip" DrMakgenesNotes)
rm -rf "$out"
ls -la release/DrMakgenesNotes.zip
