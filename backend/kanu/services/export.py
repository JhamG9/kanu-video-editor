"""Cola de exportación.

Pensada para tandas grandes (100 GB de un viaje) que corren solas toda la noche:
- un clip que falla se reintenta una vez y la cola sigue con los demás;
- los intermedios de estabilización se borran en cuanto dejan de hacer falta y, antes de crear uno,
  se comprueba que haya sitio (si no, se libera caché o se espera con el aviso «esperando espacio»);
- la cola se guarda en disco: si Kanu se cierra o la Mac se reinicia, al abrir queda «pausada» para seguir;
- mientras haya trabajo la Mac no se suspende.
"""
import json
import subprocess
import threading
import time
from pathlib import Path


from kanu import config
from kanu.infra import awake
from kanu.infra import ffmpeg as ff
from kanu.infra import gyroflow
from kanu.services import disk
from kanu.services import library
from kanu.services import previews

ACTIVE = ("en cola", "procesando", "estabilizando", "esperando espacio")   # trabajando o por trabajar
PENDING = ACTIVE + ("pausado",)                                            # aún no terminado
MAX_TRIES = 2   # un intento más si falla (Gyroflow o ffmpeg a veces fallan una vez y a la segunda van)


# ---------------------------------------------------------------- exportación
class Exporter:
    def __init__(self, workers=2, store=None):
        """store: archivo donde se guarda la cola para retomarla (None = solo en memoria, como en la terminal)."""
        self.store = Path(store) if store else None
        self.lock = threading.Lock()
        self.cv = threading.Condition(self.lock)
        self.procs = {}
        self.stab_lock = threading.Lock()   # un clip estabilizándose a la vez: así el pico de disco es de un clip
        self.jobs = self._restore()
        if self.store:
            _drop_partials()
        for _ in range(workers):
            threading.Thread(target=self._worker, daemon=True).start()

    # ------------------------------------------------------------ guardar y retomar
    def _restore(self):
        """Cola de la última vez. Lo que quedó a medias vuelve como «pausado»; lo que ya tiene su archivo
        final terminado se da por listo."""
        if not self.store or not self.store.exists():
            return []
        try:
            jobs = json.loads(self.store.read_text())
        except (OSError, ValueError):
            return []
        for j in jobs:
            if j["status"] in ACTIVE or j["status"] == "pausado":
                out = config.DATA / j["out"]
                Path(out).with_name(Path(out).stem + ".parcial" + Path(out).suffix).unlink(missing_ok=True)
                if out.exists() and out.stat().st_mtime >= j.get("t_add", 0):
                    j.update(status="listo", progress=1.0, stage=None)
                else:
                    j.update(status="pausado", progress=0.0, stage=None, eta=None)
        return jobs

    def _save(self):
        """Guarda la cola (se llama con cada cambio de estado, no con el avance)."""
        if not self.store:
            return
        try:
            self.store.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.store.with_name(self.store.name + ".tmp")
            tmp.write_text(json.dumps(self.jobs, ensure_ascii=False))
            tmp.replace(self.store)
        except OSError:
            pass
        awake.set_busy("export", any(j["status"] in ACTIVE for j in self.jobs))

    def _set(self, job, **kw):
        if job["status"] == "cancelado" and kw.get("status", "cancelado") != "cancelado":
            kw.pop("status")              # cancelado gana: el trabajador no lo «revive» al seguir su paso
        job.update(kw)
        if "status" in kw:
            self._save()

    def paused(self):
        return sum(j["status"] == "pausado" for j in self.jobs)

    def resume(self, ids=None):
        """Sigue con lo que quedó pausado (todo, o solo esos trabajos)."""
        with self.cv:
            for j in self.jobs:
                if j["status"] == "pausado" and (ids is None or j["id"] in ids):
                    j["status"] = "en cola"
            self._save()
            self.cv.notify_all()

    # ------------------------------------------------------------ cola
    def add(self, names, presets, keep_audio=False, to_upload=False):
        added = []
        with self.cv:
            for name in names:
                info = library.clip_info(name)
                s, m = info["settings"], info["meta"]
                segs = info["segments"]
                plan = library.cut_plan(m, s)
                for pk in presets:
                    P = ff.PRESETS[pk]
                    outdir = config.subir_dir() if to_upload else config.EXPORT / pk
                    outdir.mkdir(parents=True, exist_ok=True)
                    for i, (a, b) in enumerate(segs):
                        suffix = f"_{i + 1:02d}" if len(segs) > 1 else ""
                        if to_upload and len(presets) > 1:  # varios formatos en la misma carpeta
                            suffix += f"_{pk}"
                        if to_upload:
                            suffix += config.FINAL_TAG
                        out = outdir / f"{Path(name).stem}{suffix}.{P['ext']}"
                        job = {"id": f"{time.time():.6f}-{len(self.jobs)}", "clip": name, "preset": pk,
                               "label": P["label"], "segment": i + 1, "of": len(segs), "a": a, "b": b,
                               "speed": plan[i]["speed"], "fps_raw": plan[i]["fps_raw"],
                               "out": str(out), "status": "en cola", "progress": 0.0, "t_add": time.time(),
                               "tries": 0, "error": None, "settings": dict(s, stabilize=plan[i]["stab"]), "meta": m,
                               "audio": keep_audio, "stab": plan[i]["stab"]}
                        self.jobs.append(job)
                        added.append(job["id"])
            self._save()
            self.cv.notify_all()
        return added

    def list(self):
        with self.lock:
            return [{k: v for k, v in j.items() if k not in ("settings", "meta")} for j in self.jobs]

    def clear_done(self):
        with self.lock:
            self.jobs = [j for j in self.jobs if j["status"] in PENDING]
            self._save()

    def cancel_all(self, ids=None):
        with self.lock:
            for j in self.jobs:
                if j["status"] in PENDING and (ids is None or j["id"] in ids):
                    j["status"] = "cancelado"     # el que está trabajando lo ve en su próximo paso y se detiene
            for jid, p in list(self.procs.items()):
                if ids is None or jid in ids:
                    p.terminate()
            self._save()

    def _worker(self):
        while True:
            with self.cv:
                job = next((j for j in self.jobs if j["status"] == "en cola"), None)
                while job is None:
                    self.cv.wait()
                    job = next((j for j in self.jobs if j["status"] == "en cola"), None)
                self._set(job, status="procesando")
            self._run(job)
            self._after(job)

    # ------------------------------------------------------------ un trabajo
    def _busy_clips(self):
        return {j["clip"] for j in self.jobs if j["status"] in PENDING}

    def _temps(self, job, src):
        """(bytes que faltan por crear, ¿hay que estabilizar o limpiar?) para este trabajo."""
        s, m = job["settings"], job["meta"]
        stab = s.get("stabilize", "off") != "off"
        if not stab and not s.get("spots"):
            return 0, False
        one = dict(s, cut_stab=[], stabilize=job.get("stab", s.get("stabilize", "off")))
        need = disk.temp_need(m, one)
        key = previews.spots_key(s)
        done = [gyroflow.out_path(config.CACHE, job["clip"], one["stabilize"], mth, key) for mth in ("giroscopio", "imagen")]
        if stab and any(p.exists() for p in done):
            return 0, True
        for p in (gyroflow.source_copy_path(src, config.CACHE), previews.clean_path(job["clip"], s)):
            if p and p.exists():
                need -= p.stat().st_size
        return max(0, need), True

    def _wait_space(self, job, need):
        def waiting(short):
            if job["status"] != "cancelado":
                self._set(job, status="esperando espacio",
                          stage=f"faltan {short / disk.GB:.1f} GB libres · se sigue sola al liberar espacio")
        ok = disk.wait_for(need, busy=self._busy_clips(), on_wait=waiting,
                           cancelled=lambda: job["status"] == "cancelado")
        if ok and job["status"] == "esperando espacio":
            self._set(job, status="procesando", stage=None)
        return ok

    def _drop_source_copy(self, job, src):
        """La copia para el análisis (~7 GB) ya no hace falta si ningún otro corte de este clip va a
        estabilizarse con otro nivel que aún no está hecho."""
        key = previews.spots_key(job["settings"])
        for j in self.jobs:
            if j is job or j["clip"] != job["clip"] or j["status"] not in PENDING:
                continue
            lv = j.get("stab", "off")
            if lv != "off" and not any(gyroflow.out_path(config.CACHE, j["clip"], lv, mth, key).exists()
                                       for mth in ("giroscopio", "imagen")):
                return
        gyroflow.source_copy_path(src, config.CACHE).unlink(missing_ok=True)

    def _run(self, job):
        try:
            src = library.clip_path(job["clip"])
            need, heavy = self._temps(job, src)
            clean = None
            if heavy:
                if self.stab_lock.locked():
                    job["stage"] = "esperando su turno para estabilizar"
                with self.stab_lock:
                    job["stage"] = None
                    if job["status"] == "cancelado":
                        return
                    if need and not self._wait_space(job, need):
                        return
                    if job["settings"].get("spots"):
                        self._set(job, status="estabilizando", stage="quitando manchas")
                        clean = previews.ensure_clean(job["clip"], job["settings"])
                    if job["settings"].get("stabilize", "off") != "off":
                        self._set(job, status="estabilizando")

                        def prog(p, stage):
                            job.update(progress=p, stage=stage)
                        src, used = gyroflow.ensure(src, job["clip"], job["settings"]["stabilize"],
                                                    job["settings"].get("stab_method", "auto"), config.CACHE, prog,
                                                    clean=clean, key=previews.spots_key(job["settings"]))
                        self._drop_source_copy(job, library.clip_path(job["clip"]))
                        self._set(job, status="procesando", progress=0.0, stage=None, stab_method=used)
                    elif clean:
                        src = clean
                        self._set(job, status="procesando", progress=0.0, stage=None)
            if job["status"] == "cancelado":
                return
            out = config.DATA / job["out"]
            tmp = out.with_name(out.stem + ".parcial" + out.suffix)
            cube = previews.cube_for(job["settings"])
            cmd = ff.export_cmd(src, tmp, job["a"], job["b"], job["preset"], cube, job["settings"], job["meta"],
                                job["audio"], job["speed"], job["fps_raw"])
            dur = (job["b"] - job["a"]) * job["speed"]
            p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            self.procs[job["id"]] = p
            t0 = time.time()
            for line in p.stdout:
                if line.startswith("out_time_us="):
                    try:
                        job["progress"] = min(0.999, int(line.split("=")[1]) / 1e6 / dur)
                        el = time.time() - t0
                        job["eta"] = round(el / max(job["progress"], 0.01) - el)
                    except ValueError:
                        pass
            err = p.stderr.read()
            p.wait()
            self.procs.pop(job["id"], None)
            if p.returncode != 0:
                tmp.unlink(missing_ok=True)
                if p.returncode < 0 or job["status"] == "cancelado":
                    self._set(job, status="cancelado")
                else:
                    self._fail(job, err.strip()[-600:])
                return
            tmp.replace(out)
            self._set(job, progress=1.0, seconds=round(time.time() - t0, 1), status="listo")
        except Exception as e:  # noqa
            self._fail(job, str(e)[-600:])

    def _fail(self, job, msg):
        """Un fallo no detiene la cola: se reintenta una vez y, si vuelve a fallar, queda como error."""
        job["tries"] = job.get("tries", 0) + 1
        if job["tries"] < MAX_TRIES and job["status"] != "cancelado":
            with self.cv:
                self._set(job, status="en cola", progress=0.0, stage="reintentando", error=msg)
                self.cv.notify_all()
        else:
            self._set(job, status="error", error=msg)

    def _after(self, job):
        """Cuando un clip ya no tiene trabajos pendientes: copia ligera para el visor y fuera los intermedios."""
        if job["status"] in PENDING:
            return
        with self.lock:
            more = any(j["clip"] == job["clip"] and j["status"] in PENDING for j in self.jobs)
        if not more:
            finish_clip(job["clip"])


def _drop_partials():
    """Al abrir Kanu nada está trabajando: lo que quedó a medias de la última vez (Gyroflow, copias) se borra."""
    for d in ("estab", "limpio", "proxy"):
        for f in (config.CACHE / d).glob("*"):
            if ".parcial" in f.name or f.name.startswith("probe_") or f.name.endswith("_proyecto.gyroflow"):
                f.unlink(missing_ok=True)


def finish_clip(name):
    """Tras exportar: deja una copia ligera estabilizada para el visor y borra el intermedio grande."""
    try:
        previews.build_stab_proxy(name)
    except Exception:  # noqa
        pass
    for f in (config.CACHE / "estab").glob(Path(name).stem + "_*"):
        if "parcial" not in f.name:
            f.unlink(missing_ok=True)
