// Panel de ajustes del clip abierto, a la derecha. Cada título es una sección plegable con su resumen.
import { useEffect, useRef } from "react";
import { useK, set, get } from "../store";
import { HSL, SLIDERS, ZONES, METHOD_NAME, STAB_ORDER, type SliderDef } from "../lib/constants";
import { hueCss } from "../lib/format";
import {
  autoOne, autoStraighten, canRedo, canUndo, copySettings, flashGrid, histStep, pasteAll, pasteSettings, resetColor,
  resetHsl, setCutStab, setDenoise, setLineMode, setRotate, setSegment, setSlider, setStabilize, stabPreview, toggleApprove,
} from "../editor";
import { ClipMarks } from "./Review";
import { SpotPanel } from "./Spots";
import { IcLine, IcRedo, IcUndo, cx, hid } from "./Icons";

/** Orden de las secciones (para guardar cuáles quedan abiertas). */
const SECTIONS = ["Enderezar", "Manchas del sensor", "Luz", "Color", "Por color", "Por zonas", "Ruido", "Cortes para stock", "Estabilización"];

function togglePanel(k: string) {
  const open = get().panelOpen.includes(k) ? get().panelOpen.filter((x) => x !== k) : [...get().panelOpen, k];
  const ordered = SECTIONS.filter((x) => open.includes(x));
  set({ panelOpen: ordered });
  try { localStorage.setItem("kanu.panel", JSON.stringify(ordered)); } catch { /* */ }
}

function Sec({ k, cls, button, children }: { k: string; cls?: string; button?: React.ReactNode; children: React.ReactNode }) {
  const open = useK((s) => s.panelOpen.includes(k));
  const sum = useK((s) => summary(k, s));
  return (
    <section className={cx("pnl", open && "open")} data-k={k}>
      <h3 className={cx(cls, "pnl-head")} onClick={(e) => { if (!(e.target as Element).closest("button")) togglePanel(k); }}>
        <span className="chev">▸</span>{button ? k + " " : k}<span className="pnl-sum">{sum}</span>{button}
      </h3>
      <div className="pnl-body">{children}</div>
    </section>
  );
}

const nz = (v: unknown) => Math.abs(+(v as number) || 0) > 1e-6;
function summary(k: string, st: ReturnType<typeof get>): string {
  const s = st.settings, info = st.info;
  if (!info || !s) return "";
  switch (k) {
    case "Enderezar": { const r = +s.rotate || 0; return Math.abs(r) > 0.001 ? `${r > 0 ? "+" : ""}${r.toFixed(1)}°` : "derecho"; }
    case "Manchas del sensor": return (s.spots || []).length ? `${s.spots.length} marcada${s.spots.length > 1 ? "s" : ""}` : "ninguna";
    case "Luz": case "Color": {
      const n = SLIDERS[k === "Luz" ? "light" : "color"].filter(([key]) => nz(s[key])).length;
      return n ? `${n} ajuste${n > 1 ? "s" : ""}` : "sin cambios";
    }
    case "Por color": {
      const hs = HSL.filter(([c]) => ["h", "s", "l"].some((p) => nz(s[`hsl_${c}_${p}`]))).map(([, l]) => l.toLowerCase());
      return hs.length ? (hs.length > 2 ? `${hs.length} gamas` : hs.join(" y ")) : "sin cambios";
    }
    case "Por zonas": {
      const zs = ZONES.filter(([z]) => (s[`zone_${z}_sat`] || 0) > 0).map(([, l]) => l.toLowerCase());
      return zs.length ? zs.join(", ") : "sin cambios";
    }
    case "Ruido": return st.denoiseLabels[s.denoise] || s.denoise;
    case "Cortes para stock": { const n = info.segments.length; return `${n} clip${n > 1 ? "s" : ""} de ${info.plan.clip_len.toFixed(1)} s`; }
    case "Estabilización": {
      const cs = (info.cuts || []).map((c) => c.stab);
      return cs.length > 1 && new Set(cs).size > 1 && s.stabilize !== "off" ? "Por corte" : (st.stabLevels || {})[s.stabilize] || s.stabilize;
    }
  }
  return "";
}

/** Texto del valor de un control (y si está cambiado). */
function valOf(key: string, s: Record<string, any>): [string, boolean] {
  const v = s[key] || 0;
  if (key.endsWith("_hue")) return [Math.round(v) + "°", (s[`zone_${key.slice(5, -4)}_sat`] || 0) > 0];
  return [key === "exposure" ? (v > 0 ? "+" : "") + v.toFixed(2) + " EV" : (v > 0 ? "+" : "") + Math.round(v), Math.abs(v) > 1e-6];
}

function Slider({ def: [key, label, min, max, step, cls], track }: { def: SliderDef; track?: string }) {
  const v = useK((s) => s.settings?.[key]);
  // texto y «cambiado» en una sola cadena: un arreglo nuevo en cada lectura haría repintar sin fin
  const raw = useK((s) => (s.settings ? valOf(key, s.settings).join("\u0000") : null));
  const txt = raw === null ? null : (raw.split("\u0000") as [string, string]).map((x, i) => (i ? x === "true" : x)) as [string, boolean];
  return (
    <div className={"sl " + (cls || "")}>
      <div className="sl-top"><span>{label}</span>
        <span className={cx("v", txt?.[1] && "changed")} id={"v_" + key} onClick={() => {
          const r = prompt(label, get().settings![key]);
          if (r === null || isNaN(parseFloat(r))) return;
          setSlider(key, Math.min(max, Math.max(min, parseFloat(r))));
        }}>{txt?.[0]}</span></div>
      <input type="range" id={"s_" + key} min={min} max={max} step={step} value={v ?? 0} style={track ? { background: track } : undefined}
        onChange={(e) => setSlider(key, parseFloat(e.target.value))} onDoubleClick={() => setSlider(key, 0)} />
    </div>
  );
}

const RAINBOW = `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map((h) => hueCss(h)).join(",")})`;

function HslSection() {
  const cur = useK((s) => s.hslCur);
  const mod = useK((s) => HSL.filter(([c]) => s.settings && ["h", "s", "l"].some((p) => nz(s.settings![`hsl_${c}_${p}`]))).map(([c]) => c).join());
  return <>
    <div id="hslSw" className="hsl-sw">
      {HSL.map(([c, label, h]) => (
        <button key={c} className={cx("sw", c === cur && "on", mod.split(",").includes(c) && "mod")} data-c={c} title={label}
          style={{ background: hueCss(h) }} onClick={() => set({ hslCur: c })}></button>
      ))}
    </div>
    <div id="slHsl">
      {HSL.map(([c, label, h]) => (
        <div key={c} className={hid(c !== cur, "hsl-g")} data-c={c}>
          <Slider def={[`hsl_${c}_h`, `Tono · ${label.toLowerCase()}`, -100, 100, 1]}
            track={`linear-gradient(90deg, ${hueCss(h - 30)}, ${hueCss(h)} 50%, ${hueCss(h + 30)})`} />
          <Slider def={[`hsl_${c}_s`, "Saturación", -100, 100, 1]} track={`linear-gradient(90deg, ${hueCss(h, 0, 50)}, ${hueCss(h, 90)})`} />
          <Slider def={[`hsl_${c}_l`, "Luminancia", -100, 100, 1]}
            track={`linear-gradient(90deg, ${hueCss(h, 70, 18)}, ${hueCss(h, 75, 50)} 50%, ${hueCss(h, 80, 82)})`} />
        </div>
      ))}
      <button className="small hsl-reset" title="Pone en cero los ajustes de las 8 gamas" onClick={resetHsl}>Restablecer colores</button>
    </div>
  </>;
}

function ZoneDot({ z }: { z: string }) {
  const sat = useK((s) => s.settings?.[`zone_${z}_sat`] || 0);
  const hue = useK((s) => s.settings?.[`zone_${z}_hue`] || 0);
  return <span className="zone-dot" id={"zd_" + z} style={{ background: sat > 0 ? hueCss(hue, 20 + sat * 0.7) : "transparent" }}></span>;
}

/** Cambio «al soltar» (evento change nativo; el onChange de React avisa en cada movimiento). */
function useNativeChange<T extends HTMLElement>(fn: () => void) {
  const ref = useRef<T>(null);
  const f = useRef(fn); f.current = fn;
  useEffect(() => {
    const el = ref.current!, h = () => f.current();
    el.addEventListener("change", h);
    return () => el.removeEventListener("change", h);
  }, []);
  return ref;
}

function Straighten() {
  const r = useK((s) => +(s.settings?.rotate || 0));
  const lineMode = useK((s) => s.lineMode);
  const a = Math.abs(r) * Math.PI / 180, z = Math.cos(a) + (16 / 9) * Math.sin(a);
  const inp = useNativeChange<HTMLInputElement>(() => flashGrid(false));
  return <>
    <div className="sl">
      <div className="sl-top"><span>Ángulo</span>
        <span className={cx("v", Math.abs(r) > 0.001 && "changed")} id="v_rotate" onClick={() => {
          const v = prompt("Ángulo en grados (positivo = horario)", get().settings!.rotate);
          if (v !== null && !isNaN(parseFloat(v))) setRotate(parseFloat(v));
        }}>{(r > 0 ? "+" : "") + r.toFixed(1) + "°"}</span></div>
      <input type="range" id="s_rotate" ref={inp} min="-15" max="15" step="0.1" value={r}
        onChange={(e) => { flashGrid(true); setRotate(parseFloat(e.target.value)); }} onDoubleClick={() => setRotate(0)} />
    </div>
    <div className="row-btns">
      <button id="btnLine" className={cx("ghost small", lineMode && "on")} title="Traza una línea sobre el horizonte, un edificio o un poste"
        onClick={() => setLineMode(!get().lineMode)}><IcLine /> Trazar línea recta</button>
      <button id="btnRotM" className="ghost small" title="Girar 0.1° antihorario" onClick={() => setRotate((+get().settings!.rotate || 0) - 0.1)}>↶ 0.1°</button>
      <button id="btnRotP" className="ghost small" title="Girar 0.1° horario" onClick={() => setRotate((+get().settings!.rotate || 0) + 0.1)}>0.1° ↷</button>
      <button id="btnRot0" className="ghost small" onClick={() => setRotate(0)}>0°</button>
    </div>
    <div id="rotInfo" className="hint">{Math.abs(r) > 0.001 ? `Recorta ${((1 - 1 / z) * 100).toFixed(1)} % por lado para no dejar bordes.` : ""}</div>
  </>;
}

function Noise() {
  const s = useK((x) => x.settings);
  const labels = useK((x) => x.denoiseLabels);
  const preview = useK((x) => x.info?.denoise_preview);
  const a = s?.auto;
  return <>
    <div className="field">
      <select id="denoise" value={s?.denoise ?? ""} onChange={(e) => setDenoise(e.target.value)}>
        {Object.entries(labels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <span id="noiseMeasure" className="hint">{a ? `medido: ${a.noise} (${labels[a.noise_level]})` : ""}</span>
    </div>
    <div id="dnPreview" className="hint">{preview === null || preview === undefined ? "" : preview
      ? "✓ El visor y la reproducción muestran la reducción de ruido."
      : "Preparando la vista con reducción de ruido… (unos segundos por cada segundo de video)"}</div>
  </>;
}

function Segments() {
  const seg = useK((s) => s.settings?.segment);
  const info = useK((s) => s.info);
  const minR = useNativeChange<HTMLInputElement>(() => changed());
  const maxR = useNativeChange<HTMLInputElement>(() => changed());
  const onR = useRef<HTMLInputElement>(null), slowR = useRef<HTMLSelectElement>(null);
  const changed = () => setSegment({ enabled: onR.current!.checked, min: minR.current!.value, max: maxR.current!.value, max_slow: slowR.current!.value });
  // como la interfaz anterior: los campos muestran lo guardado cada vez que llega el clip
  useEffect(() => {
    if (!seg) return;
    minR.current!.value = String(seg.min); maxR.current!.value = String(seg.max);
  }, [seg, info, minR, maxR]);
  return <>
    <label className="check"><input type="checkbox" id="segOn" ref={onR} checked={!!seg?.enabled} onChange={changed} /> Sacar el máximo de clips</label>
    <div className="field">
      <span>Duración</span>
      <input type="number" id="segMin" ref={minR} min="5" max="60" step="1" /> a
      <input type="number" id="segMax" ref={maxR} min="5" max="60" step="1" /> s
    </div>
    <div className="field">
      <span>Ralentizar</span>
      <select id="segSlow" ref={slowR} value={seg ? String(seg.max_slow) : "1"} onChange={changed}>
        <option value="1">Nunca</option>
        <option value="1.2">Hasta 1.2× (sale a 50p)</option>
        <option value="2">Hasta 2× (sale a 29.97p)</option>
      </select>
    </div>
    <SegInfo />
  </>;
}

function SegInfo() {
  const info = useK((s) => s.info);
  const s = useK((x) => x.settings);
  let html = "";
  if (info && s) {
    const n = info.segments.length, p = info.plan;
    if ((s.sections || []).length) {
      const secs = s.sections, cuts = info.cuts || [];
      html = `Salen <b>${n} clip${n === 1 ? "" : "s"}</b> de ${secs.length} tramos:`;
      secs.forEach(([, , on], i) => {
        const cs = cuts.filter((c) => c.section === i + 1);
        html += `<br>${i + 1}. ` + (!on ? "descartado" : !cs.length ? "muy corto (menos de 0.5 s)"
          : `${cs.length} × ${cs[0].len.toFixed(1)} s${cs[0].speed > 1.001 ? ` a ${cs[0].speed.toFixed(2)}× (${cs[0].fps}p)` : ""}`
            + (s.segment.enabled && cs[0].len < s.segment.min - 0.05 ? ` <span class="warn">corto</span>` : ""));
      });
    } else {
      html = `Salen <b>${n} clip${n > 1 ? "s" : ""}</b> de <b>${p.clip_len.toFixed(1)} s</b>`;
      html += p.speed > 1.001 ? ` · ralentizado <b>${p.speed.toFixed(2)}×</b> → ${p.fps}p` : ` · velocidad normal (${p.fps}p)`;
      if (p.short) html += `<br><span class="warn">Más corto que ${s.segment.min} s aun ralentizando.</span>`;
    }
  }
  return <div id="segInfo" className="seg-info" dangerouslySetInnerHTML={{ __html: html }}></div>;
}

function Stabilization() {
  const s = useK((x) => x.settings);
  const info = useK((x) => x.info);
  const available = useK((x) => x.stabAvailable);
  const levels = useK((x) => x.stabLevels);
  const methods = useK((x) => x.stabMethods);
  const lvR = useRef<HTMLSelectElement>(null), mR = useRef<HTMLSelectElement>(null);
  const st = info?.stab || ({} as Record<string, any>), cuts = info?.cuts || [];
  let text = "", showBtn = false, bar: number | null = null;
  if (s && info) {
    if (!available) text = "Gyroflow no está instalado.";
    else if (s.stabilize === "off") {
      const m = ((s.auto || {}).stats || {}).cuts;
      text = m && m.length > 1 ? `Sin estabilizar: ✦ Auto midió los ${m.length} clips y ninguno vibra lo suficiente para necesitarla.`
        : s.auto ? "Sin estabilizar: ✦ Auto midió el clip y no vibra lo suficiente para necesitarla." : "Sin estabilizar.";
    } else if (st.running) {
      bar = Math.round((st.progress || 0) * 100);
      text = `Procesando: ${st.stage || "…"} ${bar}%`;
    } else {
      showBtn = true;
      text = st.error ? "Error: " + st.error.split("\n").pop()
        : st.method_used ? `✓ Lista (${METHOD_NAME[st.method_used]}). El visor muestra la versión estabilizada.`
        : st.proxy_stab ? "✓ Al reproducir se ve estabilizada. Con el video en pausa se muestra el original."
        : "Se estabilizará al exportar. Para verla antes, usa Comparar (~1 min).";
    }
  }
  const perCut = !!s && !!available && s.stabilize !== "off" && cuts.length >= 2;
  const changed = () => setStabilize(lvR.current!.value, mR.current!.value);
  return <>
    <div className="field"><span>Nivel</span>
      <select id="stabLevel" ref={lvR} value={s?.stabilize ?? ""} onChange={changed}>
        {Object.entries(levels || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
    <div className="field"><span>Método</span>
      <select id="stabMethod" ref={mR} value={s?.stab_method ?? ""} onChange={changed}>
        {Object.entries(methods || {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
    <div id="stabInfo" className="hint">{text}</div>
    <div id="cutStab" className={hid(!perCut, "seg-info")}>
      {perCut && <><b>Por corte</b>
        {cuts.map((c, i) => (
          <div key={i} className="field"><span>Corte {i + 1} <span className="hint">{c.len.toFixed(1)} s</span></span>
            <select key={c.stab} data-i={i} defaultValue={c.stab} onChange={(e) => setCutStab(i, e.target.value)}>
              {STAB_ORDER.map((k) => <option key={k} value={k}>{levels[k]}</option>)}</select></div>
        ))}</>}
    </div>
    <button id="btnStabPreview" className={hid(!showBtn, "ghost small")} onClick={stabPreview}>▶ Comparar antes / después</button>
    <div id="stabBar" className={hid(bar === null, "job-bar")}><div style={bar !== null ? { width: bar + "%" } : undefined}></div></div>
  </>;
}

function AutoWhy() {
  const a = useK((s) => s.settings?.auto);
  const open = useK((s) => s.whyOpen);
  const why: string[] = (a && a.why) || [];
  return (
    <div id="autoWhy" className={hid(!why.length, "why")}>
      {!!why.length && (
        <details open={open} onToggle={(e) => {
          const o = (e.target as HTMLDetailsElement).open;
          if (o !== get().whyOpen) set({ whyOpen: o });
          try { localStorage.setItem("kanu.whyOpen", o ? "1" : ""); } catch { /* */ }
        }}>
          <summary><b>✦ Corrección automática</b> <span className="hint">· {why.length} cambio{why.length > 1 ? "s" : ""}</span></summary>
          <ul>{why.map((w, i) => <li key={i} dangerouslySetInnerHTML={{ __html: w }}></li>)}</ul>
        </details>
      )}
    </div>
  );
}

export function Panel() {
  const name = useK((s) => s.info?.name);
  const none = useK((s) => s.ready && !s.clips.length);
  const status = useK((s) => s.settings?.status);
  useK((s) => s.histVer);                       // deshacer / rehacer se repintan con el historial
  const cur = useK((s) => s.cur);
  const busy = useK((s) => s.panelBusy);
  const autoBusy = useK((s) => s.autoBusy);
  const rotBusy = useK((s) => s.rotBusy);
  const clipboard = useK((s) => s.clipboard);
  const approved = status === "aprobado";
  void cur;
  return (
    <aside className={cx("panel", busy && "busy")} id="panel">
      <div className="clip-title"><span id="clipName" title={name}>{name ?? (none ? "Sin videos todavía" : "—")}</span>
        <div className="spacer"></div>
        <button id="btnUndo" className="ghost small icon" title="Deshacer (⌘Z / Ctrl+Z)" disabled={!canUndo()} onClick={() => histStep(-1)}><IcUndo /></button>
        <button id="btnRedo" className="ghost small icon" title="Rehacer (⇧⌘Z / Ctrl+Y)" disabled={!canRedo()} onClick={() => histStep(1)}><IcRedo /></button>
      </div>
      <ClipMarks />
      <div className="row-btns">
        <button id="btnAuto" className="accent" disabled={autoBusy} onClick={autoOne}>{autoBusy ? "Analizando…" : "✦ Auto"}</button>
        <button id="btnReset" className="ghost" onClick={resetColor}>Restablecer</button>
        <button id="btnApprove" className={cx("ghost", approved && "on")} onClick={toggleApprove}
          title={approved ? "Clic para quitar la aprobación (vuelve a como estaba)" : "Marcar el clip como listo: «Corregir todo» no lo toca"}>
          {approved ? "✓ Aprobado" : "✓ Aprobar"}</button>
      </div>
      <div className="row-btns">
        <button id="btnCopy" className="ghost small" onClick={copySettings}>Copiar ajustes</button>
        <button id="btnPaste" className="ghost small" disabled={!clipboard} onClick={pasteSettings}>Pegar</button>
        <button id="btnPasteAll" className="ghost small" onClick={pasteAll}>Aplicar a todos</button>
      </div>
      <AutoWhy />

      <Sec k="Enderezar" cls="h3-row" button={
        <button id="btnRotAuto" className="accent small" title="Claude mide la inclinación con las líneas de la imagen" disabled={rotBusy}
          onClick={autoStraighten}>{rotBusy ? "Midiendo…" : "✦ Auto"}</button>}>
        <Straighten />
      </Sec>
      <Sec k="Manchas del sensor"><SpotPanel /></Sec>
      <Sec k="Luz"><div id="slLight">{SLIDERS.light.map((d) => <Slider key={d[0]} def={d} />)}</div></Sec>
      <Sec k="Color"><div id="slColor">{SLIDERS.color.map((d) => <Slider key={d[0]} def={d} />)}</div></Sec>
      <Sec k="Por color"><HslSection /></Sec>
      <Sec k="Por zonas">
        <div id="slZones">
          {ZONES.map(([z, label]) => (
            <div key={z} className="zone"><div className="zone-h"><ZoneDot z={z} />{label}</div>
              <Slider def={[`zone_${z}_hue`, "Tono", 0, 360, 1]} track={RAINBOW} />
              <Slider def={[`zone_${z}_sat`, "Cantidad", 0, 100, 1]} />
            </div>
          ))}
        </div>
      </Sec>
      <Sec k="Ruido"><Noise /></Sec>
      <Sec k="Cortes para stock"><Segments /></Sec>
      <Sec k="Estabilización"><Stabilization /></Sec>
    </aside>
  );
}

