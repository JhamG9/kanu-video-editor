"""Tandas: subir videos con opciones y nota, y procesarlos de una vez."""
import json
import threading
import time
from pathlib import Path


from kanu import config
from kanu.services import export
from kanu.services import library


# ------------------------------------------------------------------ tandas (subir videos + indicaciones)
BATCH_OPTIONS = {
    "estable": "Ya viene estable (trípode, dron o gimbal)",
    "calido": "Conservar colores cálidos (amanecer o atardecer)",
    "sin_ralentizar": "Sin ralentizar",
}


def apply_batch(s):
    """Aplica las opciones de la tanda sobre la corrección automática. Devuelve las razones."""
    b = s.get("batch") or {}
    why = []
    if b.get("estable") and s["stabilize"] != "off":
        s["stabilize"] = "off"
        why.append("tanda: ya viene estable → sin estabilizar")
    if b.get("calido") and (s.get("temperature") or 0) < 0:
        s["temperature"] = 0
        why.append("tanda: conservo los colores cálidos")
    if b.get("sin_ralentizar"):
        s["segment"]["max_slow"] = 1
    if b.get("min") and b.get("max"):
        s["segment"]["min"], s["segment"]["max"] = float(b["min"]), float(b["max"])
    if b.get("nota"):
        why.append("nota de la tanda: " + b["nota"][:200])
    return why


class BatchRunner:
    """Procesa una tanda completa (como `cli.py stock`) dentro del editor.

    El avance se guarda en la ficha de la tanda: si Kanu se cierra a medias, al abrir la tanda aparece
    como «interrumpida» y resume() sigue sin repetir los clips ya corregidos ni los finales ya hechos.
    Un clip que falla (archivo dañado…) se reintenta una vez y la tanda sigue con los demás."""

    def __init__(self, exporter):
        self.ex = exporter
        self.lock = threading.Lock()
        self.state = self._interrupted() or {"running": False}

    def _interrupted(self):
        for b in batches():
            pr = b.get("progreso")
            if pr and not pr.get("terminada"):
                return {"running": False, "interrupted": True, "id": b["id"], "title": b["title"],
                        "stage": pr.get("fase"), "done": len(pr.get("corregidos", [])) + len(pr.get("fallidos", {})),
                        "total": len(b["clips"])}
        return None

    def start(self, names, options, note, title, process=True):
        with self.lock:
            if process and self.state.get("running"):
                raise RuntimeError("Ya hay una tanda procesándose")
            info = register_batch(names, options, note, title)
            if not process:
                return info
            if self.state.get("interrupted"):          # una tanda nueva deja la anterior como estaba
                self.state = {"running": False}
            self.state = {"running": True, "id": info["id"], "title": info["title"], "stage": "analizando",
                          "done": 0, "total": len(names)}
        threading.Thread(target=self._run, args=(names, info, None), daemon=True).start()
        return info

    def resume(self):
        """Sigue la tanda interrumpida (y sus exportaciones pausadas)."""
        with self.lock:
            st = self.state
            if st.get("running") or not st.get("interrupted"):
                return False
            info = batch_index(force=True).get(st["id"])
            if not info:
                self.state = {"running": False}
                return False
            self.state = {"running": True, "id": info["id"], "title": info["title"], "stage": "retomando",
                          "done": st.get("done", 0), "total": len(info["clips"])}
        threading.Thread(target=self._run, args=(info["clips"], info, info.get("progreso")), daemon=True).start()
        return True

    def discard(self):
        """Deja la tanda interrumpida como está (cancela sus exportaciones pausadas)."""
        with self.lock:
            st = self.state
            if not st.get("interrupted"):
                return False
            info = batch_index(force=True).get(st["id"]) or {}
            ids = set((info.get("progreso") or {}).get("trabajos", []))
            if ids:
                self.ex.cancel_all(ids)
            _save_progress(st["id"], terminada=True, cancelada=True)
            self.state = {"running": False}
            return True

    def _run(self, names, info, prog):
        from kanu.infra import awake
        tid = info["id"]
        prog = dict(prog or {})
        done = set(prog.get("corregidos", []))
        failed = dict(prog.get("fallidos", {}))
        st = self.state
        awake.set_busy("batch", True)
        try:
            _save_progress(tid, fase="corrigiendo", corregidos=sorted(done), fallidos=failed, terminada=False)
            for n in names:
                library._in_batch[n] = True
            for i, n in enumerate(names):
                st.update(stage=f"corrigiendo {n}", done=i)
                if n in done or n in failed:
                    continue
                err = None
                for _ in range(2):              # un reintento: a veces falla una lectura y a la segunda va
                    try:
                        s = library.load(n)
                        if s["status"] not in ("manual", "aprobado"):
                            library.auto(n)
                        err = None
                        break
                    except Exception as e:  # noqa
                        err = _why(e)
                if err:
                    failed[n] = err
                else:
                    done.add(n)
                _save_progress(tid, corregidos=sorted(done), fallidos=failed)
            for n in names:
                library._in_batch.pop(n, None)
            st.update(stage="buscando repetidos")
            ok = [n for n in names if n not in failed]
            try:
                library.update_repeats(ok)
            except Exception:  # noqa
                pass
            skipped = {}
            for n in ok:          # 🔴 «no se vende»: no se exporta (si lo cambias a mano, sí)
                try:
                    s = library.load(n)
                except Exception:  # noqa
                    continue
                if library.review_level(s) == "descartar":
                    skipped[n] = "; ".join(w["title"] for w in (s["review"] or {}).get("why", [])
                                           if w["level"] == "descartar")
            _save_progress(tid, no_se_venden=skipped)
            st.update(stage="exportando", done=0, failed=failed, skipped=skipped)
            ids = set(prog.get("trabajos", []))
            known = {j["id"] for j in self.ex.list()}
            if ids & known:
                self.ex.resume(ids)            # sigue con las exportaciones que quedaron pausadas
            else:
                ids = set()
                for n in names:
                    if n in failed or n in skipped:
                        continue
                    try:
                        ids |= set(self.ex.add([n], ["4k_h264"], keep_audio=False, to_upload=True))
                    except Exception as e:  # noqa
                        failed[n] = _why(e)
            _save_progress(tid, fase="exportando", trabajos=sorted(ids), fallidos=failed)
            while True:
                jobs = [j for j in self.ex.list() if j["id"] in ids]
                pend = [j for j in jobs if j["status"] in export.ACTIVE]
                st.update(done=len(jobs) - len(pend), total=len(jobs), failed=failed,
                          waiting_space=next((j["stage"] for j in pend if j["status"] == "esperando espacio"), None),
                          errors=sum(j["status"] in ("error", "cancelado") for j in jobs))
                if not pend:
                    break
                time.sleep(2)
            bad = [{"clip": j["clip"], "out": Path(j["out"]).name, "error": (j.get("error") or j["status"])[-300:]}
                   for j in jobs if j["status"] != "listo"]
            marks = {}
            for n in names:
                try:
                    marks[n] = library.review_level(library.load(n))
                except Exception:  # noqa
                    pass
            resumen = {"listos": sum(j["status"] == "listo" for j in jobs), "archivos": len(jobs),
                       "errores": bad, "fallidos": failed, "no_se_venden": skipped,
                       "marcas": {k: sum(v == k for v in marks.values()) for k in ("bien", "revisar", "repetido", "descartar")}}
            _save_progress(tid, fase="listo", terminada=True, resumen=resumen)
            st.update(stage="listo", summary=resumen)
        except Exception as e:  # noqa
            st.update(stage="error", error=str(e)[-400:])
            _save_progress(tid, fase="error", error=str(e)[-400:])
        finally:
            st["running"] = False
            awake.set_busy("batch", False)


def _why(e):
    """Motivo legible de un fallo (un archivo dañado da un error larguísimo de ffprobe)."""
    import subprocess
    if isinstance(e, subprocess.CalledProcessError) or "ffprobe" in str(e) or "moov atom" in str(e):
        return "el archivo está dañado o incompleto (no se puede leer el video)"
    if isinstance(e, FileNotFoundError):
        return "el archivo ya no está en Videos/"
    return (str(e)[-300:] or type(e).__name__)


def _save_progress(tid, **kw):
    """Anota el avance de la tanda en su ficha (para retomarla si Kanu se cierra)."""
    f = config.TANDAS / f"{tid}.json"
    try:
        d = json.loads(f.read_text())
    except (OSError, ValueError):
        return
    d.setdefault("progreso", {}).update(kw)
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_text(json.dumps(d, indent=2, ensure_ascii=False))
    tmp.replace(f)


def register_batch(names, options, note, title):
    """Guarda la ficha de la tanda y la anota en cada clip (sin procesar nada)."""
    config.TANDAS.mkdir(exist_ok=True)
    tid = time.strftime("%Y-%m-%d_%H%M%S")
    hoy = time.strftime("%Y-%m-%d %H:%M")
    info = {"id": tid, "title": title or f"Subida del {library.fecha(hoy)}", "date": hoy, "clips": names,
            "options": {k: bool(options.get(k)) for k in BATCH_OPTIONS},
            "min": options.get("min"), "max": options.get("max"), "nota": note or ""}
    (config.TANDAS / f"{tid}.json").write_text(json.dumps(info, indent=2, ensure_ascii=False))
    batch = dict(info["options"], min=info["min"], max=info["max"], nota=info["nota"], tanda=tid)
    for n in names:
        s = library.load(n)
        s["batch"] = batch
        if b := batch.get("min"):
            s["segment"]["min"], s["segment"]["max"] = float(b), float(batch.get("max") or b + 2)
        if batch.get("sin_ralentizar"):
            s["segment"]["max_slow"] = 1
        library.save(n, s)
    return info


_bidx = {"mtime": None, "data": {}}


def batch_index(force=False):
    m = config.TANDAS.stat().st_mtime if config.TANDAS.exists() else None
    if force or m != _bidx["mtime"]:
        _bidx.update(mtime=m, data={b["id"]: b for b in batches()})
    return _bidx["data"]


def batches():
    if not config.TANDAS.exists():
        return []
    out = []
    for f in config.TANDAS.glob("*.json"):
        try:
            out.append(json.loads(f.read_text()))
        except (OSError, ValueError):
            pass
    return sorted(out, key=lambda b: b["id"], reverse=True)
