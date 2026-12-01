#!/bin/bash
# Bungkus ekstensi CKG Bridge untuk diunduh dari halaman "Ekstensi CKG" di clenic.
# Jalankan setiap kali ekstensi diubah (dan naikkan "version" di extension/manifest.json):
#   bash ckg-bridge/paket.sh
# Hasil: src/assets/ckg/ckg-bridge.zip + src/assets/ckg/ekstensi.json (ikut ter-deploy bersama FE).
set -euo pipefail
cd "$(dirname "$0")"
OUT=../src/assets/ckg
VERSI=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' extension/manifest.json)
[ -n "$VERSI" ] || { echo "Versi tidak terbaca dari manifest.json"; exit 1; }
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT" "$TMP/ckg-bridge"
cp -R extension/. "$TMP/ckg-bridge/"
rm -f "$OUT/ckg-bridge.zip"
(cd "$TMP" && zip -qrX "$OLDPWD/$OUT/ckg-bridge.zip" ckg-bridge -x '*.DS_Store')
UKURAN=$(wc -c < "$OUT/ckg-bridge.zip" | tr -d ' ')
printf '{\n  "versi": "%s",\n  "file": "ckg-bridge.zip",\n  "ukuran": %s,\n  "tanggal": "%s"\n}\n' "$VERSI" "$UKURAN" "$(date +%Y-%m-%d)" > "$OUT/ekstensi.json"
echo "ckg-bridge.zip v$VERSI ($UKURAN byte) -> src/assets/ckg/"
