"""Rutas y programas externos de Kanu, en un solo lugar.

KANU_DATA: carpeta de datos del usuario (videos, ajustes, finales, estilo). Por ahora es la raíz del
proyecto; la app de escritorio la moverá a una carpeta propia (p. ej. ~/Movies/Kanu).
KANU_FFMPEG / KANU_FFPROBE / KANU_GYROFLOW: rutas a los programas, para empaquetarlos con la app.
"""
import json
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]                # raíz del repositorio
DATA = Path(os.environ.get("KANU_DATA", ROOT)).expanduser()

VIDEOS = DATA / "Videos"
AJUSTES = DATA / "ajustes"
DEFAULT_CACHE = DATA / ".cache"
SUBIR = DATA / "videos subir"     # finales listos para subir a los bancos de stock
FINAL_TAG = "_las_moyas"          # va al final del nombre de cada video final (clip_las_moyas.mp4)
TANDAS = DATA / "tandas"          # una ficha .json por tanda: opciones y nota
EXPORT = DATA / "Exportados"
ESTILO = DATA / "estilo"          # mi estilo de color
PREFS = DATA / "preferencias.json"  # preferencias del usuario (p. ej. la carpeta de exportación)

VIDEO_EXT = {".mp4", ".mov", ".mxf", ".m4v"}

# Interfaz que sirve el motor: la de React compilada (apps/ui/dist); KANU_UI elige otra carpeta
# (las pruebas la usan para comparar con la interfaz anterior, apps/legacy-ui).
UI = Path(os.environ["KANU_UI"]).expanduser() if os.environ.get("KANU_UI") else (
    ROOT / "apps" / "ui" / "dist" if (ROOT / "apps" / "ui" / "dist" / "index.html").exists()
    else ROOT / "apps" / "legacy-ui")


def _bin(env, name, fallback):
    return os.environ.get(env) or shutil.which(name) or fallback


FFMPEG = _bin("KANU_FFMPEG", "ffmpeg", "/opt/homebrew/bin/ffmpeg")
FFPROBE = _bin("KANU_FFPROBE", "ffprobe", "/opt/homebrew/bin/ffprobe")
GYROFLOW = os.environ.get("KANU_GYROFLOW", "/Applications/Gyroflow.app/Contents/MacOS/gyroflow")

def _prefs_early():
    try:
        return json.loads((DATA / "preferencias.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


# Carpeta de trabajo: temporales grandes (estabilizados, copias para el visor). Se puede llevar a un disco
# externo para tandas grandes; si ese disco no está conectado se usa la de siempre (WORK_MISSING avisa).
WORK_DIR = _prefs_early().get("work_dir")
WORK_MISSING = bool(WORK_DIR) and not Path(WORK_DIR).expanduser().is_dir()
CACHE = Path(WORK_DIR).expanduser() / "Kanu temporales" if WORK_DIR and not WORK_MISSING else DEFAULT_CACHE

for d in (VIDEOS, AJUSTES, CACHE / "frames", CACHE / "luts", EXPORT):
    d.mkdir(parents=True, exist_ok=True)


def prefs():
    try:
        return json.loads(PREFS.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def set_pref(key, value):
    p = prefs()
    if value is None:
        p.pop(key, None)
    else:
        p[key] = value
    from kanu.infra import archivos          # aquí dentro: config se importa antes que todo lo demás
    archivos.write_json(PREFS, p, ensure_ascii=False, indent=2)


def subir_dir():
    """Carpeta donde quedan los finales: la que eligió el usuario en Ajustes o «videos subir» del proyecto."""
    custom = prefs().get("export_dir")
    return Path(custom).expanduser() if custom else SUBIR
