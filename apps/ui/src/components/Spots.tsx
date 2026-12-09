// Manchas del sensor: capa sobre el visor para poner, mover y agrandar círculos, y su lista en el panel.
import { useRef } from "react";
import { useK, set, get } from "../store";
import { deleteSpot, draftOf, setSpotMode, startSpots } from "../editor";
import { hid } from "./Icons";

const spotPct = (sp: { a: number }) => Math.round(sp.a * 100);

export function SpotLayer() {
  const spotMode = useK((s) => s.spotMode);
  const draft = useK((s) => s.spotDraft);
  const spots = useK((s) => s.settings?.spots);
  const meta = useK((s) => s.info?.meta);
  const L = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; resize: boolean; dx: number; dy: number } | null>(null);
  const list = spotMode ? draft : (spots || []).map((sp) => ({ ...sp, state: "ok" }));
  const toSrc = (e: React.PointerEvent): [number, number] => {
    const b = L.current!.getBoundingClientRect(), m = get().info!.meta;
    return [(e.clientX - b.left) / b.width * m.width, (e.clientY - b.top) / b.height * m.height];
  };
  return (
    <svg id="spotLayer" ref={L} className={hid(!spotMode, "spot-layer")} preserveAspectRatio="none"
      viewBox={meta ? `0 0 ${meta.width} ${meta.height}` : undefined}
      onPointerDown={(e) => {
        if (get().spotBusy) return;
        const [x, y] = toSrc(e), t = e.target as SVGElement;
        if (t.dataset.i != null || t.dataset.h != null) {
          const i = +(t.dataset.i ?? t.dataset.h!), sp = get().spotDraft[i];
          drag.current = { i, resize: t.dataset.h != null, dx: x - sp.x, dy: y - sp.y };
          L.current!.setPointerCapture(e.pointerId);
        } else {                                    // clic en vacío: un círculo nuevo, sin medir todavía
          set((s) => ({ spotDraft: [...s.spotDraft, { x, y, r: 48 * s.info!.meta.width / 3840, a: 0, s: 0, state: "pending" }] }));
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d) return;
        const [x, y] = toSrc(e);
        set((s) => ({ spotDraft: s.spotDraft.map((sp, j) => j !== d.i ? sp
          : d.resize ? { ...sp, r: Math.max(8, Math.hypot(x - sp.x, y - sp.y)), state: "pending" }
          : { ...sp, x: x - d.dx, y: y - d.dy, state: "pending" }) }));
      }}
      onPointerUp={() => { drag.current = null; }}>
      {meta && list.map((sp, i) => [
        <circle key={"s" + i} className={`spot ${sp.state}`} data-i={i} cx={sp.x} cy={sp.y} r={sp.r} />,
        <circle key={"h" + i} className="handle" data-h={i} cx={sp.x + sp.r} cy={sp.y} r={Math.max(9, meta.width / 300)} />,
      ])}
    </svg>
  );
}

export function SpotPanel() {
  const spotMode = useK((s) => s.spotMode);
  const draft = useK((s) => s.spotDraft);
  const busy = useK((s) => s.spotBusy);
  const spots = useK((s) => s.settings?.spots) || [];
  const clean: { running?: boolean; error?: string | null; ready?: boolean } = useK((s) => s.info?.stab?.clean) || {};
  const list = spotMode ? draft : spots.map((sp) => ({ ...sp, state: "ok" }));
  const label = (sp: any) => sp.state === "ok" ? `oscurecía ${spotPct(sp)} %` : sp.state === "busy" ? "midiendo…"
    : sp.state === "error" ? "no encontré mancha: ajústalo" : "por medir";
  const changed = spotMode && JSON.stringify(draft.map(({ x, y, r, state }) => [x, y, r, state]))
    !== JSON.stringify(draftOf().map(({ x, y, r, state }) => [x, y, r, state]));
  const n = spotMode ? draft.filter((s) => s.state !== "ok").length : 0;
  const info = spotMode
    ? (draft.length ? "Mueve cada círculo arrastrándolo y agrándalo con su punto. Cuando todo esté cuadrado, pulsa Empezar."
      : "Haz clic sobre cada mancha para poner un círculo encima.")
    : !spots.length ? "Para el polvo del sensor: un punto difuso que está en el mismo lugar en todo el video."
    : clean.running ? "Quitando las manchas del video… (~1 min)"
    : clean.error ? "Error: " + clean.error.split("\n").pop()
    : clean.ready ? "✓ El visor y la exportación ya van sin manchas." : "Se quitarán al exportar.";
  return <>
    <button id="btnSpot" className={hid(spotMode, "ghost")} title="Pon círculos sobre las manchas de polvo y luego pulsa Empezar"
      onClick={() => setSpotMode(true)}>◎ Marcar manchas</button>
    <div id="spotActions" className={hid(!spotMode, "row-btns")}>
      <button id="btnSpotGo" className="primary" disabled={!!busy || !changed} onClick={startSpots}>
        {busy ? busy : n ? `▶ Empezar (${n})` : "▶ Empezar"}</button>
      <button id="btnSpotCancel" className="ghost" disabled={!!busy} onClick={() => setSpotMode(false)}>Cancelar</button>
    </div>
    <div id="spotList" className="spot-list">
      {list.map((sp, i) => (
        <div key={i} className={`spot-item ${sp.state}`}><span>◎ Mancha {i + 1} · {label(sp)}</span>
          {!busy && <span className="x" data-del={i} title="Quitar" onClick={() => deleteSpot(i)}>✕</span>}</div>
      ))}
    </div>
    <div id="spotInfo" className="hint">{info}</div>
  </>;
}
