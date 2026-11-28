import pytest

from kanu.core import segments

SEG = {"enabled": True, "min": 12, "max": 14, "max_slow": 1.2}


@pytest.mark.parametrize("dur,clips,length,speed", [
    (10, 1, 12.0, 1.2),      # se ralentiza para llegar a 12 s
    (16, 1, 16.0, 1.0),      # un solo clip: entero, a velocidad normal
    (22, 2, 13.2, 1.2),
    (32, 3, 12.8, 1.2),
    (40, 4, 12.0, 1.2),
])
def test_stock_cuts_table(dur, clips, length, speed):
    p = segments.plan(dur, "60000/1001", 0, None, SEG)
    assert len(p["segments"]) == clips
    assert p["clip_len"] == pytest.approx(length, abs=0.05)
    assert p["speed"] == pytest.approx(speed, abs=0.01)


def test_slowdown_never_invents_frames():
    opts = dict(segments.slow_options("60000/1001", 2))
    assert opts[1.0] == "60000/1001"
    assert set(opts.values()) <= {"60000/1001", "50/1", "30000/1001", "25/1"}


def test_trim_limits_the_plan():
    p = segments.plan(30, "60000/1001", 5, 19, SEG)
    assert p["segments"][0][0] == 5 and p["segments"][-1][1] == 19


def test_cut_level_por_corte():
    from kanu.services.library import cut_level
    s = {"stabilize": "media", "cut_stab": [{"a": 0, "b": 12, "level": "off"}, {"a": 12, "b": 24, "level": "media"}]}
    assert cut_level(s, 0, 12) == "off"
    assert cut_level(s, 12.2, 24) == "media"          # cortes que se movieron un poco siguen valiendo
    assert cut_level(s, 30, 40) == "media"            # sin tramo asignado: el nivel del clip
    assert cut_level(dict(s, stabilize="off"), 12, 24) == "off"   # apagada en el clip: nada
    assert cut_level({"stabilize": "suave", "cut_stab": []}, 0, 5) == "suave"


def _mo(d, fps=60.0):
    import numpy as np
    return {"d": np.array(d, float), "t0": 0.0, "fps": fps, "scale": 8.0}


def test_golpe_se_detecta_y_paneo_no():
    import numpy as np
    from kanu.core.analysis import find_jerks
    rng = np.random.default_rng(1)
    calma = rng.normal(0, 0.01, (1980, 2))           # 33 s de dron quieto
    paneo = calma.copy(); paneo[600:800, 0] += 0.15  # paneo suave y constante
    assert find_jerks(_mo(paneo)) == []
    golpe = calma.copy(); golpe[1080:1090, 0] += [0, 1, 2, 2, 1, -1, -2, -2, -1, 0]   # tirón en el segundo 18
    j = find_jerks(_mo(golpe))
    assert len(j) == 1 and 17.3 < j[0][0] < 18.0 and 18.1 < j[0][1] < 19.0


def test_tramos_alrededor_de_los_golpes():
    from kanu.services.library import jerk_sections, SEGMENT_DEFAULT
    m = {"duration": 33.0, "fps": 59.94}
    s = {"segment": dict(SEGMENT_DEFAULT), "trim_in": 0.0, "trim_out": None}
    secs = jerk_sections(m, s, [(17.9, 19.3), (25.3, 26.4)])
    # se quitan los golpes y lo de en medio sigue, a cámara lenta 2× para llegar a 12 s
    assert secs == [[0.0, 17.9, True], [17.9, 19.3, False], [19.3, 25.3, True, 2.0],
                    [25.3, 26.4, False], [26.4, 33.0, True, 2.0]]
    # a 30p no hay cámara lenta real: los tramos cortos se descartan
    assert jerk_sections(dict(m, fps=29.97), s, [(17.9, 19.3), (25.3, 26.4)]) == [[0.0, 17.9, True], [17.9, 33.0, False]]
    assert jerk_sections(m, s, [(4.0, 5.0), (9.0, 10.0), (14.0, 15.0), (19.0, 20.0), (24.0, 25.0), (29.0, 30.0)]) is None
    largo = jerk_sections({"duration": 40.0, "fps": 59.94}, s, [(14.0, 15.0)])
    assert largo == [[0.0, 14.0, True], [14.0, 15.0, False], [15.0, 40.0, True]]


def test_sin_ralentizar_no_rescata_a_camara_lenta():
    from kanu.services.library import jerk_sections, SEGMENT_DEFAULT
    s = {"segment": dict(SEGMENT_DEFAULT, max_slow=1), "trim_in": 0.0, "trim_out": None}
    assert jerk_sections({"duration": 33.0, "fps": 59.94}, s, [(17.9, 19.3), (25.3, 26.4)]) == \
        [[0.0, 17.9, True], [17.9, 33.0, False]]
