#!/bin/bash
# Arranca un motor de Kanu para las pruebas: datos nuevos en e2e/.data/<nombre> con videos de prueba.
# Uso: e2e/serve.sh <nombre> <carpeta de la interfaz> <puerto> [vacio]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
NAME="$1"; UI="$(cd "$2" && pwd)"; PORT="$3"; EMPTY="${4:-}"
FIX="$HERE/.data/fixtures"
if [ ! -f "$FIX/DJI_0001.mp4" ]; then
  mkdir -p "$FIX"
  mk() {  # nombre, fuente lavfi, duración, fecha de grabación
    ffmpeg -v error -y -f lavfi -i "$2=size=640x360:rate=30:duration=$3" -pix_fmt yuv420p -c:v libx264 -g 15 \
      -metadata creation_time="$4" "$FIX/$1"
  }
  mk C0101.mp4 testsrc2 4 2026-11-10T10:00:00Z
  mk C0102.mp4 smptebars 4 2026-11-10T10:05:00Z
  mk DJI_0001.mp4 testsrc 6 2026-11-12T15:00:00Z
fi
DATA="$HERE/.data/$NAME"
rm -rf "$DATA"; mkdir -p "$DATA/Videos"
[ -z "$EMPTY" ] && cp "$FIX"/*.mp4 "$DATA/Videos/"
export KANU_DATA="$DATA" KANU_UI="$UI" KANU_PORT="$PORT"
cd "$ROOT/backend"
exec .venv/bin/python -m kanu --no-browser
