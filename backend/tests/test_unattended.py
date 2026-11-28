"""Tandas grandes sin supervisión: retomar la cola, reintentos, espacio en disco y errores por clip."""
import json
import time

from kanu import config
from kanu.services import batches, disk, export


def _job(i, status, out, **kw):
    return {"id": f"j{i}", "clip": "X.mp4", "preset": "4k_h264", "label": "4K", "segment": 1, "of": 1,
            "a": 0, "b": 1, "speed": 1.0, "fps_raw": "30/1", "out": str(out), "status": status,
            "progress": 0.3, "t_add": time.time() - 60, "tries": 0, "error": None,
            "settings": {}, "meta": {}, "audio": False, "stab": "off", **kw}


def test_la_cola_se_retoma_al_abrir(tmp_path):
    hecho = tmp_path / "hecho.mp4"
    hecho.write_bytes(b"x")                              # terminó justo antes de cerrarse Kanu
    store = tmp_path / "cola.json"
    store.write_text(json.dumps([
        _job(1, "procesando", tmp_path / "a_medias.mp4"),
        _job(2, "en cola", tmp_path / "pendiente.mp4"),
        _job(3, "estabilizando", hecho),
        _job(4, "listo", tmp_path / "viejo.mp4"),
    ]))
    (tmp_path / "a_medias.parcial.mp4").write_bytes(b"x")
    ex = export.Exporter(workers=0, store=store)
    st = {j["id"]: j["status"] for j in ex.list()}
    assert st == {"j1": "pausado", "j2": "pausado", "j3": "listo", "j4": "listo"}
    assert not (tmp_path / "a_medias.parcial.mp4").exists()          # lo a medias se rehace
    assert ex.paused() == 2
    ex.resume()
    assert [j["status"] for j in ex.list()][:2] == ["en cola", "en cola"]
    assert json.loads(store.read_text())[0]["status"] == "en cola"   # se guarda con cada cambio


def test_un_fallo_se_reintenta_una_vez(tmp_path):
    ex = export.Exporter(workers=0, store=tmp_path / "cola.json")
    j = _job(1, "procesando", tmp_path / "a.mp4")
    ex.jobs.append(j)
    ex._fail(j, "gyroflow se cayó")
    assert j["status"] == "en cola" and j["stage"] == "reintentando"
    j["status"] = "procesando"
    ex._fail(j, "otra vez")
    assert j["status"] == "error" and j["error"] == "otra vez"


def test_espera_espacio_y_sigue_sola(monkeypatch):
    libre = [disk.MARGIN + 1 * disk.GB]
    monkeypatch.setattr(disk, "free", lambda path=None: libre[0])
    monkeypatch.setattr(disk, "reclaim", lambda busy=(): 0)
    avisos = []

    def on_wait(short):
        avisos.append(short)
        libre[0] = disk.MARGIN + 10 * disk.GB                         # el usuario liberó espacio
    assert disk.wait_for(5 * disk.GB, on_wait=on_wait, poll=0)
    assert len(avisos) == 1 and abs(avisos[0] - 4 * disk.GB) < 1e6
    libre[0] = 0
    assert disk.wait_for(5 * disk.GB, cancelled=lambda: True, poll=0) is False


def test_liberar_respeta_lo_que_se_esta_exportando():
    est = config.CACHE / "estab"
    est.mkdir(parents=True, exist_ok=True)
    keep = [est / "OCUPADO_imagen_media_1.mov", est / "OTRO_fuente.parcial.mov"]
    drop = [est / "LIBRE_fuente.mov", est / "LIBRE_imagen_media_2.mov"]
    for f in keep + drop:
        f.write_bytes(b"x" * 10)
    assert disk.reclaim(busy={"OCUPADO.mp4"}) >= 20                    # (más fotogramas de otros tests)
    assert all(f.exists() for f in keep) and not any(f.exists() for f in drop)


class _FakeExporter:
    def __init__(self):
        self.jobs = []

    def add(self, names, presets, keep_audio=False, to_upload=False):
        ids = []
        for n in names:
            self.jobs.append({"id": n, "clip": n, "out": f"{n}.mp4", "status": "listo", "error": None})
            ids.append(n)
        return ids

    def list(self):
        return list(self.jobs)

    def resume(self, ids=None):
        pass

    def cancel_all(self, ids=None):
        pass


def test_un_clip_danado_no_detiene_la_tanda(monkeypatch):
    names = ["BUENO_1.mp4", "DANADO.mp4", "BUENO_2.mp4"]
    llamadas = []

    def auto(n, keep_status=False):
        llamadas.append(n)
        if n == "DANADO.mp4":
            raise RuntimeError("moov atom not found")
    monkeypatch.setattr(batches.library, "load", lambda n: {"status": "pendiente", "segment": {}})
    monkeypatch.setattr(batches.library, "save", lambda n, s: s)
    monkeypatch.setattr(batches.library, "auto", auto)
    ex = _FakeExporter()
    r = batches.BatchRunner(ex)
    info = batches.register_batch(names, {}, "", "Ecuador")
    r.state = {"running": True}
    r._run(names, info, None)
    assert llamadas.count("DANADO.mp4") == 2                          # se reintentó una vez
    assert [j["clip"] for j in ex.jobs] == ["BUENO_1.mp4", "BUENO_2.mp4"]
    prog = json.loads((config.TANDAS / f"{info['id']}.json").read_text())["progreso"]
    assert prog["terminada"] and "DANADO.mp4" in prog["fallidos"] and prog["resumen"]["listos"] == 2


def test_tanda_interrumpida_se_retoma_sin_repetir(monkeypatch):
    names = ["A.mp4", "B.mp4"]
    llamadas = []
    monkeypatch.setattr(batches.library, "load", lambda n: {"status": "pendiente", "segment": {}})
    monkeypatch.setattr(batches.library, "save", lambda n, s: s)
    monkeypatch.setattr(batches.library, "auto", lambda n, keep_status=False: llamadas.append(n))
    info = batches.register_batch(names, {}, "", "Interrumpida")
    batches._save_progress(info["id"], fase="corrigiendo", corregidos=["A.mp4"], fallidos={}, terminada=False)
    r = batches.BatchRunner(_FakeExporter())
    assert r.state.get("interrupted") and r.state["id"] == info["id"] and r.state["done"] == 1
    assert r.resume()
    for _ in range(100):
        if not r.state.get("running"):
            break
        time.sleep(0.05)
    assert llamadas == ["B.mp4"]                                      # A ya estaba corregido
    assert r.state["stage"] == "listo"


def test_cancelar_detiene_tambien_lo_que_espera_su_turno(tmp_path):
    ex = export.Exporter(workers=0, store=tmp_path / "cola.json")
    a = _job(1, "procesando", tmp_path / "a.mp4", stage="esperando su turno para estabilizar")
    b = _job(2, "esperando espacio", tmp_path / "b.mp4")
    ex.jobs += [a, b]
    ex.cancel_all()
    assert a["status"] == b["status"] == "cancelado"
    ex._set(a, status="procesando", stage=None)          # el trabajador sigue su paso…
    assert a["status"] == "cancelado"                    # …pero no lo revive
