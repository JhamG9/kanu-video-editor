// Lógica del editor: abrir un clip, cambiar y guardar ajustes, deshacer, color (LUT), enderezar,
// manchas, cortes, estabilización y corrección automática. Misma lógica que la interfaz anterior.
import { api, getJSON, groupsOf, loadImage, postJSON, q, type ClipInfo, type Settings, type Spot } from "./lib/api";
import { canon, fmt } from "./lib/format";
import { AUTO_STEPS, COLOR_KEYS, HSL_KEYS, LABEL, METHOD_NAME, RV_LABEL, STAB_ORDER } from "./lib/constants";
import { get, set, patchSettings, toast } from "./store";
import { allViews, views } from "./gl/views";
import { loadFrame, pause, play, stopPlayer } from "./player";

const clipOf = () => get().cur!;

// ---------------------------------------------------------------- color: LUT 3D del motor
// Se pide solo la última versión; las intermedias se descartan.
let lutBusy = false, lutDirty = false;
export async function refreshLut() {
  if (lutBusy) { lutDirty = true; return; }
  lutBusy = true;
  try {
    const s = get().settings!;
    const col = Object.fromEntries(COLOR_KEYS.map((k) => [k, s[k]]));
    const r = await api("/api/lut", { method: "POST", body: JSON.stringify(col) });
    const lut = new Uint8Array(await r.arrayBuffer());
    const n = Math.round(Math.cbrt(lut.length / 3));
    for (const R of allViews()) R.setLut(lut, n);
  } finally {
    lutBusy = false;
    if (lutDirty) { lutDirty = false; refreshLut(); }
  }
}

// ---------------------------------------------------------------- deshacer / rehacer
// Un historial por clip con fotos de los ajustes. Se anota cada vez que se guarda; como el guardado
// espera 350 ms, arrastrar un control cuenta como un solo paso.
type Hist = { past: string[]; future: string[]; last: string };
const H: Record<string, Hist> = {};
const HIST_MAX = 150;
const snap = () => canon(get().settings);
const bumpHist = () => set((s) => ({ histVer: s.histVer + 1 }));
export const canUndo = () => { const h = H[get().cur!]; return !!h && h.past.length > 0; };
export const canRedo = () => { const h = H[get().cur!]; return !!h && h.future.length > 0; };

function histNote(clip = get().cur) {
  if (!clip || !get().settings) return;
  const cur = snap(), h = H[clip];
  if (!h) { H[clip] = { past: [], future: [], last: cur }; bumpHist(); return; }
  if (cur === h.last) return;
  h.past.push(h.last); if (h.past.length > HIST_MAX) h.past.shift();
  h.last = cur; h.future = [];
  bumpHist();
}
function describeChange(a: string, b: string) {
  const A = JSON.parse(a), B = JSON.parse(b);
  const keys = Object.keys(LABEL).filter((k) => k !== "status" && JSON.stringify(A[k]) !== JSON.stringify(B[k]));
  if (JSON.stringify(A.auto) !== JSON.stringify(B.auto) && keys.length > 2) return `Auto (${keys.length} ajustes)`;
  if (!keys.length) return A.status !== B.status ? "Estado" : "ajuste";
  return keys.length > 3 ? `${keys.length} ajustes` : keys.map((k) => LABEL[k]).join(", ");
}
export async function histStep(dir: number) {
  const clip = get().cur!, h = H[clip];
  if (!h) return;
  clearTimeout(saveTimer); histNote();                       // lo que estaba a medio guardar cuenta como paso
  const from = dir < 0 ? h.past : h.future, to = dir < 0 ? h.future : h.past;
  if (!from.length) { toast(dir < 0 ? "No hay nada que deshacer" : "No hay nada que rehacer"); return; }
  const before = h.last;
  to.push(h.last); h.last = from.pop()!;
  const spotsChangedNow = JSON.stringify(JSON.parse(before).spots) !== JSON.stringify(JSON.parse(h.last).spots);
  set({ settings: JSON.parse(h.last) });
  bumpHist();
  toast(`${dir < 0 ? "↶ Deshecho" : "↷ Rehecho"}: ${describeChange(before, h.last)}`);
  const info = await postJSON(`/api/settings?${q(clip)}`, get().settings);
  if (get().cur !== clip) return;
  applyInfo(info, false);
  refreshLut();
  if (spotsChangedNow && (get().settings!.spots || []).length) {
    const i2 = await postJSON(`/api/spot/prepare?${q(clip)}`);
    setStab(i2.stab); watchClean();
  }
  if (!get().playing) loadFrame();
}

// ---------------------------------------------------------------- guardar
let saveTimer: ReturnType<typeof setTimeout> | undefined;
export function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    histNote();
    applyInfo(await postJSON(`/api/settings?${q(clipOf())}`, get().settings), false);
  }, 350);
}
export async function saveNow() {
  clearTimeout(saveTimer);
  histNote();
  applyInfo(await postJSON(`/api/settings?${q(clipOf())}`, get().settings), false);
}
/** Lo que haya pendiente se guarda ya, sin anotarlo en el historial (antes de exportar). */
export async function flushSave() {
  clearTimeout(saveTimer);
  await api(`/api/settings?${q(clipOf())}`, { method: "POST", body: JSON.stringify(get().settings) });
}

export function markManual() {
  if (get().settings!.status !== "manual") patchSettings({ status: "manual" });
}

const setStab = (stab: ClipInfo["stab"]) => set((s) => ({ info: { ...s.info!, stab } }));

// ---------------------------------------------------------------- abrir un clip
export function applyInfo(info: ClipInfo, full: boolean) {
  set((s) => ({
    info,
    clips: s.clips.map((c) => (c.name === info.name ? info : c)),
    settings: full ? structuredClone(info.settings) : { ...s.settings!, status: info.settings.status },
  }));
  if (full && info.name === get().cur) histNote(info.name);
  ensureDefaultGroup();
  afterInfo();
}
/** La primera vez (ninguna caja abierta) se abre la más reciente. Como la interfaz anterior, se aplica
 *  cada vez que se vuelve a pintar la lista, y no se guarda hasta que el usuario abre o cierra una. */
function ensureDefaultGroup() {
  const s = get();
  if (!s.openGroups.length && s.clips.length) set({ openGroups: [groupsOf(s.clips)[0].id] });
}
/** Lo que la interfaz anterior hacía al repintar el panel: seguir procesos que están corriendo. */
function afterInfo() {
  const s = get();
  if (s.info?.denoise_preview === false) watchDenoise();
  if (s.stabAvailable && s.settings?.stabilize !== "off" && s.info?.stab?.running) watchStab();
}

export async function selectClip(name: string) {
  stopPlayer();
  set({ spotMode: false, cur: name });
  ensureDefaultGroup();
  applyInfo(await getJSON(`/api/clip?${q(name)}`), true);
  bumpHist();
  set({ t: get().settings!.trim_in || 0 });           // cada clip empieza desde el inicio (o su punto de entrada)
  await Promise.all([loadFrame(), refreshLut()]);
  if (get().noiseOpen) loadCrops();
  api(`/api/proxy/prepare?${q(name)}`, { method: "POST" }).catch(() => {});
}

export async function reloadClips() {
  const d = await getJSON("/api/clips");
  const bad = (d.damaged || []).join(", ");
  if (bad && bad !== get().damagedShown) { set({ damagedShown: bad }); toast(`No se pueden abrir (archivo dañado o incompleto): ${bad}`, 8000); }
  set({ clips: d.clips, presets: d.presets, denoiseLabels: d.denoise, stabLevels: d.stab_levels,
    stabMethods: d.stab_methods, stabAvailable: d.stab_available });
  ensureDefaultGroup();
  return d;
}

// ---------------------------------------------------------------- controles
export function setSlider(key: string, v: number) {
  patchSettings({ [key]: v });
  markManual(); refreshLut(); scheduleSave();
}
export function resetHsl() {
  patchSettings(Object.fromEntries(HSL_KEYS.map((k) => [k, 0])));
  markManual(); refreshLut(); scheduleSave();
}
export function resetColor() {
  patchSettings({ ...Object.fromEntries(COLOR_KEYS.map((k) => [k, 0])), denoise: "off" });
  markManual(); refreshLut(); scheduleSave();
}
const colorOf = (s: Settings) => Object.fromEntries([...COLOR_KEYS, "denoise"].map((k) => [k, s[k]]));
export function copySettings() {
  set({ clipboard: colorOf(get().settings!) });
  toast("Ajustes copiados");
}
export function pasteSettings() {
  patchSettings(get().clipboard!);
  markManual(); refreshLut(); scheduleSave(); toast("Ajustes pegados");
}
export async function pasteAll() {
  if (!confirm("¿Aplicar el color y la reducción de ruido de este clip a TODOS los clips?")) return;
  const src = colorOf(get().settings!);
  for (const c of get().clips) {
    if (c.name === get().cur) continue;
    const s = { ...c.settings, ...src, status: "manual" };
    await api(`/api/settings?${q(c.name)}`, { method: "POST", body: JSON.stringify(s) });
  }
  await reloadClips(); toast("Aplicado a todos");
}

// ---------------------------------------------------------------- estado y revisión
/** Aprobar y desaprobar con el mismo botón; al quitarlo vuelve al estado de antes (manual, auto…). */
export function toggleApprove() {
  const s = get().settings!;
  if (s.status === "aprobado") {
    patchSettings({ status: s.status_before && s.status_before !== "aprobado" ? s.status_before : (s.auto ? "auto" : "pendiente") });
    toast("Aprobación quitada");
  } else {
    patchSettings({ status_before: s.status, status: "aprobado" }); toast("Clip aprobado");
  }
  scheduleSave();
}
export async function setManualReview(v: string) {
  patchSettings({ review: { ...(get().settings!.review || {}), manual: v || null } });
  set({ rvMenuOpen: false });
  await saveNow();
  toast(v ? `Marcado a mano como «${RV_LABEL[v]}»` : "Vuelve la marca de Kanu", 2500);
}

// ---------------------------------------------------------------- enderezar
export function setRotate(r: number) {
  patchSettings({ rotate: Math.round(Math.min(15, Math.max(-15, r)) * 100) / 100 });
  markManual(); scheduleSave();
}
let gridTimer: ReturnType<typeof setTimeout> | undefined;
export function flashGrid(on: boolean) {
  clearTimeout(gridTimer);
  if (on) set({ gridOn: true });
  else gridTimer = setTimeout(() => { if (!get().lineMode) set({ gridOn: false }); }, 900);
}
export function setLineMode(on: boolean) {
  set({ lineMode: on });
  if (on) { pause(); flashGrid(true); toast("Traza una línea sobre algo que debería estar recto", 3500); } else flashGrid(false);
}
/** Línea trazada en pantalla (en píxeles): endereza el clip para que quede recta. */
export function applyLine(dx: number, dy: number) {
  let phi = Math.atan2(dy, dx) * 180 / Math.PI;           // ángulo de la línea en pantalla
  if (phi > 90) phi -= 180; if (phi <= -90) phi += 180;    // misma línea trazada al revés
  if (Math.abs(phi) > 45) phi -= Math.sign(phi) * 90;      // casi vertical: se endereza como vertical
  setRotate((+get().settings!.rotate || 0) - phi);
  toast(`Enderezado ${(-phi > 0 ? "+" : "") + (-phi).toFixed(1)}°`);
  setLineMode(false);
}
export async function autoStraighten() {
  set({ rotBusy: true });
  try {
    await saveNow();
    const info = await postJSON(`/api/straighten?${q(clipOf())}`);
    patchSettings({ rotate: info.settings.rotate }); applyInfo(info, false);
    flashGrid(true); flashGrid(false); toast(info.message, 4000);
  } catch (e) { toast("Error: " + (e as Error).message); }
  set({ rotBusy: false });
}

// ---------------------------------------------------------------- manchas del sensor
// Con «Marcar manchas» cada clic pone un círculo SIN medir nada. Se mueven y agrandan con calma y,
// cuando todo está cuadrado, «Empezar» mide todas las manchas de una vez y limpia el video.
// Se marca sobre el ORIGINAL (sin girar ni estabilizar), porque la mancha está fija en el sensor.
export const draftOf = (): Spot[] => (get().settings!.spots || []).map((sp) => ({ ...sp, state: "ok" }));
export function setSpotMode(on: boolean) {
  if (on) { pause(); set({ spotDraft: draftOf() }); }
  set({ spotMode: on, spotBusy: null });
  loadFrame();
}
export async function spotsChanged() {
  markManual(); await saveNow();
  const info = await postJSON(`/api/spot/prepare?${q(clipOf())}`);
  setStab(info.stab); watchClean();
}
export function deleteSpot(i: number) {
  if (get().spotMode) set((s) => ({ spotDraft: s.spotDraft.filter((_, j) => j !== i) }));
  else { patchSettings({ spots: get().settings!.spots.filter((_, j) => j !== i) }); spotsChanged(); }
}
let cleanTimer: ReturnType<typeof setInterval> | null = null;
function watchClean() {
  if (cleanTimer) return;
  const clip = get().cur;
  cleanTimer = setInterval(async () => {
    if (get().cur !== clip) { clearInterval(cleanTimer!); cleanTimer = null; return; }
    const info = await getJSON(`/api/clip?${q(clip!)}`);
    setStab(info.stab);
    if (!info.stab.clean.running) {
      clearInterval(cleanTimer!); cleanTimer = null;
      if (info.stab.clean.ready) {
        set((s) => ({ info: { ...s.info!, src_id: info.src_id } }));
        stopPlayer(); if (!get().spotMode) loadFrame(); toast("Manchas quitadas del video");
      }
    }
  }, 2000);
}
/** «Empezar»: mide todas las manchas por medir y, si hay alguna buena, limpia el video. */
export async function startSpots() {
  const clip = get().cur!;
  const draft = get().spotDraft.map((s) => ({ ...s }));
  const todo = draft.filter((s) => s.state !== "ok");
  let i = 0;
  for (const sp of todo) {
    i++; sp.state = "busy"; set({ spotBusy: `Midiendo ${i} de ${todo.length}…`, spotDraft: draft.map((s) => ({ ...s })) });
    try {
      const r = await postJSON(`/api/spot/measure?${q(clip)}&x=${sp.x.toFixed(1)}&y=${sp.y.toFixed(1)}&r=${(sp.r / 1.2).toFixed(1)}`);
      Object.assign(sp, r, { state: "ok" });
    } catch { sp.state = "error"; }
    if (get().cur !== clip) return;
  }
  set({ spotBusy: null, spotDraft: draft.map((s) => ({ ...s })) });
  const bad = draft.filter((s) => s.state === "error").length;
  if (bad) { toast(`${bad} círculo${bad > 1 ? "s" : ""} sin mancha: muévelo justo encima o quítalo y pulsa Empezar otra vez`, 5000); return; }
  const spots = draft.map(({ x, y, r, a, s, fit }) => ({ x, y, r, a, s, fit }));
  patchSettings({ spots });
  setSpotMode(false);
  toast(`${spots.length} mancha${spots.length > 1 ? "s" : ""} lista${spots.length > 1 ? "s" : ""}: quitándolas del video…`);
  await spotsChanged();
}

// ---------------------------------------------------------------- ruido
let dnTimer: ReturnType<typeof setInterval> | null = null;
export function watchDenoise() {
  if (dnTimer) return;
  const clip = get().cur;
  dnTimer = setInterval(async () => {
    if (get().cur !== clip) { clearInterval(dnTimer!); dnTimer = null; return; }
    const info = await getJSON(`/api/clip?${q(clip!)}`);
    set((s) => ({ info: { ...s.info!, denoise_preview: info.denoise_preview, src_id: info.src_id } }));
    if (info.denoise_preview !== false) {
      clearInterval(dnTimer!); dnTimer = null;
      if (info.denoise_preview) { stopPlayer(); if (!get().playing) loadFrame(); toast("Vista con reducción de ruido lista"); }
    }
  }, 2000);
}
export async function setDenoise(v: string) {
  patchSettings({ denoise: v }); markManual(); stopPlayer();
  await saveNow(); if (get().noiseOpen) loadCrops();
  if (v !== "off") { api(`/api/proxy/prepare?${q(clipOf())}`, { method: "POST" }).catch(() => {}); watchDenoise(); }
  loadFrame();
}

// ---------------------------------------------------------------- ruido al 100%
export function toggleNoise() {
  const on = !get().noiseOpen;
  set({ noiseOpen: on });
  if (on) loadCrops();
}
export async function loadCrops() {
  const s = get(), c = s.crop, qs = `${q(s.cur!)}&t=${s.t.toFixed(2)}&cx=${c.x.toFixed(3)}&cy=${c.y.toFixed(3)}`;
  const dn = s.settings!.denoise === "off" ? "media" : s.settings!.denoise;
  set({ cropBLabel: `Con reducción: ${s.denoiseLabels[dn]}` + (s.settings!.denoise === "off" ? " (vista previa; el clip está en Apagado)" : "") });
  const [a, b] = await Promise.all([loadImage(`/api/crop?${qs}&dn=off`), loadImage(`/api/crop?${qs}&dn=${dn}`)]);
  views.cropA?.setImage(a); views.cropB?.setImage(b);
}

// ---------------------------------------------------------------- cortes
export function cutAt(t: number) {
  const d = get().info!.meta.duration, s = get().settings!;
  const secs: Settings["sections"] = (s.sections || []).length ? s.sections.map((x) => [...x] as [number, number, boolean]) : [[0, d, true]];
  const i = secs.findIndex(([a, b]) => t > a + 0.3 && t < b - 0.3);
  if (i < 0) return toast("Muy cerca de otro corte o del borde");
  const [a, b, on] = secs[i], x = +t.toFixed(3);
  secs.splice(i, 1, [a, x, on], [x, b, on]);
  patchSettings({ sections: secs }); sectionsChanged();
  toast(`Corte en ${fmt(t)} · clic en un tramo para descartarlo`);
}
export async function sectionsChanged() {
  patchSettings({ sections_auto: false }); markManual(); await saveNow();
}
export function toggleSection(i: number) {
  patchSettings({ sections: get().settings!.sections.map((x, j) => (j === i ? [x[0], x[1], !x[2]] : x)) as Settings["sections"] });
  sectionsChanged();
}
export function mergeSection(i: number) {
  const secs = get().settings!.sections.map((x) => [...x] as [number, number, boolean]);
  if (i + 1 >= secs.length) return;
  const [a, , on] = secs[i];
  secs.splice(i, 2, [a, secs[i + 1][1], on || secs[i + 1][2]]);
  patchSettings({ sections: secs.length === 1 ? [] : secs });
  sectionsChanged();
}
export function clearSections() { patchSettings({ sections: [] }); sectionsChanged(); }
export function setTrimIn() { const t = get().t; patchSettings({ trim_in: +t.toFixed(2) }); scheduleSave(); toast(`Entrada en ${fmt(t)}`); }
export function setTrimOut() { const t = get().t; patchSettings({ trim_out: +t.toFixed(2) }); scheduleSave(); toast(`Salida en ${fmt(t)}`); }
export function clearTrim() { patchSettings({ trim_in: 0, trim_out: null }); scheduleSave(); }
export async function setSegment(p: { enabled: boolean; min: string; max: string; max_slow: string }) {
  const min = Math.max(3, +p.min || 12);
  patchSettings({ segment: { enabled: p.enabled, min, max: Math.max(min, +p.max || 14), max_slow: parseFloat(p.max_slow) } });
  await saveNow();
}

// ---------------------------------------------------------------- estabilización
export async function setCutStab(i: number, value: string) {
  const cuts = get().info!.cuts || [];
  const lv = cuts.map((c, j) => (j === i ? value : c.stab));
  // el nivel del clip es el más alto de los cortes: es el que se ve en el visor
  const stabilize = lv.reduce((m, x) => (STAB_ORDER.indexOf(x) > STAB_ORDER.indexOf(m) ? x : m), "off");
  patchSettings({ cut_stab: stabilize === "off" ? [] : cuts.map((c, j) => ({ a: c.a, b: c.b, level: lv[j] })), stabilize });
  stopPlayer(); markManual(); await saveNow(); loadFrame();
}
export async function setStabilize(lv: string, method: string) {
  const s = get().settings!, cuts = get().info!.cuts || [];
  if (s.stabilize !== lv) {
    // con niveles por corte: los cortes sin estabilizar siguen así y los demás pasan al nivel nuevo
    const mixed = cuts.length > 1 && cuts.some((c) => c.stab === "off") && cuts.some((c) => c.stab !== "off");
    patchSettings({ cut_stab: lv !== "off" && mixed && s.stabilize !== "off"
      ? cuts.map((c) => ({ a: c.a, b: c.b, level: c.stab === "off" ? "off" : lv })) : [] });
  }
  patchSettings({ stabilize: lv, stab_method: method });
  stopPlayer(); markManual(); await saveNow(); loadFrame();
}
let compareWanted: string | null = null;
export async function stabPreview() {
  await saveNow();
  if (get().info!.stab && get().info!.stab.compare) return openCompare();
  compareWanted = get().cur;
  const info = await postJSON(`/api/stabilize?${q(clipOf())}`);
  setStab(info.stab); afterInfo();
}
export function openCompare() {
  pause();
  const s = get(), st = s.info!.stab || {};
  set((x) => ({ stabOpen: true, cmp: { ...x.cmp, label: `${s.cur} · ${s.stabLevels[s.settings!.stabilize]} · ${METHOD_NAME[st.method_used] || ""}`,
    src: `/api/compare?${q(s.cur!)}&v=${Date.now()}` } }));
}
export function closeCompare() { set((x) => ({ stabOpen: false, cmp: { ...x.cmp, src: "" } })); }
let stabTimer: ReturnType<typeof setInterval> | null = null;
export function watchStab() {
  if (stabTimer) return;
  const clip = get().cur;
  stabTimer = setInterval(async () => {
    if (get().cur !== clip) { clearInterval(stabTimer!); stabTimer = null; return; }
    const info = await getJSON(`/api/clip?${q(clip!)}`);
    set((s) => ({ info: { ...s.info!, stab: info.stab, src_id: info.src_id } }));
    if (!info.stab.running) {
      clearInterval(stabTimer!); stabTimer = null;
      if (info.stab.method_used) {
        const wasPlaying = get().playing;
        stopPlayer(); loadFrame(); if (get().noiseOpen) loadCrops();
        if (wasPlaying && !(compareWanted === clip && info.stab.compare)) play();
        if (compareWanted === clip && info.stab.compare) openCompare(); else toast("Vista estabilizada lista");
      }
      compareWanted = null;
    }
  }, 1500);
}
/** Al reproducir sin versión estabilizada: se prepara sola (la pide el reproductor). */
export function stabStarted(stab: ClipInfo["stab"]) { setStab(stab); afterInfo(); }

// ---------------------------------------------------------------- visor
export function setMode(mode: "after" | "split" | "before") {
  set({ mode });
  drawSplit();
}
export function drawSplit() {
  const { mode, split } = get(), v = views.view;
  if (!v) return;
  v.split = mode === "after" ? 0 : mode === "before" ? 1.01 : split;
  v.draw();
}
/** El visor gira con el ajuste, salvo al marcar manchas (se ve el sensor sin girar). */
export function drawRotate() {
  const v = views.view, s = get();
  if (!v || !s.settings) return;
  v.rot = s.spotMode ? 0 : +s.settings.rotate || 0;
  v.draw();
}

// ---------------------------------------------------------------- corrección automática
// La corrección tarda (sobre todo medir la vibración, que recorre el video entero): una tarjeta muestra
// en qué paso va según el motor, cuánto lleva y, con varios clips, cuánto falta.
export async function runAuto(names: string[], onClip: (i: number, n: number) => void) {
  const keys = Object.keys(AUTO_STEPS), out: ClipInfo[] = [];
  const t0 = Date.now(); let stage = "luz", stageT = Date.now(), cur = 0;
  const draw = () => {
    const n = names.length, i = keys.indexOf(stage);
    // dentro de una etapa la barra avanza despacio hacia su final, sin pasarse
    const before = keys.slice(0, i).reduce((a, k) => a + AUTO_STEPS[k][1], 0);
    const inStage = AUTO_STEPS[stage][1] * (1 - Math.exp(-(Date.now() - stageT) / 9000));
    const secs = Math.round((Date.now() - t0) / 1000);
    let note = "Puedes seguir mirando otros clips mientras tanto.";
    if (n > 1 && cur > 0) {
      const left = Math.round((Date.now() - t0) / cur * (n - cur) / 1000);
      note = `Quedan unos ${left < 90 ? left + " s" : Math.round(left / 60) + " min"}. ` + note;
    } else if (n > 1) note = `Unos 30–40 s por clip. ` + note;
    else note = "Suele tardar 30–40 s. " + note;
    set({
      autoCard: {
        title: n > 1 ? `Corrigiendo clip ${cur + 1} de ${n}` : "Corrigiendo con ✦ Auto",
        time: secs < 60 ? `${secs} s` : `${Math.floor(secs / 60)} min ${secs % 60} s`,
        clip: names[cur] ?? "", stepsDone: i, bar: (100 * (cur + before + inStage) / n), note,
      },
      panelBusy: names[cur] === get().cur,                // no se toca el clip que se está corrigiendo
    });
  };
  const poll = setInterval(async () => {
    try {
      const p = (await getJSON("/api/auto/progress"))[names[cur]];
      if (p && p.stage !== stage) { stage = p.stage; stageT = Date.now(); }
    } catch { /* sin datos */ }
    draw();
  }, 500);
  try {
    for (cur = 0; cur < names.length; cur++) {
      stage = "luz"; stageT = Date.now(); onClip(cur, names.length); draw();
      try { out.push(await postJSON(`/api/auto?${q(names[cur])}`)); }
      catch (e) { if (names.length === 1) throw e; toast(`${names[cur]}: ${(e as Error).message}`); }
      const info = out[out.length - 1];
      if (info && names.length > 1) {                       // la lista se va actualizando clip a clip
        set((s) => ({ clips: s.clips.map((c) => (c.name === info.name ? info : c)) }));
        if (info.name === get().cur) { applyInfo(info, true); refreshLut(); }
      }
    }
  } finally {
    clearInterval(poll); set({ panelBusy: false, autoCard: null });
  }
  return out;
}
export async function autoOne() {
  const name = get().cur!;
  set({ autoBusy: true });
  try {
    const info = await runAuto([name], () => {});
    if (info[0] && get().cur === name) { applyInfo(info[0], true); refreshLut(); }
    toast("✦ Listo: corrección automática aplicada");
  } catch (e) { toast("Error: " + (e as Error).message); }
  set({ autoBusy: false });
}
export async function autoAll() {
  // los clips que ajustaste a mano o aprobaste no se tocan
  const clips = get().clips;
  const todo = clips.filter((c) => !["manual", "aprobado"].includes(c.settings.status));
  const kept = clips.length - todo.length;
  if (!todo.length) { toast("Todos los clips tienen ajustes tuyos o están aprobados: no hay nada que corregir"); return; }
  if (!confirm(`Corregir automáticamente ${todo.length} clip${todo.length > 1 ? "s" : ""}?` +
    (kept ? `\n${kept} con ajustes tuyos o aprobados no se tocan.` : ""))) return;
  set({ autoAll: "" });
  await runAuto(todo.map((c) => c.name), (i, n) => set({ autoAll: `✦ Analizando ${i + 1}/${n}…` }));
  set({ autoAll: null });
  await reloadClips(); await selectClip(get().cur!);
  toast(`${todo.length} clip${todo.length > 1 ? "s" : ""} corregido${todo.length > 1 ? "s" : ""}${kept ? ` · ${kept} tuyos sin tocar` : ""}`);
}
