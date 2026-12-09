"""Escritura segura de archivos JSON.

Escribir directo deja el archivo vacío o a medias por un instante: si otra petición lo lee justo entonces,
falla («Expecting value»). Aquí se escribe en un temporal con nombre único en la misma carpeta y luego se
cambia de un golpe (os.replace es atómico), así que quien lee ve la versión vieja o la nueva, nunca a medias.
"""
import json
import os
import tempfile
from pathlib import Path


def write_json(path, data, **dumps):
    path = Path(path)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(data, **dumps))
        os.replace(tmp, path)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise
