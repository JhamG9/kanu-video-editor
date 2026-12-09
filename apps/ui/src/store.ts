// Estado de la interfaz en un solo lugar (Zustand). Los componentes leen de aquí y la lógica
// (editor.ts, player.ts, batch.ts, app.ts) lo cambia con set().
import { create } from "zustand";
import type { ClipInfo, Settings, Spot } from "./lib/api";

export type BatchFile = { file: File; name: string; prog: number; status: string };
export type Progress = { title: string; stage: string; detail: string; frac: number; done: boolean; error: string | null };
export type AutoCard = { title: string; time: string; clip: string; stepsDone: number; bar: number; note: string };

export type State = {
  ready: boolean;
  // clips y clip abierto
  clips: ClipInfo[];
  cur: string | null;
  info: ClipInfo | null;
  settings: Settings | null;
  t: number;
  damagedShown: string;
  // catálogos del motor
  presets: Record<string, string>;
  denoiseLabels: Record<string, string>;
  stabLevels: Record<string, string>;
  stabMethods: Record<string, string>;
  stabAvailable: boolean | undefined;
  // visor
  mode: "after" | "split" | "before";
  split: number;
  viewLoading: boolean;
  flash: { text: string; n: number };
  gridOn: boolean;
  noiseOpen: boolean;
  crop: { x: number; y: number };
  cropBLabel: string;
  lineMode: boolean;
  spotMode: boolean;
  spotDraft: Spot[];
  spotBusy: string | null;
  // reproductor
  playing: boolean;
  playerLoading: boolean;
  loop: boolean;
  muted: boolean;
  unstab: boolean;
  // panel
  histVer: number;
  clipboard: Record<string, unknown> | null;
  panelOpen: string[];
  panelBusy: boolean;
  autoBusy: boolean;
  autoAll: string | null;
  rotBusy: boolean;
  rvMenuOpen: boolean;
  hslCur: string;
  whyOpen: boolean;
  // lista
  openGroups: string[];
  closedByUser: string[];
  sideMini: boolean;
  // inicio
  atHome: boolean;
  homeData: any;
  tip: number;
  tipAnim: number;
  // ventanas
  aboutOpen: boolean;
  exportOpen: boolean;
  settingsOpen: boolean;
  batchOpen: boolean;
  stabOpen: boolean;
  jobsOpen: boolean;
  // exportación y cola
  exClips: string[];
  exPresets: string[];
  exAudio: boolean;
  exUpload: boolean;
  exportDir: { path: string; custom?: boolean } | null;
  jobs: any[];
  jobsPending: number;
  // tanda
  batchFiles: BatchFile[];
  batchBusy: boolean;
  batchOptions: Record<string, string>;
  batchChecked: string[];
  batchTitle: string;
  batchNote: string;
  batchMin: string;
  batchMax: string;
  batchSpace: any | null;
  batchStateText: string;
  progress: Progress | null;
  progressShown: boolean;
  pill: { on: boolean; done: boolean; text: string };
  // ajustes
  style: any | null;
  workDir: any | null;
  setUpload: string;
  // sistema y avisos
  sys: any;
  toast: { msg: string; on: boolean; n: number };
  autoCard: AutoCard | null;
  // comparar estabilización
  cmp: { label: string; src: string; rate: number; grid: boolean };
};

const ls = <T,>(k: string, f: (v: string | null) => T, d: T): T => {
  try { return f(localStorage.getItem(k)); } catch { return d; }
};

export const useK = create<State>(() => ({
  ready: false,
  clips: [], cur: null, info: null, settings: null, t: 0, damagedShown: "",
  presets: {}, denoiseLabels: {}, stabLevels: {}, stabMethods: {}, stabAvailable: undefined,
  mode: "after", split: 0.5, viewLoading: false, flash: { text: "", n: 0 }, gridOn: false,
  noiseOpen: false, crop: { x: 0.5, y: 0.6 }, cropBLabel: "Con reducción",
  lineMode: false, spotMode: false, spotDraft: [], spotBusy: null,
  playing: false, playerLoading: false, loop: true, muted: true, unstab: false,
  histVer: 0, clipboard: null,
  panelOpen: ls("kanu.panel", (v) => (v ? JSON.parse(v) : null), null) ?? ["Enderezar", "Luz", "Color"],
  panelBusy: false, autoBusy: false, autoAll: null, rotBusy: false, rvMenuOpen: false, hslCur: "red",
  whyOpen: ls("kanu.whyOpen", (v) => v === "1", false),
  openGroups: ls("kanu.groups", (v) => JSON.parse(v || "[]"), []), closedByUser: [],
  sideMini: ls("kanu.sideMini", (v) => !!v, false),
  atHome: false, homeData: null, tip: 0, tipAnim: 0,
  aboutOpen: false, exportOpen: false, settingsOpen: false, batchOpen: false, stabOpen: false, jobsOpen: false,
  exClips: [], exPresets: [], exAudio: false, exUpload: true, exportDir: null, jobs: [], jobsPending: 0,
  batchFiles: [], batchBusy: false, batchOptions: {}, batchChecked: [], batchTitle: "", batchNote: "",
  batchMin: "12", batchMax: "14", batchSpace: null, batchStateText: "", progress: null, progressShown: false,
  pill: { on: false, done: false, text: "" },
  style: null, workDir: null, setUpload: "",
  sys: {}, toast: { msg: "", on: false, n: 0 }, autoCard: null,
  cmp: { label: "", src: "", rate: 1, grid: true },
}));

export const get = useK.getState;
export const set = useK.setState;

/** Cambia ajustes del clip abierto (siempre un objeto nuevo, para que React vuelva a pintar). */
export const patchSettings = (p: Partial<Settings>) => set((s) => ({ settings: { ...s.settings!, ...p } as Settings }));

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string, ms = 2600) {
  set((s) => ({ toast: { msg, on: true, n: s.toast.n + 1 } }));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => set((s) => ({ toast: { ...s.toast, on: false } })), ms);
}

/** ¿Hay alguna ventana (modal) abierta? Con una abierta no hay atajos de teclado. */
export const anyModal = () => {
  const s = get();
  return s.aboutOpen || s.exportOpen || s.settingsOpen || s.batchOpen || s.stabOpen;
};
