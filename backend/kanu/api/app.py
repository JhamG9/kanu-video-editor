"""Aplicación FastAPI de Kanu: la API del editor y, mientras llega la nueva interfaz, la interfaz actual."""
import re
import subprocess

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from kanu import __version__, config
from kanu.core import style

from .routes import batches, clips, export, home, media, spots, system
from .routes import style as style_routes

UI = config.UI


def create_app() -> FastAPI:
    app = FastAPI(title="Kanu", version=__version__,
                  description="Motor de Kanu: corrección de color, estabilización, manchas, cortes y exportación.")

    # la interfaz espera {"error": "..."} en cualquier fallo
    @app.exception_handler(FileNotFoundError)
    async def not_found(_: Request, e: FileNotFoundError):
        return JSONResponse({"error": f"no encontrado: {e}"}, status_code=404)

    @app.exception_handler(subprocess.CalledProcessError)
    async def tool_failed(_: Request, e: subprocess.CalledProcessError):
        err = e.stderr.decode(errors="ignore") if isinstance(e.stderr, bytes) else str(e.stderr or e)
        return JSONResponse({"error": err[-500:]}, status_code=500)

    @app.exception_handler(Exception)
    async def failed(_: Request, e: Exception):
        return JSONResponse({"error": str(e)}, status_code=500)

    for r in (clips, media, spots, export, batches, home, system, style_routes):
        app.include_router(r.router)

    @app.get("/api/health", tags=["sistema"])
    def health():
        return {"ok": True, "version": __version__}

    if UI.exists():
        app.mount("/static", StaticFiles(directory=UI), name="ui")

        @app.get("/", include_in_schema=False)
        def index():
            # la versión de app.js y style.css es la fecha del archivo: tras actualizar Kanu la ventana
            # no se queda con la interfaz vieja guardada
            # (la interfaz nueva ya trae nombres con huella: app-3f9c1a.js)
            html = (UI / "index.html").read_text()
            for fn in ("app.js", "style.css"):
                if (UI / fn).exists():
                    html = re.sub(rf"/static/{re.escape(fn)}\?v=\w+", f"/static/{fn}?v={int((UI / fn).stat().st_mtime)}", html)
            return HTMLResponse(html, headers={"Cache-Control": "no-store"})

    style.load_lut()
    return app


app = create_app()
