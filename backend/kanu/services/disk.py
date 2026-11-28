"""Espacio en disco para tandas grandes: calcular lo que hace falta, liberar caché y esperar si no alcanza.

La estabilización trabaja con intermedios ProRes enormes (un clip de dron de 30 s en 4K: ~7 GB de copia
para el análisis + ~4.5 GB por cada nivel). Con 100 GB de material no caben todos a la vez: se generan,
se usan y se borran clip por clip, y antes de cada uno se comprueba que haya sitio.
"""
import os
import shutil
import time
from pathlib import Path

from kanu import config
from kanu.infra import ffmpeg as ff

GB = 1024 ** 3
# Sitio que siempre se deja libre para que el sistema no se quede sin disco
MARGIN = float(os.environ.get("KANU_MIN_FREE_GB", "15")) * GB

# Bytes por segundo de los intermedios ProRes 422 HQ medidos en 4K a 59.94p (se escala por píxeles × fps)
_REF = 3840 * 2160 * 59.94
FUENTE_BPS = 230e6     # copia del original para el análisis de imagen (DJI 0380: 7.1 GB en 31 s)
ESTAB_BPS = 145e6      # video estabilizado (DJI 0380: 4.4 GB en 31 s; Sony C0258: 3.0 GB en 22 s)
CLEAN_BPS = 230e6      # copia sin manchas del sensor


def free(path=None):
    p = Path(path or config.CACHE)
    while not p.exists():
        p = p.parent
    return shutil.disk_usage(p).free


def _scale(m):
    return (m.get("width", 3840) * m.get("height", 2160) * (m.get("fps") or 59.94)) / _REF


def temp_need(m, s):
    """Bytes de temporales que necesita un clip mientras se exporta (0 si no se estabiliza ni lleva manchas)."""
    d, k = m["duration"], _scale(m)
    need = CLEAN_BPS * d * k if s.get("spots") else 0
    levels = {lv for lv in _cut_levels(m, s) if lv != "off"}
    if levels:
        method = s.get("stab_method", "auto")
        if method != "giroscopio" and not s.get("spots"):
            need += FUENTE_BPS * d * k          # copia para el análisis de imagen (dron, celular…)
        need += ESTAB_BPS * d * k * len(levels)
    return int(need)


def _cut_levels(m, s):
    from kanu.services import library
    return [c["stab"] for c in library.cut_plan(m, s)]


def final_bytes(m, s, presets=("4k_h264",)):
    """Peso aproximado de los finales (bitrate del formato × duración de los clips que salen)."""
    from kanu.services import library
    secs = sum(c["len"] for c in library.cut_plan(m, s))
    total = 0
    for pk in presets:
        v = ff.PRESETS[pk]["v"]
        rate = v[v.index("-b:v") + 1] if "-b:v" in v else "700M"     # ProRes: ~700 Mb/s en 4K
        total += secs * float(rate.rstrip("M")) * 1e6 / 8
    return int(total)


def estimate(names, presets=("4k_h264",)):
    """Lo que ocupará una tanda: el pico de temporales (los dos clips más pesados a la vez, uno por
    cada trabajador) y los finales, frente al espacio libre."""
    from kanu.services import library
    temps, finals = [], 0
    for n in names:
        try:
            m, s = library.meta(n), library.load(n)
        except Exception:  # noqa  (archivo dañado: se verá al procesarlo)
            continue
        temps.append(temp_need(m, s))
        finals += final_bytes(m, s, presets)
    peak = sum(sorted(temps, reverse=True)[:2])
    fr = free()
    out_free = free(config.subir_dir())
    same_disk = _device(config.CACHE) == _device(config.subir_dir())
    need_here = peak + (finals if same_disk else 0)
    return {"free": fr, "peak": peak, "finals": finals, "margin": int(MARGIN),
            "ok": fr - need_here >= MARGIN and (same_disk or out_free - finals >= MARGIN),
            "work_dir": str(config.CACHE), "out_dir": str(config.subir_dir()), "same_disk": same_disk}


# Proporciones medidas en tus videos (antes de subirlos solo se conoce el tamaño del archivo):
# dron DJI 0380 (0.53 GB) → 7.1 GB de copia para el análisis + 4.4 GB estabilizado ≈ 22×; finales ≈ 0.77× los videos
PEAK_RATIO = 22.0
SECOND_RATIO = 8.5     # el otro trabajador solo tiene su estabilizado
FINALS_RATIO = 0.8


def estimate_files(sizes):
    """Lo mismo que estimate() pero con solo el tamaño de los archivos, antes de subirlos a Videos/."""
    sizes = sorted((int(x) for x in sizes), reverse=True)
    videos = sum(sizes)
    peak = int(sizes[0] * PEAK_RATIO + (sizes[1] * SECOND_RATIO if len(sizes) > 1 else 0)) if sizes else 0
    finals = int(videos * FINALS_RATIO)
    same = _device(config.CACHE) == _device(config.VIDEOS)
    same_out = _device(config.subir_dir()) == _device(config.VIDEOS)
    here = videos + (peak if same else 0) + (finals if same_out else 0)
    fr = free(config.VIDEOS)
    return {"free": fr, "videos": videos, "peak": peak, "finals": finals, "need": here + int(MARGIN),
            "margin": int(MARGIN), "ok": fr - here >= MARGIN and (same or free() - peak >= MARGIN),
            "work_dir": str(config.CACHE), "work_free": free(), "same_disk": same}


def _device(p):
    p = Path(p)
    while not p.exists():
        p = p.parent
    return os.stat(p).st_dev


# ---------------------------------------------------------------- liberar caché
def reclaim(busy=()):
    """Borra caché que se puede regenerar y que no está en uso: intermedios estabilizados y copias para
    el análisis de clips que no se están exportando, comparaciones, copias sin manchas y fotogramas.
    Las copias ligeras para reproducir se conservan. Devuelve los bytes liberados."""
    busy = {Path(n).stem for n in busy}
    freed = 0

    def gone(f):
        nonlocal freed
        try:
            sz = f.stat().st_size
            f.unlink()
            freed += sz
        except OSError:
            pass

    for d in ("estab", "limpio"):
        for f in (config.CACHE / d).glob("*"):
            if not f.is_file() or ".parcial" in f.name or f.name.startswith("probe_"):
                continue
            if any(f.name.startswith(b + "_") for b in busy):
                continue
            gone(f)
    for f in (config.CACHE / "frames").glob("*.jpg"):
        gone(f)
    return freed


def wait_for(need, busy=(), on_wait=None, cancelled=lambda: False, poll=20):
    """Espera a que haya `need` bytes libres más el margen. Primero libera caché; si no alcanza,
    avisa con on_wait(faltan_bytes) y vuelve a mirar cada `poll` segundos (se sigue sola al liberar
    espacio). Devuelve False si se canceló mientras esperaba."""
    tried = False
    while True:
        short = need + MARGIN - free()
        if short <= 0:
            return True
        if not tried:
            reclaim(busy)
            tried = True
            continue
        if cancelled():
            return False
        if on_wait:
            on_wait(int(short))
        time.sleep(poll)
        tried = False         # el usuario pudo terminar otros clips: se intenta liberar de nuevo
