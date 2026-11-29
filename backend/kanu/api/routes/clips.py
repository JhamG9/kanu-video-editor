"""Clips: lista, ajustes, corrección automática, enderezar y color."""
import time

from fastapi import APIRouter, Depends
from fastapi.responses import Response

from kanu.core import grade
from kanu.infra import ffmpeg as ff
from kanu.infra import gyroflow
from kanu.services import library

from ..body import json_body

router = APIRouter(prefix="/api", tags=["clips"])


@router.get("/clips")
def list_clips():
    ok, damaged = [], []
    for n in library.clips():          # un archivo dañado no puede tumbar la lista entera
        try:
            ok.append(library.clip_info(n))
        except Exception:  # noqa
            damaged.append(n)
    return {"clips": ok, "damaged": damaged,
            "presets": {k: v["label"] for k, v in ff.PRESETS.items()},
            "denoise": ff.DENOISE_LABEL, "stab_levels": gyroflow.LABELS,
            "stab_methods": gyroflow.METHODS, "stab_available": gyroflow.available()}


@router.get("/clip")
def get_clip(clip: str):
    return library.clip_info(clip)


@router.post("/settings")
def save_settings(clip: str, settings: dict = Depends(json_body)):
    old = library.load(clip).get("review")
    manual = (settings.get("review") or {}).get("manual")
    settings["review"] = dict(old, manual=manual) if old else ({"manual": manual} if manual else None)
    library.save(clip, settings)
    return library.clip_info(clip)


@router.get("/auto/progress")
def auto_progress():
    now = time.time()
    return {n: {"stage": v["stage"], "elapsed": round(now - v["t0"], 1), "duration": v["duration"],
                "stages": library.AUTO_STAGES} for n, v in list(library.AUTO_PROGRESS.items())}


@router.post("/auto")
def auto(clip: str):
    library.auto(clip)
    return library.clip_info(clip)


@router.post("/straighten")
def straighten(clip: str):
    s, msg = library.straighten(clip)
    library.save(clip, s)
    info = library.clip_info(clip)
    info["message"] = msg
    return info


@router.post("/lut")
def lut(settings: dict = Depends(json_body)):
    return Response(grade.lut_bytes(settings), media_type="application/octet-stream")
