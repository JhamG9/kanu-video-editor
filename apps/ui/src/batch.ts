// Subir videos y procesar una tanda: una sola vista de avance para subir, corregir y exportar,
// que también se ve como pastilla en el encabezado. Misma lógica que la interfaz anterior.
import { getJSON, postJSON, uploadFile } from "./lib/api";
import { folderName, fmtSize } from "./lib/format";
import { VIDEO_RE } from "./lib/constants";
import { get, set, toast, type BatchFile, type Progress } from "./store";
import { reloadClips, selectClip } from "./editor";
import { loadSystem, saveOpenGroups } from "./general";

let phase: "upload" | "process" | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let ticks = 0;
let spaceT: ReturnType<typeof setTimeout> | undefined;

export async function openBatch() {
  const d = await getJSON("/api/batch");
  set({ batchOptions: d.options });
  if (d.state.running) { phase = "process"; renderBatchState(d.state); watchBatch(); }
  else if (!get().batchBusy && !phase) set({ progressShown: false });      // tanda nueva: formulario limpio
  filesChanged();
  set({ batchOpen: true });
}
export function closeBatch() {
  if (!get().batchBusy) set((s) => ({ batchFiles: s.batchFiles.filter((x) => !["listo", "ya estaba"].includes(x.status)) }));
  set({ batchOpen: false });
}
export function addBatchFiles(list: FileList | File[]) {
  let skipped = 0;
  const files = [...get().batchFiles];
  for (const f of list) {
    if (!VIDEO_RE.test(f.name)) { skipped++; continue; }
    if (files.some((x) => x.file.name === f.name && x.file.size === f.size)) continue;
    files.push({ file: f, name: f.name, prog: 0, status: "" });
  }
  if (skipped) toast(`${skipped} archivo${skipped > 1 ? "s" : ""} no son video y no se agregaron`);
  set({ batchFiles: files });
  filesChanged();
}
export function removeBatchFile(i: number) {
  if (get().batchBusy) return;
  set((s) => ({ batchFiles: s.batchFiles.filter((_, j) => j !== i) }));
  filesChanged();
}
function filesChanged() {
  clearTimeout(spaceT); spaceT = setTimeout(checkBatchSpace, 250);
}
/** ¿Cabe la tanda? Videos copiados + temporales en el pico + finales, frente al espacio libre. */
async function checkBatchSpace() {
  const files = get().batchFiles;
  if (!files.length || get().batchBusy) { set({ batchSpace: null }); return; }
  try { set({ batchSpace: await postJSON("/api/space", { files: files.map((x) => x.file.size) }) }); }
  catch { set({ batchSpace: null }); }
}

export function showProgress(on: boolean) { set({ progressShown: on }); }
function setProgress({ title, stage = "", detail = "", frac = 0, done = false, error = null }: Partial<Progress> & { title: string }) {
  set({
    progressShown: true,
    progress: { title, stage, detail, frac: Math.min(1, Math.max(0, frac)), done, error },
    pill: {
      on: !(!!error && !phase),
      done,
      text: done ? "Tanda lista ✓" : error ? "Error en la tanda" : `${phase === "upload" ? "Subiendo" : "Tanda"} · ${Math.round(frac * 100)} %`,
    },
  });
}
export const hidePill = () => set((s) => ({ pill: { ...s.pill, on: false } }));

const updateFile = (it: BatchFile, p: Partial<BatchFile>) => {
  Object.assign(it, p);
  set((s) => ({ batchFiles: [...s.batchFiles] }));
};

export async function runBatch(process: boolean) {
  set({ batchBusy: true, batchSpace: null }); phase = "upload";
  const names: string[] = [], files = get().batchFiles, todo = files.filter((x) => !["listo", "ya estaba"].includes(x.status));
  const total = todo.reduce((n, x) => n + x.file.size, 0) || 1;
  let sent = 0, i = 0;
  for (const it of files) {
    if (it.status === "listo" || it.status === "ya estaba") { names.push(it.name); continue; }
    i++;
    updateFile(it, { status: "subiendo" });
    const n = i;
    const tick = () => setProgress({ title: "Subiendo videos…", stage: `${n} de ${todo.length} · ${it.file.name}`,
      detail: `${fmtSize(sent + it.prog * it.file.size)} de ${fmtSize(total)}`, frac: (sent + it.prog * it.file.size) / total });
    tick();
    try {
      const r = await uploadFile(it.file, undefined, (p) => { updateFile(it, { prog: p }); tick(); });
      updateFile(it, { name: r.name, status: r.skipped ? "ya estaba" : "listo" }); names.push(r.name);
    } catch (e) { updateFile(it, { status: "error: " + (e as Error).message }); }
    sent += it.file.size;
  }
  await reloadClips();
  const failed = get().batchFiles.filter((x) => x.status.startsWith("error"));
  if (!names.length) {
    set({ batchBusy: false }); phase = null; filesChanged();
    setProgress({ title: "No se pudo subir", error: failed.map((x) => `${x.name}: ${x.status.slice(7)}`).join(" · ") || "No había videos para subir" });
    return;
  }
  const s = get();
  const options: Record<string, unknown> = { min: +s.batchMin || 12, max: +s.batchMax || 14 };
  for (const k of Object.keys(s.batchOptions)) options[k] = s.batchChecked.includes(k);
  try {
    const info = await postJSON("/api/batch", { clips: names, options, process, note: s.batchNote.trim(), title: s.batchTitle.trim() });
    set((x) => ({ openGroups: x.openGroups.includes("t:" + info.id) ? x.openGroups : [...x.openGroups, "t:" + info.id] }));
    saveOpenGroups();
    await reloadClips();
    if (process) { phase = "process"; setProgress({ title: "Preparando la tanda…", stage: info.title, frac: 0.02 }); watchBatch(); }
    else {
      phase = null;
      setProgress({ title: "Videos subidos", stage: `${names.length} en «${info.title}»`, detail: failed.length ? `${failed.length} con error` : "",
        frac: 1, done: true });
    }
    set({ batchFiles: [] });
  } catch (e) {
    phase = null;
    setProgress({ title: "Los videos se subieron, pero no se pudo procesar", error: (e as Error).message });
  }
  set({ batchBusy: false }); filesChanged();
  if (!get().cur && names.length) await selectClip(names[0]);
}

function renderBatchState(st: any) {
  if (!st || !st.id) { set({ batchStateText: "" }); return; }
  set({ batchStateText: st.running ? `«${st.title}» en proceso` : st.interrupted ? `«${st.title}» quedó a medias (usa «Seguir» arriba)`
    : st.stage === "error" ? `«${st.title}»: error` : `«${st.title}»: lista ✓` });
  if (!st.running && phase !== "process") return;
  const exportDir = get().exportDir?.path || get().homeData?.export_dir;
  // corregir ≈ 25 % del tiempo, exportar el resto
  if (st.running && st.stage !== "exportando")
    setProgress({ title: "Corrigiendo color, ruido y enderezado…", stage: st.stage.replace("corrigiendo ", ""),
      detail: `${st.done + 1} de ${st.total}`, frac: 0.03 + 0.22 * (st.done / Math.max(1, st.total)) });
  else if (st.running)
    setProgress({ title: st.waiting_space ? "Esperando espacio en disco…" : "Estabilizando y exportando en 4K…",
      stage: `${st.done} de ${st.total} clips listos`,
      detail: st.waiting_space ? `Se ${st.waiting_space.replace("faltan", "necesitan")}. Borra archivos o elige otra carpeta de trabajo en Ajustes.`
        : get().sys.battery && get().sys.battery.on_battery ? "⚠ Con batería: conecta el cargador para que la Mac no se duerma"
        : "Puedes seguir trabajando: el avance se ve arriba", frac: 0.25 + 0.75 * (st.done / Math.max(1, st.total)) });
  else if (st.stage === "error") setProgress({ title: "La tanda se detuvo", error: st.error || "Error desconocido" });
  else {
    const sm = st.summary || {}, bad = Object.keys(sm.fallidos || st.failed || {});
    const n = sm.listos != null ? sm.listos : st.total;
    setProgress({ title: "¡Tanda lista!", stage: `${n} clip${n === 1 ? "" : "s"} en «${folderName(exportDir) || "videos subir"}»`,
      detail: (sm.marcas ? `🟢 ${sm.marcas.bien} bien · 🟡 ${sm.marcas.revisar} revisar · 🔵 ${sm.marcas.repetido} repetidos · 🔴 ${sm.marcas.descartar} no se venden`
          + (Object.keys(sm.no_se_venden || {}).length ? " (los 🔴 no se exportaron)" : "") + ". " : "")
        + (bad.length ? `No se pudieron procesar: ${bad.join(", ")}. ` : "")
        + (st.errors ? `${st.errors} archivo${st.errors > 1 ? "s" : ""} con error: revisa la Cola` : bad.length ? "" : "Revísalos en la lista de la izquierda"),
      frac: 1, done: true });
  }
}

/** Sigue una tanda en marcha. Con «process», la vista de avance la muestra como en proceso. */
export function watchBatch(process = false) {
  if (process) phase = "process";
  if (timer) return;
  const poll = async () => {
    let st;
    try { st = (await getJSON("/api/batch")).state; } catch { return; }
    if (!(ticks = ticks + 1) || ticks % 20 === 1) loadSystem();   // batería y espacio de vez en cuando
    renderBatchState(st);
    if (!st.running) {
      clearInterval(timer!); timer = null; phase = null;
      await reloadClips(); if (get().cur) await selectClip(get().cur!);
      if (st.stage === "listo") toast(`Tanda «${st.title}» lista en «${folderName(get().exportDir?.path || get().homeData?.export_dir) || "videos subir"}»`, 5000);
    }
  };
  timer = setInterval(poll, 1500); poll();
}
