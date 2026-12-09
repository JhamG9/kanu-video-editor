// Reproducción y fotogramas del visor. Se reproduce una copia ligera (1080p) que el motor prepara por
// clip; el color se aplica encima con la misma LUT, así que los controles siguen funcionando mientras
// el video corre. En pausa se muestra un fotograma en alta.
import { api, loadImage, postJSON, q } from "./lib/api";
import { get, set, toast } from "./store";
import { views } from "./gl/views";
import { loadCrops, stabStarted } from "./editor";

const P: { v: HTMLVideoElement | null; url: string | null; raf: number } = { v: null, url: null, raf: 0 };

export const playRange = (): [number, number] => {
  const s = get(), d = s.info!.meta.duration;
  return [s.settings!.trim_in || 0, Math.min(s.settings!.trim_out || d, d)];
};
const stabPlayable = () => { const st = get().info!.stab || {}; return st.method_used || st.proxy_stab || null; };
const proxyUrl = () => {
  const s = get();
  return `/api/proxy?${q(s.cur!)}&k=${s.settings!.stabilize}_${stabPlayable() || "orig"}_${s.settings!.denoise}_${s.info!.denoise_preview ? 1 : 0}_${(s.info!.cuts || []).map((c) => c.stab[0]).join("")}`;
};
const waitEvent = (el: HTMLElement, ok: string, bad = "error") => new Promise<void>((res, rej) => {
  const a = () => { el.removeEventListener(bad, b); res(); };
  const b = () => { el.removeEventListener(ok, a); rej(new Error("no se pudo cargar el video")); };
  el.addEventListener(ok, a, { once: true }); el.addEventListener(bad, b, { once: true });
});

export async function play() {
  const s = get();
  if (s.playing || s.playerLoading || !s.cur) return;
  const clip = s.cur, url = proxyUrl();
  // si el clip lleva estabilización y aún no hay versión estabilizada, se prepara sola y luego se cambia
  const unstab = s.settings!.stabilize !== "off" && !!s.stabAvailable && !stabPlayable();
  set({ unstab });
  if (unstab && !(s.info!.stab || {}).running && !(s.info!.stab || {}).error) {
    postJSON(`/api/stabilize?${q(clip)}`).then((info) => { if (get().cur === clip) stabStarted(info.stab); }).catch(() => {});
  }
  if (!P.v) {
    P.v = document.createElement("video"); P.v.playsInline = true; P.v.preload = "auto";
    // por si el navegador frena requestAnimationFrame (pestaña en segundo plano): el fin del tramo se controla aquí también
    const guard = () => {
      if (!get().playing) return;
      const [a0, b0] = playRange();
      if (P.v!.ended || P.v!.currentTime >= b0 - 0.02) {
        if (get().loop) { P.v!.currentTime = a0; P.v!.play().catch(() => {}); } else pause();
      }
    };
    P.v.addEventListener("timeupdate", guard); P.v.addEventListener("ended", guard);
  }
  const v = P.v; v.muted = s.muted;
  const [a, b] = playRange();
  if (s.t < a || s.t >= b - 0.05) set({ t: a });
  try {
    if (P.url !== url) {
      set({ playerLoading: true, viewLoading: true });
      P.url = url; v.src = url; await waitEvent(v, "loadeddata");
    }
    if (get().cur !== clip) return;
    v.currentTime = get().t; await waitEvent(v, "seeked");
    set({ playing: true }); frameReq++;
    await v.play();
    tick();
  } catch (e) { P.url = null; set({ playing: false }); toast("Error al reproducir: " + (e as Error).message); }
  finally { set({ playerLoading: false, viewLoading: false }); }
}

function tick() {
  if (!get().playing) return;
  const v = P.v!, [a, b] = playRange(), s = get();
  if (v.readyState >= 2) views.view?.setVideo(v);
  let t = v.currentTime;
  // se ve como sale: los tramos descartados se saltan y los ralentizados van a cámara lenta
  const secs = s.settings!.sections || [];
  const off = secs.find(([x, y, on]) => !on && t >= x && t < y - 0.02);
  if (off) {
    const next = secs.find(([x, , on]) => on && x >= off[1] - 0.001 && x < b);
    if (next) { v.currentTime = t = next[0]; } else { v.currentTime = t = b; }
  }
  set({ t });
  const cut = (s.info!.cuts || []).find((c) => t >= c.a && t < c.b);
  const rate = cut && cut.speed > 1.001 ? 1 / cut.speed : 1;
  if (Math.abs(v.playbackRate - rate) > 0.001) v.playbackRate = rate;
  if (t >= b - 0.02 || v.ended) {
    if (s.loop) { v.currentTime = a; if (v.paused) v.play(); }
    else { pause(); return; }
  }
  P.raf = requestAnimationFrame(tick);
}

export function pause(reload = true) {
  if (!get().playing) return;
  cancelAnimationFrame(P.raf); P.v!.pause();
  set({ playing: false, t: P.v!.currentTime });
  if (reload) { loadFrame(); if (get().noiseOpen) loadCrops(); }
}
export const togglePlay = () => (get().playing ? pause() : play());
export function seekTo(t: number) {
  const s = get();
  const nt = Math.min(Math.max(t, 0), s.info!.meta.duration - 0.05);
  set({ t: nt });
  if (s.playing) P.v!.currentTime = nt; else loadFrame();
}
export const step = (d: number) => seekTo(get().t + d);
export function stopPlayer() { pause(false); P.url = null; }
export function toggleLoop() { set((s) => ({ loop: !s.loop })); }
export function toggleMute() { const m = !get().muted; set({ muted: m }); if (P.v) P.v.muted = m; }
/** Mientras se reproduce, mover la barra de tiempo mueve el video. */
export function scrubTo(t: number) {
  set({ t });
  if (get().playing) { P.v!.currentTime = t; return true; }
  return false;
}

let frameReq = 0;
export async function loadFrame() {
  const s = get();
  if (s.playing || !s.cur) return;
  const id = ++frameReq;
  set({ viewLoading: true });
  try {
    const img = await loadImage(`/api/frame?${q(s.cur)}&t=${s.t.toFixed(2)}&w=1920${s.spotMode ? "&orig=1" : `&src=${encodeURIComponent(s.info!.src_id || "")}`}`);
    if (id === frameReq) views.view?.setImage(img);
  } finally { if (id === frameReq) set({ viewLoading: false }); }
}

/** Preparar la copia de reproducción del clip (en segundo plano). */
export const prepareProxy = (clip: string) => api(`/api/proxy/prepare?${q(clip)}`, { method: "POST" }).catch(() => {});
