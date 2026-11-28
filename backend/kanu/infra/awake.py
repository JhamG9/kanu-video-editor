"""Que la Mac no se duerma mientras Kanu trabaja (tandas largas de noche).

Usa `caffeinate` de macOS atado al proceso de Kanu: si Kanu se cierra, la Mac vuelve a dormirse sola.
Con batería y la tapa cerrada macOS duerme igual: por eso battery() avisa para conectar el cargador.
"""
import os
import re
import shutil
import subprocess
import threading

_busy = set()
_proc = None
_lock = threading.Lock()


def set_busy(key, on):
    """Marca una tarea como en curso (o terminada). Mientras haya alguna, la Mac no se suspende."""
    global _proc
    with _lock:
        (_busy.add if on else _busy.discard)(key)
        running = _proc is not None and _proc.poll() is None
        if _busy and not running and shutil.which("caffeinate"):
            _proc = subprocess.Popen(["caffeinate", "-ims", "-w", str(os.getpid())],
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        elif not _busy and running:
            _proc.terminate()
            _proc = None


def active():
    return _proc is not None and _proc.poll() is None


def battery():
    """{"on_battery": bool, "percent": int|None}; sin batería (Mac de escritorio) on_battery es False."""
    try:
        out = subprocess.run(["pmset", "-g", "batt"], capture_output=True, text=True, timeout=5).stdout
    except (OSError, subprocess.SubprocessError):
        return {"on_battery": False, "percent": None}
    m = re.search(r"(\d+)%", out)
    return {"on_battery": "Battery Power" in out, "percent": int(m.group(1)) if m else None}
