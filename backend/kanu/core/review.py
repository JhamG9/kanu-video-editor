"""Revisión de cada clip para stock: ¿se puede vender, hay que mirarlo o se repite con otro?

Marcas (de más a menos grave):
- "descartar"  🔴 no se vende (no se exporta en la tanda, salvo que la cambies a mano)
- "revisar"    🟡 se exporta, pero conviene mirarlo
- "repetido"   🔵 casi igual a otro clip de la misma sesión (se queda el mejor)
- "bien"       🟢

Calibrado con material real (Sony a mano en Monserrate con neblina y DJI Mini 4 Pro sobre Bogotá):
- Foco: se compara el detalle fino con el detalle medio del MISMO cuadro. Nítido ≈ 0.95–1.0;
  neblina real ≈ 0.64–0.78 (la niebla también suaviza, no se distingue de un desenfoque leve);
  desenfoque claro ≤ 0.4. Por eso solo se avisa desde 0.5 hacia abajo, y nunca es 🔴 salvo todo el clip.
- Repetidos: estructura de la imagen (bordes, admitiendo encuadres algo movidos) + color por zonas
  + hora de grabación. Tomas a menos de 15 min con estructura ≥ 0.15, o ≥ 0.09 y color parecido.
"""
import json
import subprocess
from datetime import datetime
from pathlib import Path

import numpy as np
from numpy.fft import fft2, ifft2

from kanu import config
from kanu.infra import ffmpeg as ff

LEVELS = ["bien", "repetido", "revisar", "descartar"]     # orden de gravedad
LABEL = {"bien": "Bien", "repetido": "Repetido", "revisar": "Revisar", "descartar": "No se vende"}

FOCUS_SOFT = 0.5        # por debajo: posible desenfoque (la neblina se queda en 0.64–0.78)
FOCUS_BAD = 0.4         # todo el clip por debajo: desenfocado
REPEAT_MINUTES = 15
REPEAT_STRONG = 0.15
REPEAT_WEAK, REPEAT_COLOR = 0.09, 0.07

_FW, _FH = 1920, 1080   # foco a 1080p: con menos resolución se pierde justo el detalle que se mide
_SW, _SH = 160, 88      # firma para comparar clips


# ---------------------------------------------------------------- medidas de un clip
def _grad(g):
    return np.abs(g[1:-1, 2:] - g[1:-1, :-2]) + np.abs(g[2:, 1:-1] - g[:-2, 1:-1])


def focus_ratio(g):
    """Detalle fino / detalle medio en bloques con contraste (ignora cielo y niebla densa).
    None si casi no hay zonas con contraste (no se puede juzgar)."""
    H, W = g.shape
    c = g.reshape(H // 4, 4, W // 4, 4).mean((1, 3))
    gf, gc = _grad(g), _grad(c)
    bs, rs = 64, []
    for y in range(0, H - bs, bs):
        for x in range(0, W - bs, bs):
            cc = gc[y // 4:(y + bs) // 4 - 2, x // 4:(x + bs) // 4 - 2]
            if cc.size == 0:
                continue
            cm = np.percentile(cc, 90)
            if cm < 6:
                continue
            rs.append(np.percentile(gf[y:y + bs - 2, x:x + bs - 2], 90) / cm)
    return round(float(np.median(rs)), 3) if len(rs) >= 30 else None


def focus_track(path, t0=0.0, t1=None):
    """Foco segundo a segundo: [[segundo, valor o None], …]."""
    args = [config.FFMPEG, "-v", "error", "-ss", f"{t0:.2f}", "-i", str(path)]
    if t1:
        args += ["-t", f"{t1 - t0:.2f}"]
    raw = ff.run(args + ["-vf", f"fps=1,scale={_FW}:{_FH},format=gray", "-f", "rawvideo", "-"]).stdout
    fr = np.frombuffer(raw, np.uint8).reshape(-1, _FH, _FW).astype(np.float32)
    return [[round(t0 + i + 0.5, 1), focus_ratio(g)] for i, g in enumerate(fr)]


def _feat(rgb):
    g = rgb @ np.array([0.2126, 0.7152, 0.0722])
    k = np.ones(9) / 9
    b = np.apply_along_axis(lambda r: np.convolve(np.pad(r, 4, mode="edge"), k, "valid"), 1, g)
    b = np.apply_along_axis(lambda c: np.convolve(np.pad(c, 4, mode="edge"), k, "valid"), 0, b)
    e = g - b                                            # estructura (bordes) sin la luz general
    e = (e - e.mean()) / (e.std() + 1e-9)
    z = rgb.reshape(4, _SH // 4, 4, _SW // 4, 3).mean((1, 3)).ravel()   # color por zonas
    return e.astype(np.float32), z.astype(np.float32)


def signature(path, meta, out):
    """Firma para comparar con otros clips (se guarda aparte: es grande para los ajustes)."""
    fr = [_feat(ff._raw_rgb(path, meta["duration"] * f, _SW, _SH, meta)) for f in (0.2, 0.5, 0.8)]
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out, e=np.stack([x[0] for x in fr]), z=np.stack([x[1] for x in fr]))


def recorded_at(path):
    """(fecha y hora de grabación ISO, cámara) que guarda el archivo."""
    out = subprocess.run([config.FFPROBE, "-v", "error", "-show_entries",
                          "format_tags=creation_time,encoder,major_brand", "-of", "json", str(path)],
                         capture_output=True, text=True).stdout
    try:
        tags = json.loads(out)["format"]["tags"]
    except (ValueError, KeyError):
        return None, None
    return tags.get("creation_time"), tags.get("encoder") or tags.get("major_brand")


# ---------------------------------------------------------------- juicio de un clip
def judge(s, meta, focus, cuts):
    """Motivos de la marca de un clip (sin contar repetidos). Cada motivo: {level, title, detail}."""
    why = []
    st = (s.get("auto") or {}).get("stats") or {}
    inside = lambda t: any(a <= t < b for a, b in cuts) if cuts else True

    # foco: solo en lo que sale
    vals = [(t, v) for t, v in focus if v is not None and inside(t)]
    if vals:
        med = float(np.median([v for _, v in vals]))
        if med < FOCUS_BAD:
            why.append({"level": "descartar", "title": "Desenfocado",
                        "detail": f"Detalle {med:.2f} en todo el clip (nítido ≈ 0.95; desenfoque claro ≤ 0.40)."})
        else:
            runs = []                                     # tramos seguidos con poco detalle: [inicio, fin, mínimo]
            for t, v in vals:
                if v >= FOCUS_SOFT:
                    continue
                if runs and t - 0.5 <= runs[-1][1] + 0.01:
                    runs[-1][1], runs[-1][2] = t + 0.5, min(runs[-1][2], v)
                else:
                    runs.append([t - 0.5, t + 0.5, v])
            runs = [r for r in runs if r[1] - r[0] >= 2]
            if runs:
                when = ", ".join(f"{a:.0f}–{b:.0f} s" for a, b, _ in runs)
                why.append({"level": "revisar", "title": "Posible desenfoque",
                            "detail": f"Pierde detalle en {when} (mínimo {min(r[2] for r in runs):.2f}; nítido ≈ "
                                      f"{max(v for _, v in vals):.2f}). Puede ser foco, movimiento muy rápido"
                                      + (" o neblina densa (este clip tiene mucho blanco)." if (st.get("clip_hi") or 0) >= 0.15 else ".")})

    # luz que no se puede arreglar
    hi = st.get("clip_hi")
    p50 = st.get("50", st.get(50))
    if hi is not None:
        if hi >= 0.6:
            why.append({"level": "descartar", "title": "Quemado",
                        "detail": f"{hi * 100:.0f} % del cuadro blanco sin detalle: no se recupera."})
        elif hi >= 0.15:
            why.append({"level": "revisar", "title": "Mucho blanco",
                        "detail": f"{hi * 100:.0f} % del cuadro blanco sin detalle. Si es neblina está bien; "
                                  "si es cielo quemado, se nota en stock."})
    if p50 is not None:
        if p50 < 0.06:
            why.append({"level": "descartar", "title": "Muy oscuro",
                        "detail": f"La mitad del cuadro está por debajo de {p50 * 100:.0f} % de luz: subirla deja demasiado ruido."})
        elif p50 < 0.14 and (st.get("noise") or 0) > 2.5:
            why.append({"level": "revisar", "title": "Oscuro y con ruido",
                        "detail": f"Luz media {p50 * 100:.0f} % y ruido {st['noise']}: revisa el ruido al 100 %."})

    # movimiento
    levels = {c.get("level") for c in s.get("cut_stab") or []} | {s.get("stabilize")}
    if "fuerte" in levels:
        why.append({"level": "revisar", "title": "Estabilización fuerte",
                    "detail": "Recorta más el cuadro y a veces deforma los bordes: míralo en el reproductor."})
    jerks = st.get("jerks") or []
    if jerks and not s.get("sections_auto"):
        when = ", ".join(f"{a:.1f} s" for a, _ in jerks)
        why.append({"level": "revisar", "title": "Golpes sin cortar",
                    "detail": f"Movimiento brusco en {when}: cortando no quedaba ningún clip del largo mínimo."})
    return why


def level_of(why, repeat=None):
    lv = max((w["level"] for w in why), key=LEVELS.index, default="bien")
    if repeat and LEVELS.index(lv) < LEVELS.index("repetido"):
        lv = "repetido"
    return lv


def quality(s, focus):
    """Para elegir el mejor de un grupo de repetidos: nitidez, sin avisos, sin estabilización fuerte."""
    vals = [v for _, v in focus if v is not None]
    q = float(np.median(vals)) if vals else 0.8
    r = (s.get("review") or {}).get("why") or []
    q -= 0.3 * sum(w["level"] == "descartar" for w in r) + 0.1 * sum(w["level"] == "revisar" for w in r)
    q -= {"fuerte": 0.08, "media": 0.03}.get(s.get("stabilize"), 0)
    return q


# ---------------------------------------------------------------- repetidos entre clips
def _xcorr(a, b):
    r = np.real(ifft2(fft2(a) * np.conj(fft2(b)))) / a.size
    m = np.zeros_like(r, bool)                            # desplazamientos de hasta ~10 % del cuadro
    m[:10, :16] = m[-10:, :16] = m[:10, -16:] = m[-10:, -16:] = True
    return float(r[m].max())


def similar(sig_a, sig_b):
    """(estructura, diferencia de color) entre dos clips: la pareja de fotogramas más parecida."""
    s = max(_xcorr(x, y) for x in sig_a["e"] for y in sig_b["e"])
    c = min(float(np.abs(x - y).mean()) for x in sig_a["z"] for y in sig_b["z"])
    return s, c


def minutes_apart(a, b):
    try:
        ta = datetime.fromisoformat(a.replace("Z", "+00:00"))
        tb = datetime.fromisoformat(b.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return None
    return abs((ta - tb).total_seconds()) / 60


def groups(items):
    """items: {nombre: {"sig", "when", "camera", "q"}} → [{best, members: [(nombre, estructura, minutos)]}]."""
    names = sorted(items)
    parent = {n: n for n in names}
    link = {}

    def root(n):
        while parent[n] != n:
            n = parent[n]
        return n
    for i, a in enumerate(names):
        for b in names[i + 1:]:
            A, B = items[a], items[b]
            if A["camera"] != B["camera"]:
                continue
            mins = minutes_apart(A["when"], B["when"])
            if mins is None or mins > REPEAT_MINUTES:
                continue
            s, c = similar(A["sig"], B["sig"])
            if s >= REPEAT_STRONG or (s >= REPEAT_WEAK and c <= REPEAT_COLOR):
                link[(a, b)] = link[(b, a)] = (s, mins)
                parent[root(a)] = root(b)
    out = {}
    for n in names:
        out.setdefault(root(n), []).append(n)
    res = []
    for members in out.values():
        if len(members) < 2:
            continue
        best = max(members, key=lambda n: items[n]["q"])
        res.append({"best": best, "members": members, "links": {m: link.get((m, best)) for m in members}})
    return res
