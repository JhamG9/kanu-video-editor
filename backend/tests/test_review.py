"""Revisión para stock: foco (sin confundir neblina), luz, movimiento y repetidos."""
import numpy as np

from kanu.core import review as R


def _textura(seed=0, W=1920, H=1080):
    """Imagen con detalle a todas las escalas (ruido 1/f), como una foto real: da las mismas cifras
    que los videos (nítida ≈ 1.1, desenfoque leve ≈ 0.57, claro ≈ 0.38)."""
    from numpy.fft import fft2, fftfreq, ifft2
    rng = np.random.default_rng(seed)
    f = np.hypot(fftfreq(H)[:, None], fftfreq(W)[None, :])
    f[0, 0] = 1
    g = np.real(ifft2(fft2(rng.normal(size=(H, W))) / f))
    return ((g - g.min()) / (g.max() - g.min()) * 200 + 20).astype(np.float32)


def _blur(g, s):
    from numpy.fft import fft2, ifft2
    H, W = g.shape
    y, x = np.mgrid[:H, :W]
    y, x = np.minimum(y, H - y), np.minimum(x, W - x)
    k = np.exp(-(x ** 2 + y ** 2) / (2 * s * s))
    return np.real(ifft2(fft2(g) * fft2(k / k.sum()))).astype(np.float32)


def test_foco_distingue_nitido_de_desenfocado():
    g = _textura()
    nitido, borroso = R.focus_ratio(g), R.focus_ratio(_blur(g, 2.5))
    assert nitido > 0.9 and borroso < R.FOCUS_BAD
    assert R.focus_ratio(np.full((1080, 1920), 200, np.float32)) is None     # cielo o niebla densa: no opina


def _s(**stats):
    return {"stabilize": "off", "cut_stab": [], "auto": {"stats": stats}}


def test_marcas_por_foco_y_luz():
    nitido = [[t + 0.5, 0.95] for t in range(20)]
    assert R.judge(_s(clip_hi=0.0, **{"50": 0.4}), {}, nitido, []) == []
    # pierde el foco 4 s seguidos
    blando = [[t + 0.5, 0.42 if 8 <= t < 12 else 0.95] for t in range(20)]
    w = R.judge(_s(clip_hi=0.0, **{"50": 0.4}), {}, blando, [])
    assert [x["title"] for x in w] == ["Posible desenfoque"] and "8–12 s" in w[0]["detail"]
    # si ese tramo no sale (se cortó), no cuenta
    assert R.judge(_s(clip_hi=0.0, **{"50": 0.4}), {}, blando, [(0, 8), (12, 20)]) == []
    # neblina (0.64–0.78 medido en Monserrate): no es desenfoque
    assert R.judge(_s(clip_hi=0.0, **{"50": 0.4}), {}, [[t + 0.5, 0.66] for t in range(20)], []) == []
    lv = lambda **k: R.level_of(R.judge(_s(**k), {}, nitido, []))
    assert lv(clip_hi=0.37, **{"50": 0.9}) == "revisar"          # C0256: mucho blanco (¿neblina o quemado?)
    assert lv(clip_hi=0.7, **{"50": 0.95}) == "descartar"
    assert lv(clip_hi=0.0, **{"50": 0.04}) == "descartar"


def test_movimiento_y_prioridad_de_colores():
    s = dict(_s(clip_hi=0.0, **{"50": 0.4}), stabilize="fuerte")
    assert R.level_of(R.judge(s, {}, [], [])) == "revisar"
    golpes = _s(clip_hi=0.0, jerks=[[8.1, 9.4]], **{"50": 0.4})
    assert R.judge(golpes, {}, [], [])[0]["title"] == "Golpes sin cortar"
    assert R.judge(dict(golpes, sections_auto=True), {}, [], []) == []      # ya se cortaron
    # azul solo si no hay nada más grave
    assert R.level_of([], {"of": "C0256.MP4"}) == "repetido"
    assert R.level_of([{"level": "revisar"}], {"of": "C0256.MP4"}) == "revisar"


def _sig(seed, shift=0):
    rng = np.random.default_rng(seed)
    e = rng.normal(size=(R._SH, R._SW)).astype(np.float32)
    e = np.roll(e, shift, axis=1)
    return {"e": np.stack([e] * 3), "z": np.stack([np.full(48, 0.5, np.float32)] * 3)}


def test_repetidos_por_imagen_y_hora():
    items = {
        "A.MP4": {"sig": _sig(1), "when": "2026-08-16T16:00:00Z", "camera": "XAVC", "q": 0.9},
        "B.MP4": {"sig": _sig(1, shift=5), "when": "2026-08-16T16:02:00Z", "camera": "XAVC", "q": 0.95},  # misma vista, algo movida
        "C.MP4": {"sig": _sig(2), "when": "2026-08-16T16:03:00Z", "camera": "XAVC", "q": 0.9},          # otra escena
        "D.MP4": {"sig": _sig(1), "when": "2026-08-16T19:00:00Z", "camera": "XAVC", "q": 0.9},          # misma vista, 3 h después
    }
    g = R.groups(items)
    assert len(g) == 1 and sorted(g[0]["members"]) == ["A.MP4", "B.MP4"] and g[0]["best"] == "B.MP4"
