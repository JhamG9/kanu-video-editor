// Comunicación con el motor de Kanu (FastAPI en el mismo origen).

export async function api(url: string, opts: RequestInit = {}) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
  return r;
}

export const getJSON = async <T = any>(url: string): Promise<T> => (await api(url)).json();

export const postJSON = async <T = any>(url: string, body?: unknown): Promise<T> =>
  (await api(url, body === undefined ? { method: "POST" } : { method: "POST", body: JSON.stringify(body) })).json();

export const q = (clip: string) => `clip=${encodeURIComponent(clip)}`;

export function loadImage(url: string) {
  return new Promise<HTMLImageElement>((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = url;
  });
}

/** Sube un archivo con progreso (fetch no informa el avance de la subida). */
export function uploadFile(file: File, dest: string | undefined, onprog: (frac: number) => void) {
  return new Promise<any>((res, rej) => {
    const x = new XMLHttpRequest();
    x.open("PUT", `/api/upload?name=${encodeURIComponent(file.name)}${dest ? "&dest=" + dest : ""}`);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onprog(e.loaded / e.total); };
    x.onload = () => {
      const r = JSON.parse(x.responseText || "{}");
      x.status < 300 ? res(r) : rej(new Error(r.error || x.statusText));
    };
    x.onerror = () => rej(new Error("se cortó la conexión"));
    x.send(file);
  });
}

// ---------------------------------------------------------------- tipos de lo que devuelve el motor
export type Settings = Record<string, any> & {
  status: string;
  segment: { enabled: boolean; min: number; max: number; max_slow: number };
  sections: [number, number, boolean][];
  spots: Spot[];
};
export type Spot = { x: number; y: number; r: number; a: number; s: number; fit?: unknown; state?: string };
export type Cut = { section: number; len: number; speed: number; stab: string; a: number; b: number; fps: number };
export type ClipInfo = {
  name: string;
  meta: { duration: number; width: number; height: number; fps: number };
  settings: Settings;
  src_id?: string;
  denoise_preview: boolean | null;
  segments: [number, number][];
  plan: { speed: number; fps: number; clip_len: number; short: boolean };
  stab: Record<string, any> & { clean: { running: boolean; error: string | null; ready: boolean } };
  group?: { id: string; title: string; sub: string; sort: string };
  cuts: Cut[];
};
export type Group = { id: string; title: string; sub: string; sort: string; clips: ClipInfo[] };

/** Cajas de la lista: una por tanda subida o por día de grabación; la más reciente primero. */
export function groupsOf(clips: ClipInfo[]): Group[] {
  const m = new Map<string, Group>();
  for (const c of clips) {
    const g = c.group || { id: "x", title: "Videos", sub: "", sort: "" };
    if (!m.has(g.id)) m.set(g.id, { ...g, clips: [] });
    m.get(g.id)!.clips.push(c);
  }
  return [...m.values()].sort((a, b) => (a.sort < b.sort ? 1 : -1));
}
