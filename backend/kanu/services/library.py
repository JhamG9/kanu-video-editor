"""Biblioteca de clips: ajustes por clip, información y corrección automática."""
import json
import subprocess

import numpy as np
import threading
import time
from pathlib import Path


from kanu import config
from kanu.core import analysis
from kanu.core import grade
from kanu.core import review
from kanu.core import segments as seg
from kanu.core import style
from kanu.infra import ffmpeg as ff
from kanu.infra import gyroflow
from kanu.services import batches
from kanu.services import previews
from kanu.infra import archivos


def clips():
    return sorted(p.name for p in config.VIDEOS.iterdir() if p.suffix.lower() in config.VIDEO_EXT and not p.name.startswith("."))


def clip_path(name):
    p = (config.VIDEOS / name).resolve()
    if p.parent != config.VIDEOS.resolve() or not p.exists():
        raise FileNotFoundError(name)
    return p


def meta(name):
    f = config.CACHE / "meta.json"
    with _meta_lock:
        data = json.loads(f.read_text()) if f.exists() else {}
        p = clip_path(name)
        key = f"{name}:{p.stat().st_size}:v2"
        if key not in data:
            data[key] = ff.probe(p)
            archivos.write_json(f, data, indent=1)
        return data[key]


_meta_lock = threading.Lock()


def recorded(name):
    """Fecha de grabación (AAAA-MM-DD) que guarda la cámara en el archivo; si no la hay, la del archivo."""
    f = config.CACHE / "meta.json"
    p = clip_path(name)
    key = f"{name}:{p.stat().st_size}:rec"
    with _meta_lock:
        data = json.loads(f.read_text()) if f.exists() else {}
        if key not in data:
            out = subprocess.run([config.FFPROBE, "-v", "error", "-show_entries", "format_tags=creation_time",
                                  "-of", "csv=p=0", str(p)], capture_output=True, text=True).stdout.strip()
            data[key] = out[:10] if len(out) >= 10 and out[:4].isdigit() else time.strftime(
                "%Y-%m-%d", time.localtime(p.stat().st_mtime))
            archivos.write_json(f, data, indent=1)
        return data[key]


MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


def fecha(d):
    y, m, dd = d[:10].split("-")
    return f"{int(dd)} {MESES[int(m) - 1]} {y}"


def clip_group(name, s):
    """Caja de la lista: la tanda con que se subió o, si no, el día de grabación."""
    tid = (s.get("batch") or {}).get("tanda")
    b = batches.batch_index().get(tid) if tid else None
    rec = recorded(name)
    if b:
        return {"id": "t:" + tid, "title": b["title"], "sub": f"Subida el {fecha(b['date'])}", "sort": b["id"]}
    return {"id": "d:" + rec, "title": f"Grabados el {fecha(rec)}", "sub": "", "sort": rec}


SEGMENT_DEFAULT = {"enabled": True, "min": 12, "max": 14, "max_slow": 1.2}


def default_settings():
    s = dict(grade.DEFAULTS)
    s.update({"rotate": 0.0, "denoise": "off", "stabilize": "off", "stab_method": "auto", "cut_stab": [], "sections_auto": False, "review": None, "trim_in": 0.0, "trim_out": None, "sections": [],
              "segment": dict(SEGMENT_DEFAULT), "status": "pendiente", "status_before": None, "auto": None, "batch": None, "spots": []})
    return s


def load(name):
    f = config.AJUSTES / (Path(name).stem + ".json")
    s = default_settings()
    if f.exists():
        s.update(json.loads(f.read_text()))
    if s["stabilize"] not in gyroflow.LEVELS:
        s["stabilize"] = "off"
    seg = dict(SEGMENT_DEFAULT)
    seg.update({k: v for k, v in (s.get("segment") or {}).items() if k in SEGMENT_DEFAULT})
    s["segment"] = seg
    return s


def save(name, s):
    clean = default_settings()
    clean.update({k: v for k, v in s.items() if k in clean})
    archivos.write_json(config.AJUSTES / (Path(name).stem + ".json"), clean, indent=2, ensure_ascii=False)
    return clean


TILT_MIN_CONF = 0.15


def straighten(name, s=None):
    """Mide la inclinación y la aplica si hay líneas rectas fiables. Devuelve (ajustes, mensaje)."""
    s = s or load(name)
    ang, conf, n = analysis.detect_tilt(clip_path(name), meta(name))
    if conf < TILT_MIN_CONF:
        return s, "No encontré líneas rectas fiables (paisaje natural): lo dejo como está."
    if abs(ang) < 0.3:
        s["rotate"] = 0.0
        return s, "Ya está derecho."
    s["rotate"] = ang
    return s, f"Enderezado {ang:+.1f}° (confianza {round(conf * 100)} %)."


# Progreso de las correcciones automáticas en curso: {clip: {"stage", "t0", "stages"}} (lo lee la interfaz)
AUTO_STAGES = ["luz", "ruido", "vibracion", "estilo", "horizonte", "revision"]
AUTO_PROGRESS = {}


def auto(name, keep_status=False):
    """Corrección automática de un clip (la hace Claude, sin intervención)."""
    p, m = clip_path(name), meta(name)
    prog = AUTO_PROGRESS[name] = {"stage": "luz", "t0": time.time(), "duration": m["duration"]}
    try:
        return _auto(name, p, m, keep_status, lambda st: prog.update(stage=st))
    finally:
        AUTO_PROGRESS.pop(name, None)


def _auto(name, p, m, keep_status, step):
    col, lvl, sigma, why, stats = analysis.analyze(p, m, step)
    step("estilo")
    # tu estilo: si lo enseñaste, los colores salen de cómo editaste tus videos más parecidos
    try:
        st_pred = style.predict(style._frames(p, m, [m["duration"] * f for f in (0.15, 0.35, 0.5, 0.65, 0.85)]), col)
    except Exception:  # noqa
        st_pred = None
    if st_pred:
        params, near = st_pred
        col.update(params)
        why = [w for w in why if "superblancos" in w] + \
              [f"tu estilo: como editaste {', '.join(n[-12:] for n in near[:3])}"]
    s = load(name)
    s.update(col)
    s["denoise"] = lvl
    step("vibracion")
    b = s.get("batch") or {}           # las reglas de corte de la tanda valen ANTES de cortar alrededor de los golpes
    if b.get("sin_ralentizar"):
        s["segment"]["max_slow"] = 1
    if b.get("min") and b.get("max"):
        s["segment"]["min"], s["segment"]["max"] = float(b["min"]), float(b["max"])
    s, w_stab, st_stab = auto_motion(p, m, s)
    why = list(why) + w_stab
    stats.update(st_stab)
    step("horizonte")
    s, msg = straighten(name, s)
    if abs(s.get("rotate") or 0) >= 0.3:
        why = list(why) + [msg]
    why = list(why) + batches.apply_batch(s)
    s["auto"] = {"why": why, "stats": stats, "noise": sigma, "noise_level": lvl, "date": time.strftime("%Y-%m-%d %H:%M")}
    if not keep_status or s["status"] == "pendiente":
        s["status"] = "auto"
    step("revision")
    try:
        review_clip(name, s, p, m)
    except Exception:  # noqa  (la revisión nunca debe impedir la corrección)
        pass
    s = save(name, s)
    if not _in_batch.get(name):           # en una tanda los repetidos se buscan al final, todos juntos
        try:
            update_repeats([n for n in clips() if clip_group(n, load(n))["id"] == clip_group(name, s)["id"]])
        except Exception:  # noqa
            pass
    return load(name)


# ---------------------------------------------------------------- revisión para stock
_in_batch = {}      # clips que está corrigiendo una tanda (los repetidos se buscan al terminar)


def sig_path(name):
    return config.CACHE / "firmas" / (Path(name).stem + ".npz")


def review_clip(name, s, p=None, m=None):
    """Marca del clip para stock (foco, luz, movimiento). Los repetidos se añaden con update_repeats()."""
    p, m = p or clip_path(name), m or meta(name)
    d = m["duration"]
    ti, to = s["trim_in"] or 0.0, min(s["trim_out"] or d, d)
    focus = review.focus_track(p, ti, to)
    review.signature(p, m, sig_path(name))
    when, cam = review.recorded_at(p)
    cuts = [(c["a"], c["b"]) for c in cut_plan(m, s)]
    old = s.get("review") or {}
    why = review.judge(s, m, focus, cuts)
    s["review"] = {"why": why, "focus": focus, "when": when, "camera": cam, "repeat": old.get("repeat"),
                   "manual": old.get("manual"), "level": review.level_of(why, old.get("repeat"))}
    return s


def review_level(s):
    """Marca que vale: la tuya si la cambiaste a mano; si no, la de Kanu."""
    r = s.get("review") or {}
    return r.get("manual") or r.get("level") or "bien"


def update_repeats(names):
    """Busca tomas casi iguales entre estos clips y marca en azul todas menos la mejor de cada grupo."""
    items = {}
    for n in names:
        s = load(n)
        r = s.get("review")
        if not r or not sig_path(n).exists():
            continue
        z = np.load(sig_path(n))
        items[n] = {"sig": {"e": z["e"], "z": z["z"]}, "when": r.get("when"), "camera": r.get("camera"),
                    "q": review.quality(s, r.get("focus") or [])}
    found = {}
    for g in review.groups(items):
        for mbr in g["members"]:
            if mbr != g["best"]:
                sc, mins = g["links"].get(mbr) or (None, None)
                found[mbr] = {"of": g["best"], "others": [x for x in g["members"] if x not in (mbr, g["best"])],
                              "minutes": round(mins, 1) if mins is not None else None, "score": sc and round(sc, 2)}
    for n in items:
        s = load(n)
        r = s["review"]
        rep_ = found.get(n)
        if rep_ != r.get("repeat"):
            r["repeat"] = rep_
            r["level"] = review.level_of(r.get("why") or [], rep_)
            save(n, s)
    return found


def auto_motion(p, m, s):
    """Movimientos bruscos y estabilización por corte (parte de ✦ Auto).

    Si hay golpes o tirones y no hiciste tramos a mano, se corta alrededor y se descartan:
    para stock vale más un clip limpio que uno estabilizado a la fuerza. Después se mide la
    vibración de cada corte y solo se estabiliza el que la necesita."""
    why = []
    ti = s["trim_in"] or 0.0
    mo = analysis.motion(p, m, ti, s["trim_out"])
    jerks = analysis.find_jerks(mo)
    if jerks and (not s.get("sections") or s.get("sections_auto")):
        secs = jerk_sections(m, s, jerks)
        when = ", ".join(f"{a:.1f} s" for a, _ in jerks)
        if secs:
            s["sections"], s["sections_auto"] = secs, True
            slowed = [x for x in secs if x[2] and len(x) > 3]
            short = sum(1 for x in secs if not x[2]) > len(jerks)
            why.append(f"movimiento brusco en {when} → quito esos segundos y sigo con el resto"
                       + (f"; {len(slowed)} tramo{'s' if len(slowed) > 1 else ''} corto{'s' if len(slowed) > 1 else ''}"
                          f" a cámara lenta {slowed[0][3]:g}× para llegar al mínimo" if slowed else "")
                       + ("; descarto lo que queda demasiado corto" if short else ""))
        else:
            if s.get("sections_auto"):
                s["sections"], s["sections_auto"] = [], False
            why.append(f"movimiento brusco en {when}, pero cortando no queda ningún clip del largo mínimo → lo dejo entero")
    elif not jerks and s.get("sections_auto"):
        s["sections"], s["sections_auto"] = [], False
    cuts = [(g["a"], g["b"]) for g in cut_plan(m, s)]
    stab, per, w2, st = analysis.stab_plan(mo, cuts)
    s["stabilize"] = stab      # el más alto que pide algún corte (es el que muestra el visor)
    s["cut_stab"] = [{"a": c["a"], "b": c["b"], "level": c["level"]} for c in per] if per else []
    st["jerks"] = jerks
    return s, why + w2, st


def jerk_sections(m, s, jerks):
    """Tramos [inicio, fin, usar(, ralentizado máximo)] que dejan fuera los golpes.

    Un tramo limpio se usa si alcanza para un clip de stock ralentizando lo permitido. Si no alcanza
    pero el video es de 50/60p, se rescata a cámara lenta hasta 2× (60p mostrado a 30p: fotogramas
    reales, sin inventar nada); ese tramo lleva el 2.0 como cuarto valor. None si ninguno alcanza."""
    d = m["duration"]
    sg = s["segment"]
    on = sg.get("enabled", True)
    slow = float(sg["max_slow"])
    rescue = max(slow, RESCUE_SLOW) if on and slow > 1 and (m.get("fps") or 0) >= 49 else slow   # «sin ralentizar»: nunca
    need = (float(sg["min"]) / slow - 0.05) if on else 3.0
    need_rescue = (float(sg["min"]) / rescue - 0.05) if on else 3.0
    edges, t = [], 0.0
    for a, b in jerks:
        if a > t:
            edges.append([t, a, True])
        edges.append([max(a, t), min(b, d), False])
        t = min(b, d)
    if t < d:
        edges.append([t, d, True])
    ti, to = s["trim_in"] or 0.0, min(s["trim_out"] or d, d)
    for e in edges:
        ln = min(e[1], to) - max(e[0], ti)
        if e[2] and ln < need:
            if rescue > slow and ln >= need_rescue:
                e.append(rescue)          # se salva a cámara lenta
            else:
                e[2] = False
    if not any(e[2] for e in edges):
        return None
    secs = []
    for e in edges:   # tramos descartados seguidos se juntan
        if secs and not e[2] and not secs[-1][2]:
            secs[-1][1] = e[1]
        else:
            secs.append([round(e[0], 3), round(e[1], 3), *e[2:]])
    return secs


RESCUE_SLOW = 2.0   # cámara lenta máxima para salvar un tramo limpio entre golpes


def cut_level(s, a, b):
    """Estabilización de un corte: la que se le asignó (✦ Auto o a mano) o, si no, la del clip.
    Con la del clip apagada no se estabiliza nada. Se busca por tiempo (el tramo que más se solapa),
    así sigue valiendo aunque cambien los cortes un poco."""
    lvl = s.get("stabilize", "off")
    if lvl == "off" or not s.get("cut_stab"):
        return lvl
    best, ov = None, 0.0
    for c in s["cut_stab"]:
        o = min(b, c["b"]) - max(a, c["a"])
        if o > ov:
            best, ov = c, o
    if best is None or ov < 0.5 * (b - a) or best.get("level") not in gyroflow.LEVELS:
        return lvl
    return best["level"]


def cut_plan(m, s):
    """Clips que salen al exportar. Con tramos (cortador) cada tramo activo sale por separado y,
    si es largo, se divide en clips de stock con la misma regla de siempre."""
    d = m["duration"]
    ti, to = s["trim_in"] or 0.0, min(s["trim_out"] or d, d)
    secs = s.get("sections") or [[0.0, d, True]]
    out = []
    for i, sec in enumerate(secs):
        a, b, on = sec[:3]
        a, b = max(a, ti), min(b, to)
        if not on or b - a < 0.5:
            continue
        sg = s["segment"]
        if len(sec) > 3 and sec[3] and float(sg["max_slow"]) > 1:   # tramo rescatado entre golpes: más cámara lenta
            sg = dict(sg, max_slow=max(float(sg["max_slow"]), float(sec[3])))
        p = seg.plan(d, m["fps_raw"], a, b, sg)
        for x, y in p["segments"]:
            out.append({"a": x, "b": y, "speed": p["speed"], "fps_raw": p["fps_raw"], "section": i + 1,
                        "len": round((y - x) * p["speed"], 2), "short": p["short"], "stab": cut_level(s, x, y)})
    return out


def clip_info(name):
    m = meta(name)
    s = load(name)
    segs = cut_plan(m, s)
    first = segs[0] if segs else {"speed": 1.0, "fps_raw": m["fps_raw"], "len": 0.0}
    pl = {"segments": [(g["a"], g["b"]) for g in segs], "speed": max([g["speed"] for g in segs] or [1.0]),
          "fps_raw": first["fps_raw"], "clip_len": first["len"], "short": any(g["short"] for g in segs)}
    src, used = previews.preview_source(name, s)
    st = dict(previews.STAB_STATE.get(name, {}))
    cs = previews.CLEAN_STATE.get(name) or {}
    cp = previews.clean_path(name, s)
    st["clean"] = {"running": bool(cs.get("running")), "error": cs.get("error"), "ready": bool(cp and cp.exists())}
    st.update(ready=used is not None or s["stabilize"] == "off", method_used=used,
              compare=used is not None and previews.compare_path(src).exists(), proxy_stab=previews.stab_proxy(name, s))
    dn = previews.denoised_proxy_ready(name, s)
    return {"name": name, "meta": m, "settings": s, "src_id": src.stem + (f"|{dn.stem}" if dn else "") + "".join(f"|{a:.1f}" for a, _ in previews.off_ranges(name, s)),
            "denoise_preview": bool(dn) if ff.DENOISE.get(s.get("denoise", "off")) else None,
            "segments": [[round(a, 3), round(b, 3)] for a, b in pl["segments"]],
            "plan": {"speed": pl["speed"], "fps_raw": pl["fps_raw"], "fps": round(seg._fps(pl["fps_raw"]), 3),
                     "clip_len": round(pl["clip_len"], 2), "short": pl["short"]},
            "stab": st, "group": clip_group(name, s), "recorded": recorded(name), "cuts": [{k: g[k] for k in ("section", "len", "speed", "stab", "a", "b")} | {"fps": round(seg._fps(g["fps_raw"]), 3)}
                                 for g in segs]}


# ---------------------------------------------------------------- caché
def cache_size():
    return sum(f.stat().st_size for f in config.CACHE.rglob("*") if f.is_file())


def clean_cache():
    """Borra intermedios estabilizados y fotogramas (se regeneran solos si hacen falta)."""
    busy = any(st.get("running") for st in previews.STAB_STATE.values())
    freed = 0
    for d in (config.CACHE / "estab", config.CACHE / "frames", config.CACHE / "proxy", config.CACHE / "limpio"):
        for f in d.glob("*"):
            if f.is_file() and not (busy and "parcial" in f.name):
                freed += f.stat().st_size
                f.unlink()
    return freed


def safe_video_name(name):
    n = Path(name).name.strip()
    if not n or n.startswith(".") or Path(n).suffix.lower() not in config.VIDEO_EXT:
        raise ValueError(f"No es un video: {name}")
    return n
