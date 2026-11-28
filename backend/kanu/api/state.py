"""Servicios de larga vida compartidos por la API (una instancia por proceso)."""
from kanu import config
from kanu.services.batches import BatchRunner
from kanu.services.export import Exporter

exporter = Exporter(workers=2, store=config.DEFAULT_CACHE / "cola.json")   # la cola sobrevive a cerrar Kanu (y a cambiar la carpeta de trabajo)
runner = BatchRunner(exporter)
