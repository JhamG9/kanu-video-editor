"""Guardar y leer a la vez el mismo archivo nunca debe ver un JSON vacío o a medias.

Pasaba al cortar rápido en el editor: dos guardados de ajustes del mismo clip seguidos y una lectura
justo en medio fallaban con «Expecting value» (error 500).
"""
import json
import threading

from kanu import config
from kanu.infra import archivos
from kanu.services import library


def test_write_json_escribe_y_no_deja_temporales(tmp_path):
    f = tmp_path / "a.json"
    archivos.write_json(f, {"ñ": 1}, ensure_ascii=False, indent=2)
    archivos.write_json(f, {"ñ": 2}, ensure_ascii=False, indent=2)
    assert json.loads(f.read_text(encoding="utf-8")) == {"ñ": 2}
    assert [p.name for p in tmp_path.iterdir()] == ["a.json"]


def test_write_json_si_falla_deja_el_archivo_anterior(tmp_path):
    f = tmp_path / "a.json"
    archivos.write_json(f, {"v": 1})
    try:
        archivos.write_json(f, {"v": object()})          # no se puede convertir a JSON
    except TypeError:
        pass
    assert json.loads(f.read_text()) == {"v": 1}
    assert [p.name for p in tmp_path.iterdir()] == ["a.json"]


def test_guardar_y_leer_ajustes_a_la_vez():
    config.AJUSTES.mkdir(parents=True, exist_ok=True)
    name = "CONCURRENTE.mp4"
    base = library.default_settings()
    library.save(name, base)
    errors, stop = [], threading.Event()

    def writer(k):
        for i in range(300):
            # ajustes grandes para que escribir tarde lo suficiente como para pillar una lectura en medio
            library.save(name, dict(base, contrast=k * 1000 + i, sections=[[j, j + 0.5, True] for j in range(200)]))

    def reader():
        while not stop.is_set():
            try:
                s = library.load(name)
                assert len(s["sections"]) in (0, 200)
            except Exception as ex:  # noqa: BLE001 — cualquier fallo de lectura es el error
                errors.append(repr(ex))
                return

    readers = [threading.Thread(target=reader) for _ in range(3)]
    writers = [threading.Thread(target=writer, args=(k,)) for k in range(3)]
    for t in readers + writers:
        t.start()
    for t in writers:
        t.join()
    stop.set()
    for t in readers:
        t.join()
    assert not errors, errors[:3]
    assert not [p for p in config.AJUSTES.iterdir() if p.name.endswith(".tmp")]
