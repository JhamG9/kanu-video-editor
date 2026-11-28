"""Trabajo largo sin supervisión: espacio en disco, carpeta de trabajo, retomar y batería."""
import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from kanu import config
from kanu.infra import awake
from kanu.services import disk, library

from ..body import json_body
from ..state import exporter, runner

router = APIRouter(prefix="/api", tags=["sistema"])


@router.get("/system")
def system():
    """Estado para la pantalla de inicio y la cola: espacio, trabajo pendiente por retomar y batería."""
    return {"free": disk.free(), "margin": int(disk.MARGIN), "work_dir": str(config.CACHE),
            "work_missing": config.WORK_DIR if config.WORK_MISSING else None,
            "paused_jobs": exporter.paused(), "batch": runner.state,
            "battery": awake.battery(), "awake": awake.active()}


@router.post("/space")
def space(body: dict = Depends(json_body)):
    """Cuánto ocupará procesar estos clips (temporales en el pico y finales) frente al espacio libre."""
    if body.get("files") is not None:           # antes de subir: solo se conocen los tamaños
        return disk.estimate_files(body["files"])
    names = [library.safe_video_name(n) for n in body.get("clips") or []]
    return disk.estimate(names, tuple(body.get("presets") or ("4k_h264",)))


@router.post("/resume")
def resume():
    """Sigue con lo que quedó a medias: la tanda interrumpida y las exportaciones pausadas."""
    batch = runner.resume()
    exporter.resume()
    return {"ok": True, "batch": batch}


@router.post("/resume/discard")
def resume_discard():
    runner.discard()
    exporter.cancel_all([j["id"] for j in exporter.list() if j["status"] == "pausado"])
    return {"ok": True}


@router.post("/space/free")
def space_free():
    """Libera la caché regenerable que no está en uso (sin tocar lo que se está exportando)."""
    busy = {j["clip"] for j in exporter.list() if j["status"] not in ("listo", "error", "cancelado")}
    return {"freed": disk.reclaim(busy), "free": disk.free()}


# ---------------------------------------------------------------- carpeta de trabajo
def _work_info():
    return {"path": str(config.CACHE), "default": str(config.DEFAULT_CACHE),
            "chosen": config.prefs().get("work_dir"), "missing": config.WORK_MISSING,
            "restart": (config.prefs().get("work_dir") or None) != (config.WORK_DIR or None),
            "free": disk.free()}


@router.get("/work-dir")
def work_dir():
    return _work_info()


@router.post("/work-dir/choose")
def work_dir_choose():
    """Elige dónde van los temporales grandes (p. ej. un disco externo). Se aplica al reiniciar Kanu."""
    if sys.platform != "darwin":
        return JSONResponse({"error": "El selector de carpetas solo está disponible en Mac"}, status_code=400)
    start = Path(config.prefs().get("work_dir") or "/Volumes")
    if not start.exists():
        start = Path.home()
    script = ['-e', 'activate',
              '-e', f'set f to choose folder with prompt "Carpeta de trabajo de Kanu (temporales grandes; '
                    f'mejor un disco con mucho espacio libre)" default location (POSIX file "{start}")',
              '-e', 'POSIX path of f']
    r = subprocess.run(["osascript", *script], capture_output=True, text=True)
    if r.returncode != 0:
        return {**_work_info(), "cancelled": True}
    folder = Path(r.stdout.strip()).expanduser()
    try:
        probe = folder / ".kanu_prueba"
        probe.write_text("ok")
        probe.unlink()
    except OSError:
        return JSONResponse({"error": f"No puedo escribir en {folder}"}, status_code=400)
    config.set_pref("work_dir", str(folder))
    return _work_info()


@router.post("/work-dir/reset")
def work_dir_reset():
    config.set_pref("work_dir", None)
    return _work_info()
