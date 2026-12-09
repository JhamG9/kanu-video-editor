// Visor: imagen con el color en vivo (WebGL), cortina antes/después, capas para enderezar y marcar
// manchas, línea de tiempo con cortes y el reproductor.
import { useEffect, useRef } from "react";
import { useK, set, get } from "../store";
import { Renderer } from "../gl/Renderer";
import { views } from "../gl/views";
import { fmt } from "../lib/format";
import type { Cut } from "../lib/api";
import { applyLine, clearSections, clearTrim, cutAt, drawSplit, loadCrops, mergeSection, setMode, setTrimIn, setTrimOut, toggleNoise, toggleSection } from "../editor";
import { loadFrame, playRange, scrubTo, seekTo, step, togglePlay, toggleLoop, toggleMute } from "../player";
import { IcBack5, IcCut, IcFwd5, IcKeys, IcLoop, IcMuted, IcPause, IcPlay, IcSearch, IcSound, IcStart, cx, hid } from "./Icons";
import { SpotLayer } from "./Spots";

/** Lienzo WebGL que se registra en views[name] al montarse. */
function GlCanvas({ id, name }: { id: string; name: "view" | "cropA" | "cropB" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { views[name] = new Renderer(ref.current!); return () => { views[name] = null; }; }, [name]);
  return <canvas id={id} ref={ref}></canvas>;
}

export function Viewer() {
  return (
    <section className="viewer">
      <Stage />
      <div className="toolbar">
        <ViewMode />
        <button id="btnNoise" className="ghost small" onClick={toggleNoise}><IcSearch /> Ruido al 100%</button>
        <div className="spacer"></div>
        <TimeLabel />
      </div>
      <SecBar />
      <Timeline />
      <div className="toolbar sub">
        <Transport />
        <div className="spacer"></div>
        <div className="tool-group"><button id="btnCut" className="ghost small" title="Divide el clip en este punto (tecla C)" onClick={() => cutAt(get().t)}><IcCut /> Cortar aquí</button>
          <CutClear />
          <button id="btnIn" className="ghost small" title="Tecla I" onClick={setTrimIn}>⇤ Entrada</button>
          <button id="btnOut" className="ghost small" title="Tecla O" onClick={setTrimOut}>Salida ⇥</button>
          <button id="btnTrimClear" className="ghost small" onClick={clearTrim}>Quitar recorte</button></div>
        <button id="btnKeys" className="ghost small icon" title="Atajos: Espacio o K reproduce · J / L 5 s · ← → 1 s · Shift+← → 0.1 s · I entrada · O salida · C cortar · B lista"><IcKeys /></button>
      </div>
      <NoisePanel />
    </section>
  );
}

function Stage() {
  const mode = useK((s) => s.mode);
  const split = useK((s) => s.split);
  const loading = useK((s) => s.viewLoading);
  const flash = useK((s) => s.flash);
  const gridOn = useK((s) => s.gridOn);
  const lineMode = useK((s) => s.lineMode);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const onClick = (e: React.MouseEvent) => {
    const s = get();
    if (s.noiseOpen) {                                   // con «Ruido al 100%» el clic elige la zona
      const r = stage.current!.getBoundingClientRect();
      set({ crop: { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } }); loadCrops();
      return;
    }
    // clic en el video: pausa o reanuda (salvo al trazar la línea, marcar manchas o mover la cortina)
    if (s.lineMode || s.spotMode || (e.target as Element).closest("#wipe")) return;
    const willPlay = !s.playing;
    togglePlay();
    set((x) => ({ flash: { text: willPlay ? "▶" : "❚❚", n: x.flash.n + 1 } }));
  };
  return (
    <div className="stage" id="stage" ref={stage} onClick={onClick}>
      <GlCanvas id="view" name="view" />
      <div id="wipe" className={hid(mode !== "split", "wipe")} style={{ left: split * 100 + "%" }}
        onPointerDown={(e) => { drag.current = true; e.stopPropagation(); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const r = stage.current!.getBoundingClientRect();
          set({ split: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) }); drawSplit();
        }}
        onPointerUp={() => (drag.current = false)}><div className="wipe-handle"></div></div>
      <div id="loading" className={hid(!loading, "loading")}>Cargando…</div>
      <div id="playFlash" key={flash.n} className={flash.n ? "play-flash show" : "play-flash"}>{flash.text}</div>
      <CropMark />
      <div id="straightGrid" className={hid(!gridOn, "straight-grid")}></div>
      <SpotLayer />
      <LineLayer on={lineMode} />
      <div className={hid(mode === "after", "tag left")} id="tagBefore">Antes</div>
      <div className={hid(mode === "before", "tag right")} id="tagAfter">Después</div>
    </div>
  );
}

function CropMark() {
  const noiseOpen = useK((s) => s.noiseOpen);
  const crop = useK((s) => s.crop);
  const meta = useK((s) => s.info?.meta);
  let style: React.CSSProperties | undefined;
  if (meta) {
    const w = 960 / meta.width, h = 540 / meta.height;
    const x = Math.min(Math.max(crop.x - w / 2, 0), 1 - w), y = Math.min(Math.max(crop.y - h / 2, 0), 1 - h);
    style = { left: x * 100 + "%", top: y * 100 + "%", width: w * 100 + "%", height: h * 100 + "%" };
  }
  return <div id="cropMark" className={hid(!noiseOpen, "crop-mark")} style={style}></div>;
}

/** Trazar una línea sobre algo que debería estar recto. */
function LineLayer({ on }: { on: boolean }) {
  const layer = useRef<SVGSVGElement>(null);
  const line = useRef<SVGLineElement>(null);
  const start = useRef<[number, number] | null>(null);
  useEffect(() => { line.current!.setAttribute("x2", "-1"); line.current!.setAttribute("x1", "-1"); }, [on]);
  const pt = (e: React.PointerEvent): [number, number] => { const r = layer.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const setL = (k: string, v: number) => line.current!.setAttribute(k, String(v));
  return (
    <svg id="lineLayer" ref={layer} className={hid(!on, "line-layer")}
      onPointerDown={(e) => {
        const p = (start.current = pt(e)); layer.current!.setPointerCapture(e.pointerId);
        setL("x1", p[0]); setL("y1", p[1]); setL("x2", p[0]); setL("y2", p[1]);
      }}
      onPointerMove={(e) => { if (!start.current) return; const [x, y] = pt(e); setL("x2", x); setL("y2", y); }}
      onPointerUp={(e) => {
        if (!start.current) return;
        const [x, y] = pt(e), dx = x - start.current[0], dy = y - start.current[1]; start.current = null;
        if (Math.hypot(dx, dy) < 20) { setL("x2", -1); return; }
        applyLine(dx, dy);
      }}>
      <line id="line" ref={line} x1="-1" y1="0" x2="-1" y2="0" />
    </svg>
  );
}

function ViewMode() {
  const mode = useK((s) => s.mode);
  const b = (m: "after" | "split" | "before", label: string) =>
    <button data-mode={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{label}</button>;
  return <div className="seg" id="viewMode">{b("after", "Después")}{b("split", "Dividido")}{b("before", "Antes")}</div>;
}

function TimeLabel() {
  const t = useK((s) => s.t);
  const d = useK((s) => s.info?.meta.duration);
  return <span className="time" id="timeLabel">{d == null ? "0:00.0 / 0:00.0" : `${fmt(t)} / ${fmt(d)}`}</span>;
}

/** Etiquetas de lo que se hizo en un clip o tramo: estabilización y cámara lenta. */
function CutTags({ cs }: { cs: Cut[] }) {
  const stabLevels = useK((s) => s.stabLevels);
  if (!cs.length) return null;
  const lv = [...new Set(cs.map((c) => c.stab))], sp = Math.max(...cs.map((c) => c.speed));
  const st = lv.length > 1 ? "Estab. por clip" : lv[0] === "off" ? "Sin estab." : `Estab. ${(stabLevels || {})[lv[0]] || lv[0]}`;
  return <><span className={cx("ctag", lv.length === 1 && lv[0] === "off" && "dim")}>{st}</span>
    {sp > 1.001 && <span className="ctag slow">Lento {+sp.toFixed(2)}×</span>}</>;
}

function SecBar() {
  const info = useK((s) => s.info);
  const secs = useK((s) => s.settings?.sections) || [];
  if (!info) return <div className="sec-bar hidden" id="secBar" title="Clic en un tramo: usarlo o descartarlo"></div>;
  const d = info.meta.duration;
  return (
    <div className={hid(!secs.length, "sec-bar")} id="secBar" title="Clic en un tramo: usarlo o descartarlo">
      {secs.map(([a, b, on], i) => {
        const cs = (info.cuts || []).filter((c) => c.section === i + 1), n = cs.length, sp = cs.length ? cs[0].speed : 1;
        // largo con que SALE (ralentizado incluido), no el del original
        const outLen = cs.length ? cs.reduce((x, c) => x + c.len, 0) : b - a;
        const title = (on && sp > 1.001 ? `Sale a cámara lenta ${+sp.toFixed(2)}× (${(b - a).toFixed(1)} s del original → ${outLen.toFixed(1)} s) · ` : "")
          + (on ? "Clic: descartar este tramo" : "Clic: usar este tramo") + " · Clic derecho: unir con el siguiente";
        return (
          <div key={i} className={cx("sec", !on && "off")} title={title}
            style={{ left: (a / d) * 100 + "%", width: `calc(${((b - a) / d) * 100}% - 2px)` }}
            onClick={() => toggleSection(i)} onContextMenu={(e) => { e.preventDefault(); mergeSection(i); }}>
            {on ? <><span className="sec-name">{i + 1} · {outLen.toFixed(1)} s{n > 1 ? ` → ${n} clips` : ""}</span>
              <span className="sec-tags"><CutTags cs={cs} /></span></> : `${i + 1} · descartado`}
          </div>
        );
      })}
    </div>
  );
}

function CutClear() {
  const n = useK((s) => (s.settings?.sections || []).length);
  return <button id="btnCutClear" className={hid(!n, "ghost small")} title="Quita todos los cortes" onClick={clearSections}>Quitar cortes</button>;
}

function Timeline() {
  const info = useK((s) => s.info);
  const s = useK((x) => x.settings);
  const t = useK((x) => x.t);
  const scrubTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const d = info?.meta.duration ?? 1;
  const a = (s?.trim_in || 0) / d, b = (s?.trim_out || d) / d;
  const secs = s?.sections || [];
  return (
    <div className="timeline" id="timeline">
      <div className="trim-zone" id="trimZone" style={info ? { left: a * 100 + "%", width: (b - a) * 100 + "%" } : undefined}></div>
      <div id="segMarks">
        {info && secs.map(([x0], i) => i > 0 && <div key={"c" + i} className="cut-mark" style={{ left: (x0 / d) * 100 + "%" }}></div>)}
        {info && info.segments.map(([x0], i) => {
          const c = (info.cuts || [])[i];
          const show = info.segments.length > 1 || (c && (c.stab !== "off" || c.speed > 1.001));
          return [
            i > 0 && <div key={"m" + i} className="seg-mark" style={{ left: (x0 / d) * 100 + "%" }}></div>,
            <div key={"l" + i} className="seg-label" style={{ left: (x0 / d) * 100 + "%" }}>
              {show && <>{info.segments.length > 1 ? `#${i + 1} ` : ""}{c && !secs.length && <CutTags cs={[c]} />}</>}
            </div>,
          ];
        })}
      </div>
      <input type="range" id="scrub" min="0" max="1000" value={info ? Math.round((t / d) * 1000) : 400}
        onChange={(e) => {
          const nt = (+e.target.value / 1000) * d;
          if (scrubTo(nt)) return;
          clearTimeout(scrubTimer.current);
          scrubTimer.current = setTimeout(() => { loadFrame(); if (get().noiseOpen) loadCrops(); }, 120);
        }} />
    </div>
  );
}

function Transport() {
  const playing = useK((s) => s.playing);
  const loading = useK((s) => s.playerLoading);
  const loop = useK((s) => s.loop);
  const muted = useK((s) => s.muted);
  const unstab = useK((s) => s.unstab);
  return <>
    <div className="transport">
      <button id="tpStart" className="tp" title="Ir al inicio (tecla Inicio)" onClick={() => seekTo(playRange()[0])}><IcStart /></button>
      <button id="tpBack" className="tp" title="Atrás 5 s (J)" onClick={() => step(-5)}><IcBack5 /></button>
      <button id="tpPlay" className={cx("tp-play", playing && "playing")} title="Reproducir / pausar (Espacio o clic en el video)" onClick={togglePlay}>
        {playing ? <IcPause /> : <IcPlay />}
      </button>
      <button id="tpFwd" className="tp" title="Adelante 5 s (L)" onClick={() => step(5)}><IcFwd5 /></button>
      <span className="tp-sep"></span>
      <button id="tpLoop" className={cx("tp toggle", loop && "on")} title="Repetir" onClick={toggleLoop}><IcLoop /></button>
      <button id="tpMute" className={cx("tp toggle", !muted && "on")} title="Sonido" onClick={toggleMute}>{muted ? <IcMuted /> : <IcSound />}</button>
    </div>
    <span id="tpState" className="hint">{loading ? "Preparando reproducción…"
      : playing && unstab ? "Sin estabilizar todavía · preparando la versión estabilizada (~1 min)…" : ""}</span>
  </>;
}

function NoisePanel() {
  const open = useK((s) => s.noiseOpen);
  const label = useK((s) => s.cropBLabel);
  return (
    <div id="noisePanel" className={hid(!open, "noise-panel")}>
      <div className="noise-head">
        <strong>Ruido al 100%</strong>
        <span className="hint">Haz clic en la imagen de arriba para elegir la zona (mejor una zona oscura y lisa)</span>
        <div className="spacer"></div>
        <button id="btnNoiseClose" className="ghost small" onClick={toggleNoise}>Cerrar</button>
      </div>
      <div className="noise-grid">
        <figure><GlCanvas id="cropA" name="cropA" /><figcaption>Original</figcaption></figure>
        <figure><GlCanvas id="cropB" name="cropB" /><figcaption id="cropBLabel">{label}</figcaption></figure>
      </div>
    </div>
  );
}
