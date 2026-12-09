// Lógica general: arranque, Inicio, exportación y cola, carpetas, ajustes (mi estilo) y retomar
// trabajo a medias. Misma lógica que la interfaz anterior.
import { api, getJSON, postJSON, uploadFile } from "./lib/api";
import { folderName, fmtSize } from "./lib/format";
import { TIPS, VIDEO_RE } from "./lib/constants";
import { get, set, toast } from "./store";
import { flushSave, refreshLut, reloadClips, selectClip, setMode } from "./editor";
import { stopPlayer } from "./player";
import { openBatch, watchBatch } from "./batch";

// ---------------------------------------------------------------- inicio
let tipTimer: ReturnType<typeof setTimeout> | undefined;
export function showTip(i: number, animate = true) {
  set((s) => ({ tip: (i + TIPS.length) % TIPS.length, tipAnim: animate ? s.tipAnim + 1 : s.tipAnim }));
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => get().atHome && showTip(get().tip + 1), 9000);
}
export async function showHome() {
  stopPlayer();
  set({ atHome: true });
  try { set({ homeData: await getJSON("/api/home") }); } catch { /* sin datos extra */ }
  showTip(get().tip, false);
}
export function showEditor() {
  set({ atHome: false });
  clearTimeout(tipTimer);
}
export async function openClip(name: string) {
  showEditor();
  if (name !== get().cur) await selectClip(name);
}
export function openGroup(id: string) {
  set((s) => ({ openGroups: s.openGroups.includes(id) ? s.openGroups : [...s.openGroups, id],
    closedByUser: s.closedByUser.filter((x) => x !== id) }));
  saveOpenGroups();
}
export const saveOpenGroups = () => { try { localStorage.setItem("kanu.groups", JSON.stringify(get().openGroups)); } catch { /* */ } };
async function refreshHome() {
  if (!get().atHome) return;
  try { set({ homeData: await getJSON("/api/home") }); } catch { /* sin datos */ }
}

// ---------------------------------------------------------------- exportación y cola
export function openExport() {
  const s = get();
  set({ exportOpen: true, exClips: s.clips.filter((c) => c.name === s.cur).map((c) => c.name),
    exPresets: Object.keys(s.presets).filter((k) => k === "4k_h264") });
  loadExportDir();
}
export async function exportGo() {
  const s = get();
  const clips = s.clips.map((c) => c.name).filter((n) => s.exClips.includes(n));
  const presets = Object.keys(s.presets).filter((k) => s.exPresets.includes(k));
  if (!clips.length || !presets.length) return toast("Elige al menos un clip y un formato");
  await flushSave();
  const r = await postJSON("/api/export", { clips, presets, audio: s.exAudio, upload: s.exUpload });
  set({ exportOpen: false, jobsOpen: true });
  toast(`${r.added} archivos en cola`);
}
export async function pollJobs() {
  try {
    const jobs = await getJSON<any[]>("/api/jobs");
    const pending = jobs.filter((j) => ["en cola", "procesando", "estabilizando", "esperando espacio"].includes(j.status)).length;
    set({ jobs });
    if (pending !== get().jobsPending) set({ jobsPending: pending });
  } catch { /* servidor cerrado */ }
  setTimeout(pollJobs, 1000);
}
export async function cleanCache() {
  const gb = ((await getJSON("/api/cache")).bytes / 1e9).toFixed(1);
  if (!confirm(`¿Borrar ${gb} GB de archivos temporales (versiones estabilizadas y fotogramas)?\nLos videos originales y los exportados no se tocan; se regeneran solos si hacen falta.`)) return;
  try { const r = await postJSON("/api/cache/clean"); toast(`Liberados ${(r.freed / 1e9).toFixed(1)} GB`); await selectClip(get().cur!); }
  catch (e) { toast((e as Error).message); }
}
export const openExports = () => api("/api/open-exports", { method: "POST" });

// ---------------------------------------------------------------- carpetas
function renderExportDir(d: any) {
  if (!d || d.error) return;
  set({ exportDir: d });
}
export async function loadExportDir() { renderExportDir(await getJSON("/api/export-dir")); }
export async function chooseExportDir() {
  toast("Elige la carpeta en la ventana de Mac…", 2500);
  const r = await api("/api/export-dir/choose", { method: "POST" }).catch((e) => e as Error);
  if (r instanceof Error) { toast(r.message || "No se pudo cambiar la carpeta", 4000); return; }
  const d = await r.json();
  renderExportDir(d);
  if (!d.cancelled) toast(`Los finales se guardarán en «${folderName(d.path)}»`, 3500);
  refreshHome();
}
export async function resetExportDir() {
  renderExportDir(await postJSON("/api/export-dir/reset"));
  toast("Los finales vuelven a «videos subir»", 3000);
  refreshHome();
}
const renderWorkDir = (d: any) => { if (d && !d.error) set({ workDir: d }); };
async function loadWorkDir() { renderWorkDir(await getJSON("/api/work-dir")); }
export async function chooseWorkDir() {
  const r = await api("/api/work-dir/choose", { method: "POST" }).catch((e) => e as Error);
  if (r instanceof Error) return toast(r.message || "No se pudo elegir la carpeta", 4000);
  const d = await r.json();
  renderWorkDir(d);
  if (!d.cancelled) toast("Carpeta de trabajo elegida: se usa al reiniciar Kanu", 4000);
}
export async function resetWorkDir() { renderWorkDir(await postJSON("/api/work-dir/reset")); }
export async function freeSpace() {
  const d = await postJSON("/api/space/free");
  toast(`Liberados ${fmtSize(d.freed)} · ${fmtSize(d.free)} libres`, 4000); loadWorkDir();
}

// ---------------------------------------------------------------- ajustes: mi estilo de color
let styleTimer: ReturnType<typeof setInterval> | null = null;
export async function openSettings() {
  loadExportDir(); loadWorkDir();
  renderStyle(await getJSON("/api/style"));
  set({ settingsOpen: true });
}
export function renderStyle(d: any) {
  set({ style: d });
  if (d.state.running && !styleTimer) styleTimer = setInterval(async () => {
    const n = await getJSON("/api/style"); set({ style: n });
    if (!n.state.running) {
      clearInterval(styleTimer!); styleTimer = null;
      toast(n.state.error ? "No se pudo aprender el estilo" : `Estilo aprendido de ${n.learned} videos`);
    }
  }, 1500);
}
export async function deletePair(name: string) {
  if (!confirm(`¿Quitar el par «${name}»?`)) return;
  renderStyle(await postJSON(`/api/style/delete?name=${encodeURIComponent(name)}`));
}
export async function learnStyle() { renderStyle(await postJSON("/api/style/learn")); }
export async function styleConfig(o: Record<string, boolean>) {
  renderStyle(await postJSON("/api/style/config", o));
  if ("lut" in o) refreshLut();
}
export async function wipeStyle() {
  if (!confirm("¿Borrar todo tu estilo? Se eliminan tus pares, lo aprendido y tu LUT. No se puede deshacer.\nTus videos de trabajo y los finales no se tocan.")) return;
  renderStyle(await postJSON("/api/style/delete?all=1")); refreshLut(); toast("Estilo borrado");
}
export async function uploadStyle(files: FileList | File[], dest: string) {
  const list = [...files].filter((f) => dest === "estilo_lut" ? /\.cube$/i.test(f.name) : VIDEO_RE.test(f.name));
  if (!list.length) { toast(dest === "estilo_lut" ? "Elige un archivo .cube" : "Elige archivos de video"); return; }
  const total = list.reduce((n, f) => n + f.size, 0) || 1; let sent = 0;
  for (const [i, f] of list.entries()) {
    try {
      await uploadFile(f, dest, (prog) => set({ setUpload: `Subiendo ${i + 1} de ${list.length} · ${f.name} · ${Math.round(100 * (sent + prog * f.size) / total)} %` }));
    } catch (e) { toast(`${f.name}: ${(e as Error).message}`); }
    sent += f.size;
  }
  set({ setUpload: `✓ ${list.length} archivo${list.length > 1 ? "s" : ""} subido${list.length > 1 ? "s" : ""}` });
  if (dest === "estilo_lut") await api("/api/style/config", { method: "POST", body: JSON.stringify({ lut: true }) });
  renderStyle(await getJSON("/api/style"));
  if (dest === "estilo_lut") refreshLut();
}

// ---------------------------------------------------------------- retomar lo que quedó a medias
export async function loadSystem() {
  let sys: any;
  try { sys = await getJSON("/api/system"); } catch { return; }
  const old = get().sys;
  set({ sys: { ...old, ...sys, hideResume: false } });
  if (sys.work_missing && !old.warnedWork) {
    set((s) => ({ sys: { ...s.sys, warnedWork: true } }));
    toast(`No encuentro la carpeta de trabajo (${sys.work_missing}): ¿está conectado el disco? Uso la de siempre.`, 8000);
  }
}
export async function resumeWork() {
  set((s) => ({ sys: { ...s.sys, hideResume: true } }));
  const r = await postJSON("/api/resume");
  if (r.batch) watchBatch(true);
  toast("Sigo donde quedó", 3000);
  loadSystem();
}
export async function discardWork() {
  if (!confirm("¿Descartar lo que quedó a medias? Los finales ya terminados se quedan; lo pendiente se cancela.")) return;
  await api("/api/resume/discard", { method: "POST" });
  loadSystem();
}

// ---------------------------------------------------------------- arranque
export async function init() {
  await reloadClips();
  setMode("after");
  // si se recarga la página con una tanda en marcha, retomar el avance
  getJSON("/api/batch").then((d) => { if (d.state.running) watchBatch(true); }).catch(() => {});
  loadSystem();
  await showHome();                     // Kanu abre en Inicio; el editor se prepara detrás
  const clips = get().clips;
  set({ ready: true });
  if (clips.length) await selectClip(clips.find((c) => c.name === get().homeData?.last_edited)?.name || clips[0].name);
  pollJobs();
}

export { openBatch };
