import { useK, set, get } from "../store";
import { autoAll } from "../editor";
import { openExport, openSettings, showEditor, showHome } from "../general";
import { openBatch, showProgress } from "../batch";
import { IcGear, IcHome, IcSide, IcUpload, cx, hid } from "./Icons";

export function setSide(mini: boolean) {
  set({ sideMini: mini });
  try { localStorage.setItem("kanu.sideMini", mini ? "1" : ""); } catch { /* */ }
  // el visor se adapta al nuevo ancho cuando termina la animación
  setTimeout(() => window.dispatchEvent(new Event("resize")), 230);
}

export function Header() {
  const pill = useK((s) => s.pill);
  const jobsPending = useK((s) => s.jobsPending);
  const autoAllTxt = useK((s) => s.autoAll);
  return (
    <header>
      <div className="brand" id="brand" title="Acerca de Kanu" onClick={() => set({ aboutOpen: true })}>
        <img src="/static/icon.png?v=6" alt="" /><span>Kanu</span>
      </div>
      <button id="btnHome" className="ghost small home-btn" title="Inicio" onClick={() => (get().atHome ? showEditor() : showHome())}>
        <IcHome /> Inicio
      </button>
      <button id="btnSide" className="ghost small side-btn icon" title="Achicar o agrandar la lista de videos (tecla B)"
        onClick={() => setSide(!get().sideMini)}><IcSide /></button>
      <div className="hdr-actions">
        <button id="batchPill" className={hid(!pill.on, cx("batch-pill", pill.done && "done"))} title="Ver el avance de la tanda"
          onClick={() => { showProgress(true); set({ batchOpen: true }); }}>
          <img src="/static/icon.png?v=6" alt="" /><span id="batchPillTxt">{pill.text}</span>
        </button>
        <button id="btnBatch" className="primary" title="Sube videos nuevos y Kanu los deja listos para stock" onClick={openBatch}>
          <IcUpload /> Subir
        </button>
        <button id="btnAutoAll" className="ghost" title="Corrige automáticamente los clips que no ajustaste a mano ni aprobaste"
          disabled={autoAllTxt !== null} onClick={autoAll}>{autoAllTxt || "✦ Corregir todo"}</button>
        <button id="btnJobs" className="ghost" onClick={() => set((s) => ({ jobsOpen: !s.jobsOpen }))}>
          Cola <span id="jobsBadge" className={hid(!jobsPending, "badge")}>{jobsPending}</span>
        </button>
        <button id="btnExport" className="accent" onClick={openExport}>Exportar…</button>
        <button id="btnSettings" className="ghost icon" title="Ajustes: mi estilo de color" onClick={openSettings}><IcGear /></button>
      </div>
    </header>
  );
}
