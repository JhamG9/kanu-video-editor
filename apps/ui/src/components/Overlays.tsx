// Avisos flotantes: mensaje breve, detalle al pasar el mouse, tarjeta de la corrección automática
// y barra para retomar trabajo a medias.
import { useEffect, useRef, useState } from "react";
import { useK } from "../store";
import { AUTO_STEPS } from "../lib/constants";
import { esc } from "../lib/format";
import { discardWork, resumeWork } from "../general";
import { hid } from "./Icons";

export function Toast() {
  const t = useK((s) => s.toast);
  return <div id="toast" className={hid(!t.on, "toast")}>{t.msg}</div>;
}

/** Detalle flotante para cualquier elemento con data-tip (sigue al mouse y no se sale de la ventana). */
export function HoverTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    const tip = ref.current!;
    let on: Element | null = null;
    const over = (e: MouseEvent) => {
      const el = (e.target as Element).closest?.("[data-tip]") ?? null;
      if (el === on) return;
      on = el;
      setHtml(el && (el as HTMLElement).dataset.tip ? (el as HTMLElement).dataset.tip! : null);
    };
    const move = (e: MouseEvent) => {
      if (!on) return;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      let x = e.clientX + 14, y = e.clientY + 16;
      if (x + w > innerWidth - 8) x = e.clientX - w - 14;
      if (y + h > innerHeight - 8) y = e.clientY - h - 14;
      tip.style.left = Math.max(8, x) + "px"; tip.style.top = Math.max(8, y) + "px";
    };
    const scroll = () => { on = null; setHtml(null); };
    document.addEventListener("mouseover", over);
    document.addEventListener("mousemove", move);
    document.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mousemove", move);
      document.removeEventListener("scroll", scroll, true);
    };
  }, []);
  return <div id="tip" ref={ref} className={hid(html === null, "hovertip")} dangerouslySetInnerHTML={{ __html: html ?? "" }} />;
}

export function AutoCard() {
  const c = useK((s) => s.autoCard);
  const keys = Object.keys(AUTO_STEPS);
  return (
    <div id="autoCard" className={hid(!c, "auto-card")} role="status" aria-live="polite">
      <div className="ac-top"><span className="ac-spin"></span><b id="acTitle">{c?.title ?? "Corrigiendo…"}</b><span id="acTime" className="ac-time">{c?.time}</span></div>
      <div id="acClip" className="ac-clip">{c?.clip}</div>
      <ol id="acSteps" className="ac-steps">
        {c && keys.map((k, j) => (
          <li key={k} data-k={k} className={j < c.stepsDone ? "done" : j === c.stepsDone ? "now" : ""}>{AUTO_STEPS[k][0]}</li>
        ))}
      </ol>
      <div className="ac-bar"><div id="acBar" style={c ? { width: c.bar.toFixed(1) + "%" } : undefined}></div></div>
      <div id="acNote" className="ac-note">{c?.note}</div>
    </div>
  );
}

export function ResumeBar() {
  const sys = useK((s) => s.sys);
  const b = sys.batch || {}, n = sys.paused_jobs || 0;
  const show = (!!b.interrupted || n > 0) && !sys.hideResume;
  const html = "⏸ Quedó trabajo a medias"
    + (b.interrupted ? `: tanda <b>«${esc(b.title)}»</b> (${b.done} de ${b.total} videos revisados)` : "")
    + (n ? `${b.interrupted ? " ·" : ":"} ${n} ${n > 1 ? "exportaciones pausadas" : "exportación pausada"}` : "")
    + `. <span class="hint">Lo terminado no se repite.</span>`;
  return (
    <div id="resumeBar" className={hid(!show, "resume-bar")}>
      <span id="resumeTxt" dangerouslySetInnerHTML={{ __html: show ? html : "" }}></span><div className="spacer"></div>
      <button id="resumeGo" className="primary small" onClick={resumeWork}>Seguir</button>
      <button id="resumeDrop" className="ghost small" onClick={discardWork}>Descartar</button>
    </div>
  );
}
