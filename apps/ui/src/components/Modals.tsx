// Ventanas: subir una tanda, ajustes, acerca de, exportar, comparar la estabilización y la cola.
import { useEffect, useRef, useState } from "react";
import { useK, set, get } from "../store";
import { api } from "../lib/api";
import { esc, fmtSize, folderName, shortPath } from "../lib/format";
import {
  chooseExportDir, chooseWorkDir, cleanCache, deletePair, exportGo, freeSpace, learnStyle, openExports, resetExportDir,
  resetWorkDir, styleConfig, uploadStyle, wipeStyle,
} from "../general";
import { addBatchFiles, closeBatch, hidePill, removeBatchFile, runBatch, showProgress } from "../batch";
import { closeCompare } from "../editor";
import { cx, hid } from "./Icons";

/** Zona para soltar archivos (clase «over» mientras se arrastra encima). */
function DropZone({ id, cls, dest, accept, multiple = true, onFiles, children }: {
  id?: string; cls: string; dest?: string; accept: string; multiple?: boolean; onFiles: (f: FileList) => void; children: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  return (
    <label id={id} className={cx(cls, over && "over")} data-dest={dest}
      onDragOver={(e) => { e.preventDefault(); if (dest) e.stopPropagation(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); if (dest) e.stopPropagation(); setOver(false); onFiles(e.dataTransfer.files); }}>
      <input type="file" id={id ? "batchFiles" : undefined} multiple={multiple} accept={accept} hidden
        onChange={(e) => { onFiles(e.target.files!); e.target.value = ""; }} />
      {children}
    </label>
  );
}

// ---------------------------------------------------------------- subir videos
export function BatchModal() {
  const s = useK();
  const p = s.progress, done = !!p?.done, err = !!p?.error;
  const total = s.batchFiles.reduce((n, x) => n + x.file.size, 0);
  const sp = s.batchSpace;
  return (
    <div id="batchModal" className={hid(!s.batchOpen, "modal")}>
      <div className="modal-box batch-box">
        <div className="modal-foot top"><h2>Subir videos</h2><div className="spacer"></div><span id="batchState" className="hint">{s.batchStateText}</span></div>

        <div id="batchProgress" className={hid(!s.progressShown, cx("batch-progress", done && "done", err && "err"))}>
          <img src="/static/icon.png?v=6" alt="" className="bp-icon" />
          <div className="bp-title" id="bpTitle">{p ? p.title : "Subiendo videos…"}</div>
          <div className="bp-stage hint" id="bpStage">{p?.stage}</div>
          <div className="bp-bar"><div id="bpBar" style={p ? { width: Math.round(p.frac * 100) + "%" } : undefined}></div></div>
          <div className="bp-detail hint" id="bpDetail">{p?.detail}</div>
          <div className={hid(!err, "bp-error")} id="bpError">{p?.error || ""}</div>
          <div className="bp-actions">
            <button id="bpHide" className={hid(done || err, "ghost")} onClick={() => set({ batchOpen: false })}>Seguir trabajando mientras tanto</button>
            <button id="bpDone" className={hid(!done, "primary")} onClick={() => { set({ batchOpen: false }); showProgress(false); hidePill(); }}>Ver resultados</button>
            <button id="bpBack" className={hid(!err, "ghost")} onClick={() => { showProgress(false); hidePill(); }}>Volver</button>
          </div>
        </div>
        <div id="batchForm" className={s.progressShown ? "hidden" : undefined}>
          <DropZone id="dropZone" cls="drop-zone" accept="video/*,.mp4,.mov,.mxf,.m4v" onFiles={addBatchFiles}>
            <div className="dz-icon">⇪</div>
            <div><b>Arrastra aquí tus videos</b> o haz clic para elegirlos</div>
            <div className="hint">Se copian a Videos/ · los originales nunca se modifican</div>
          </DropZone>
          <div id="batchList" className="batch-list">
            {s.batchFiles.map((it, i) => (
              <div key={i} className={"bf" + (it.status === "listo" || it.status === "ya estaba" ? " done" : "") + (it.status.startsWith("error") ? " err" : "")}>
                <span>{it.name}</span><span className="hint">{fmtSize(it.file.size)}</span>
                <span>{it.status && it.status !== "subiendo" ? it.status : <div className="bar"><div style={{ width: Math.round(it.prog * 100) + "%" }}></div></div>}</span>
                <span className="x" title="Quitar" onClick={() => removeBatchFile(i)}>{s.batchBusy ? "" : "✕"}</span>
              </div>
            ))}
          </div>
          <div id="batchSpace" className={hid(!sp, cx("space-line", sp && !sp.ok && "bad"))}
            dangerouslySetInnerHTML={{ __html: sp ? `Espacio: <b>${fmtSize(sp.free)} libres</b> · la tanda necesita ~${fmtSize(sp.need)}`
              + ` <span class="hint">(videos ${fmtSize(sp.videos)} + temporales ~${fmtSize(sp.peak)}${sp.same_disk ? "" : " en la carpeta de trabajo"} + finales ~${fmtSize(sp.finals)} + reserva ${fmtSize(sp.margin)})</span>`
              + (sp.ok ? "" : `<br><span class="warn">No alcanza.</span> Libera espacio o elige en Ajustes una carpeta de trabajo en un disco externo.
      Si sigues, Kanu procesa lo que pueda y espera cuando falte espacio.`) : "" }}></div>

          <div className="batch-grid">
            <div>
              <h3>Nombre de la tanda</h3>
              <input type="text" id="batchTitle" placeholder="Ej.: Monserrate con neblina" value={s.batchTitle} onChange={(e) => set({ batchTitle: e.target.value })} />
              <h3>Opciones</h3>
              <div id="batchOpts" className="batch-opts">
                {Object.entries(s.batchOptions).map(([k, label]) => {
                  const on = s.batchChecked.includes(k);
                  return <label key={k} className={cx("opt-chip", on && "on")}><input type="checkbox" value={k} checked={on}
                    onChange={(e) => set((x) => ({ batchChecked: e.target.checked ? [...x.batchChecked, k] : x.batchChecked.filter((y) => y !== k) }))} />{label}</label>;
                })}
              </div>
              <div className="field"><span>Clips de</span>
                <input type="number" id="batchMin" min="5" max="60" value={s.batchMin} onChange={(e) => set({ batchMin: e.target.value })} /> a
                <input type="number" id="batchMax" min="5" max="60" value={s.batchMax} onChange={(e) => set({ batchMax: e.target.value })} /> s</div>
            </div>
            <div>
              <h3>Nota para Claude <span className="hint">(opcional)</span></h3>
              <textarea id="batchNote" rows={6} value={s.batchNote} onChange={(e) => set({ batchNote: e.target.value })}
                placeholder="Lo que no cabe en las opciones. Ej.: el tercero tiene un golpe en el segundo 8 · la neblina era así, no la limpies · prioriza el C0412"></textarea>
              <p className="hint">Kanu aplica las opciones solo. La nota queda guardada con la tanda y aparece en la corrección de cada clip; Claude la lee cuando revisa o rehace la tanda.</p>
            </div>
          </div>

          <div className="modal-foot">
            <span id="batchSummary" className="hint">{s.batchFiles.length ? `${s.batchFiles.length} video${s.batchFiles.length > 1 ? "s" : ""} · ${fmtSize(total)}` : ""}</span>
            <div className="spacer"></div>
            <button id="batchCancel" className="ghost" onClick={closeBatch}>Cerrar</button>
            <button id="batchUpload" className="ghost" disabled={s.batchBusy || !s.batchFiles.length} onClick={() => runBatch(false)}>Solo subir</button>
            <button id="batchGo" className="primary" disabled={s.batchBusy || !s.batchFiles.length} onClick={() => runBatch(true)}>Subir y procesar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- ajustes
function StylePairs({ d }: { d: any }) {
  if (!d) return <div id="setPairs" className="set-pairs"></div>;
  return (
    <div id="setPairs" className="set-pairs">
      {!d.pairs.length && <div className="hint">Todavía no hay pares.</div>}
      {d.pairs.map((p: any) => (
        <div key={p.name} className="pair"><span>{p.name}</span><span className={p.original ? "yes" : "no"}>{p.original ? "✓ original" : "— sin original"}</span>
          <span className={p.editado ? "yes" : "no"}>{p.editado ? "✓ editado" : "— editado"}</span>
          {p.error ? <span className="bad" title={p.error.replace(/"/g, "'")}>no se pudo leer</span>
            : !p.editado ? <span className="no">falta el editado</span>
            : p.learned ? <span className="yes">✓ aprendido</span> : <span className="no">listo para aprender{p.original ? "" : " (solo final)"}</span>}
          <span className="x" title="Quitar este par" onClick={() => deletePair(p.name)}>✕</span></div>
      ))}
    </div>
  );
}

export function SettingsModal() {
  const open = useK((s) => s.settingsOpen);
  const d = useK((s) => s.style);
  const work = useK((s) => s.workDir);
  const ex = useK((s) => s.exportDir);
  const upload = useK((s) => s.setUpload);
  const st = d?.state || {};
  const complete = d ? d.pairs.filter((p: any) => p.editado).length + (d.config.kanu ? d.kanu_clips.length : 0) : 0;
  const learnTxt = !d ? "" : st.running ? `Aprendiendo ${st.done + 1} de ${st.total} · ${st.stage} (unos 20 s por video)`
    : st.error ? "Error: " + st.error
    : d.learned ? `Aprendido de ${d.learned} ejemplo${d.learned > 1 ? "s" : ""}${d.kanu_learned ? ` (${d.kanu_learned} de tus ajustes en Kanu)` : ""} · ${d.date}${complete > d.learned ? ` · hay ${complete - d.learned} par(es) nuevos: vuelve a aprender` : ""}`
    : complete ? `${complete} ejemplo${complete > 1 ? "s" : ""} listo${complete > 1 ? "s" : ""}. Pulsa Aprender.` : "Sube videos editados o ajusta clips a mano en Kanu.";
  const dirHtml = (p?: string) => (p ? `<span dir="ltr">${esc(shortPath(p))}</span>` : "");
  return (
    <div id="settingsModal" className={hid(!open, "modal")}>
      <div className="modal-box settings-box">
        <div className="modal-foot top"><h2>Ajustes</h2><div className="spacer"></div><button id="setClose" className="ghost small" onClick={() => set({ settingsOpen: false })}>Cerrar</button></div>

        <section className="set-sec">
          <h3>Carpeta de trabajo</h3>
          <p className="hint">Aquí van los temporales grandes de la estabilización (un clip de dron puede ocupar más de 10 GB
            mientras se procesa; se borran solos al terminar). Para tandas grandes conviene un disco externo con
            mucho espacio libre. Se aplica al reiniciar Kanu.</p>
          <div className="set-exdir">
            <div className="exdir-path" id="setWorkDir" title={work ? work.chosen || work.path : ""} dangerouslySetInnerHTML={{ __html: dirHtml(work && (work.chosen || work.path)) }}></div>
            <button id="setWorkChoose" className="primary small" onClick={chooseWorkDir}>Cambiar…</button>
            <button id="setWorkFree" className="ghost small" onClick={freeSpace}>Liberar espacio</button>
            <button id="setWorkReset" className={hid(!work?.chosen, "ghost small")} onClick={resetWorkDir}>Usar la predeterminada</button>
          </div>
          <div id="setWorkNote" className="hint">{work ? (work.restart ? "Reinicia Kanu para empezar a usarla. " : "")
            + (work.missing ? "⚠ No está conectada: se usa la predeterminada. " : "") + `${fmtSize(work.free)} libres.` : ""}</div>
        </section>

        <section className="set-sec">
          <h3>Carpeta de exportación</h3>
          <p className="hint">Aquí quedan los videos finales listos para subir al banco de stock (al exportar con
            «Versión final para subir» y al terminar una tanda).</p>
          <div className="set-exdir">
            <div className="exdir-path" id="setExDir" title={ex?.path || ""} dangerouslySetInnerHTML={{ __html: dirHtml(ex?.path) }}></div>
            <button id="setExChoose" className="primary small" onClick={chooseExportDir}>Cambiar…</button>
            <button id="setExOpen" className="ghost small" onClick={openExports}>Abrir</button>
            <button id="setExReset" className={hid(!ex?.custom, "ghost small")} onClick={resetExportDir}>Usar la predeterminada</button>
          </div>
        </section>

        <section className="set-sec">
          <h3>Mi estilo de color</h3>
          <p className="hint">Lo que mejor enseña tu estilo es <b>el original junto a tu versión editada</b> (mismo nombre):
            Kanu ve exactamente qué cambiaste. Si solo tienes los editados, súbelos igual: Kanu toma lo que se repite
            en todos (negros, contraste, saturación). Y cada clip que ajustas a mano aquí en Kanu también cuenta.</p>
          <div className="set-drops">
            <DropZone cls="drop-zone small" dest="estilo_original" accept="video/*,.mp4,.mov,.mxf,.m4v" onFiles={(f) => uploadStyle(f, "estilo_original")}>
              <div className="dz-icon">⇪</div><b>Originales</b><span className="hint">sin editar, como salen de la cámara</span></DropZone>
            <DropZone cls="drop-zone small" dest="estilo_editado" accept="video/*,.mp4,.mov,.mxf,.m4v" onFiles={(f) => uploadStyle(f, "estilo_editado")}>
              <div className="dz-icon">⇪</div><b>Editados por ti</b><span className="hint">tu versión final, mismo nombre</span></DropZone>
          </div>
          <div id="setUpload" className="hint">{upload}</div>
          <StylePairs d={d} />
          <div className="set-learn">
            <button id="setLearn" className="primary" disabled={!d || st.running || !complete} onClick={learnStyle}>{d?.learned ? "✦ Volver a aprender" : "✦ Aprender mi estilo"}</button>
            <div className="set-learn-info"><div id="setLearnTxt" className="hint">{learnTxt}</div>
              <div className={hid(!st.running, "bp-bar")} id="setLearnBar"><div style={d ? { width: Math.round(100 * st.done / Math.max(1, st.total)) + "%" } : undefined}></div></div></div>
          </div>
          <div className="set-kanu">
            <label className="switch"><input type="checkbox" id="setKanu" checked={!!d?.config.kanu} onChange={(e) => styleConfig({ kanu: e.target.checked })} /><span></span>Aprender también de mis ajustes en Kanu</label>
            <div id="setKanuTxt" className="hint">{!d ? "" : d.kanu_clips.length
              ? `${d.kanu_clips.length} clip${d.kanu_clips.length > 1 ? "s" : ""} ajustado${d.kanu_clips.length > 1 ? "s" : ""} a mano: ${d.kanu_clips.map((n: string) => n.replace(/\.[^.]+$/, "")).join(", ")}`
              : "Todavía no ajustaste clips a mano."}</div>
          </div>
          <label className="switch"><input type="checkbox" id="setEnabled" checked={!!d && d.config.enabled && d.learned > 0} disabled={!!d && !d.learned}
            onChange={(e) => styleConfig({ enabled: e.target.checked })} /><span></span>Usar mi estilo en la corrección automática</label>
        </section>

        <section className="set-sec">
          <h3>Mi LUT <span className="hint">(opcional)</span></h3>
          <p className="hint">Si tienes un preset o LUT exportado como <b>.cube</b> (Lightroom, Premiere, DaVinci), Kanu lo aplica
            después de su corrección, en el visor y al exportar.</p>
          <div className="set-lut">
            <DropZone cls="drop-zone small inline" dest="estilo_lut" accept=".cube" multiple={false} onFiles={(f) => uploadStyle(f, "estilo_lut")}>
              <b id="setLutName">{d?.has_lut ? "lut.cube ✓ (subir otra)" : "Subir .cube"}</b></DropZone>
            <label className="switch"><input type="checkbox" id="setLut" checked={!!d?.config.lut} disabled={!!d && !d.has_lut}
              onChange={(e) => styleConfig({ lut: e.target.checked })} /><span></span>Aplicar mi LUT</label>
          </div>
        </section>

        <section className="set-sec danger">
          <h3>Empezar de cero</h3>
          <p className="hint">Borra tus pares, lo aprendido y tu LUT (por ejemplo, para regalar Kanu). Tus videos de trabajo no se tocan.</p>
          <button id="setWipe" className="ghost danger-btn" onClick={wipeStyle}>Borrar todo mi estilo</button>
        </section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- acerca de
export function AboutModal() {
  const open = useK((s) => s.aboutOpen);
  return (
    <div id="iconModal" className={hid(!open, "modal")} title="Clic para cerrar" onClick={() => set({ aboutOpen: false })}>
      <div className="icon-view">
        <img src="/static/icon.png?v=6" alt="Icono de Kanu" />
        <div className="icon-text">
          <h1>Kanu</h1>
          <p className="tagline">Tú sales a grabar. Kanu se encarga del resto.</p>
          <p>Un tucán con buen ojo y pulso de cirujano: endereza el horizonte, calma el temblor de la mano,
            limpia el ruido y le devuelve a cada toma su color natural, sin filtros de película.</p>
          <p>Después corta el video en clips de 12 a 14 segundos, ralentiza lo justo para sacar uno más
            y lo entrega en 4K, listo para venderse en los bancos de stock.</p>
          <div className="chips"><span>Endereza</span><span>Estabiliza</span><span>Colorea</span><span>Corta</span><span>Exporta 4K</span></div>
          <p className="sign">Dibujado a plumilla, hecho a pico.</p>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- exportar
export function ExportModal() {
  const s = useK();
  const files = s.clips.filter((c) => s.exClips.includes(c.name)).reduce((n, c) => n + c.segments.length, 0) * s.exPresets.length;
  const setAll = (fn: (n: string) => boolean) => set({ exClips: s.clips.map((c) => c.name).filter(fn) });
  const toggle = (k: "exClips" | "exPresets", v: string, on: boolean) =>
    set((x) => ({ [k]: on ? [...x[k], v] : x[k].filter((y) => y !== v) }) as any);
  return (
    <div id="exportModal" className={hid(!s.exportOpen, "modal")}>
      <div className="modal-box">
        <h2>Exportar</h2>
        <div className="cols">
          <div>
            <h3>Clips</h3>
            <div className="row-btns">
              {/* «Todos» alterna: si ya están todos marcados, los desmarca */}
              <button className="ghost small" id="exAll" onClick={() => { const all = s.clips.every((c) => s.exClips.includes(c.name)); setAll(() => !all); }}>Todos</button>
              <button className="ghost small" id="exApproved" onClick={() => setAll((n) => s.clips.find((c) => c.name === n)!.settings.status === "aprobado")}>Aprobados</button>
              <button className="ghost small" id="exNone" onClick={() => setAll(() => false)}>Ninguno</button>
            </div>
            <div id="exClips" className="ex-list">
              {s.exportOpen && s.clips.map((c) => (
                <label key={c.name} className="check"><input type="checkbox" value={c.name} checked={s.exClips.includes(c.name)}
                  onChange={(e) => toggle("exClips", c.name, e.target.checked)} />
                  {" "}{c.name} <span className={`status st-${c.settings.status}`}>{c.settings.status}</span>
                  {" "}<span className="hint">{c.segments.length} clip{c.segments.length > 1 ? "s" : ""}</span></label>
              ))}
            </div>
          </div>
          <div>
            <h3>Formatos</h3>
            <div id="exPresets" className="ex-list">
              {s.exportOpen && Object.entries(s.presets).map(([k, label]) => (
                <label key={k} className="check"><input type="checkbox" value={k} checked={s.exPresets.includes(k)}
                  onChange={(e) => toggle("exPresets", k, e.target.checked)} /> {label}</label>
              ))}
            </div>
            <label className="check"><input type="checkbox" id="exAudio" checked={s.exAudio} onChange={(e) => set({ exAudio: e.target.checked })} /> Incluir audio</label>
            <label className="check"><input type="checkbox" id="exUpload" checked={s.exUpload} onChange={(e) => set({ exUpload: e.target.checked })} /> Versión final para subir</label>
            <p className="hint">Marcado: se guardan en <b id="exDirName" title={s.exportDir?.path}>{s.exportDir ? folderName(s.exportDir.path) : "videos subir"}</b> con el nombre del clip (C0253.mp4).
              {" "}<a href="#" id="exDirChange" onClick={(e) => { e.preventDefault(); chooseExportDir(); }}>Cambiar carpeta</a><br />Sin marcar: pruebas en <b>Exportados/&lt;formato&gt;/</b>. Los originales no se tocan.</p>
          </div>
        </div>
        <div className="modal-foot">
          <span id="exSummary" className="hint">{`${files} archivo${files === 1 ? "" : "s"} a generar`}</span>
          <div className="spacer"></div>
          <button className="ghost" id="exCancel" onClick={() => set({ exportOpen: false })}>Cancelar</button>
          <button className="primary" id="exGo" onClick={exportGo}>Exportar</button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- comparar la estabilización
export function StabModal() {
  const open = useK((s) => s.stabOpen);
  const cmp = useK((s) => s.cmp);
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = v.current!;
    if (cmp.src) { el.src = cmp.src; el.playbackRate = get().cmp.rate; el.play().catch(() => {}); }
    else { el.pause(); el.removeAttribute("src"); el.load(); }
  }, [cmp.src]);
  return (
    <div id="stabModal" className={hid(!open, "modal")} onClick={(e) => { if ((e.target as Element).id === "stabModal") closeCompare(); }}>
      <div className="modal-box wide">
        <div className="modal-foot top">
          <h2>Estabilización: antes y después</h2>
          <span id="cmpLabel" className="hint">{cmp.label}</span>
          <div className="spacer"></div>
          <button className="ghost small" id="cmpClose" onClick={closeCompare}>✕</button>
        </div>
        <div className="cmp-stage" id="cmpStage">
          <video id="cmpVideo" ref={v} muted loop playsInline controls></video>
          <div className={hid(!cmp.grid, "cmp-grid")} id="cmpGrid"></div>
          <div className="tag left">Original</div>
          <div className="tag right" style={{ right: "auto", left: "calc(50% + 10px)" }}>Estabilizado</div>
        </div>
        <div className="modal-foot">
          <label className="check"><input type="checkbox" id="cmpGridOn" checked={cmp.grid} onChange={(e) => set((x) => ({ cmp: { ...x.cmp, grid: e.target.checked } }))} /> Cuadrícula (ayuda a ver la vibración)</label>
          <div className="seg" id="cmpRate">
            {[0.5, 1].map((r) => (
              <button key={r} data-r={r} className={cmp.rate === r ? "on" : ""}
                onClick={() => { set((x) => ({ cmp: { ...x.cmp, rate: r } })); v.current!.playbackRate = r; }}>{r}×</button>
            ))}
          </div>
          <div className="spacer"></div>
          <span className="hint">El estabilizado se ve un poco más cerrado: recorta ~10 % para ocultar los bordes.</span>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- cola de exportación
export function JobsDrawer() {
  const open = useK((s) => s.jobsOpen);
  const jobs = useK((s) => s.jobs);
  return (
    <div id="jobsDrawer" className={hid(!open, "drawer")}>
      <div className="drawer-head">
        <strong>Cola de exportación</strong>
        <div className="spacer"></div>
        <button className="ghost small" id="jbOpen" onClick={openExports}>Abrir carpeta</button>
        <button className="ghost small" id="jbClear" onClick={() => api("/api/jobs/clear", { method: "POST" })}>Limpiar terminados</button>
        <button className="ghost small" id="jbCancel" onClick={() => api("/api/jobs/cancel", { method: "POST" })}>Cancelar pendientes</button>
        <button className="ghost small" id="jbCache" title="Borra los intermedios estabilizados y fotogramas temporales" onClick={cleanCache}>Liberar espacio</button>
        <button className="ghost small" id="jbClose" onClick={() => set({ jobsOpen: false })}>✕</button>
      </div>
      <div id="jobsList">
        {!jobs.length ? <div className="job hint">No hay exportaciones.</div> : jobs.slice().reverse().map((j, i) => {
          const pct = Math.round(j.progress * 100);
          const extra = j.status === "procesando" && j.eta != null ? ` · faltan ~${j.eta}s` : j.status === "listo" ? ` · ${j.seconds}s` : "";
          const what = j.status === "estabilizando" ? (j.stage || "estabilizando")
            : j.status === "esperando espacio" ? `esperando espacio · ${j.stage || ""}`
            : j.status === "pausado" ? "pausado (Kanu se cerró) · usa «Seguir» arriba"
            : j.status === "en cola" && j.stage === "reintentando" ? "en cola · se reintenta (falló una vez)"
            : j.status === "procesando" && j.stage ? j.stage : j.status;
          return (
            <div key={j.id ?? i} className={`job ${j.status.split(" ")[0]}`}><div className="jt"><b>{j.out.split("/").pop()}</b>
              {" "}<span className="hint">{j.label}</span><div className="spacer"></div>
              <span>{what} {["procesando", "estabilizando"].includes(j.status) ? pct + "%" : ""}{extra}</span></div>
              <div className="bar"><div style={{ width: pct + "%" }}></div></div>{j.error && <pre>{j.error}</pre>}</div>
          );
        })}
      </div>
    </div>
  );
}
