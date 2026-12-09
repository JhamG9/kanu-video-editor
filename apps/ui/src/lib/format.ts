// Formatos de texto que se repiten en toda la interfaz.

/** 75.3 → "1:15.3" */
export const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};

export const fmtSize = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(n / 1e6)) + " MB");

export const esc = (s: unknown) =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export const ago = (sec: number) => {
  const d = Date.now() / 1000 - sec;
  if (d < 60) return "ahora";
  if (d < 3600) return `hace ${Math.round(d / 60)} min`;
  if (d < 86400) return `hace ${Math.round(d / 3600)} h`;
  return `hace ${plural(Math.round(d / 86400), "día")}`;
};

export const hueCss = (h: number, s = 75, l = 55) => `hsl(${((h % 360) + 360) % 360} ${s}% ${l}%)`;

/** Nombre sin extensión: C0259.MP4 → C0259 */
export const clipShort = (n?: string | null) => (n || "").replace(/\.[^.]+$/, "");

/** Número corto de un clip para etiquetas: C0259 → 0259; DJI_20260816154636_0365_D → 0365 */
export const clipNum = (n: string) => {
  const b = clipShort(n), m = b.match(/_(\d{3,5})_[A-Z]$/) || b.match(/(\d{3,5})$/);
  return m ? m[1] : b.slice(-6);
};

export const shortPath = (p?: string | null) => (p || "").replace(/^\/Users\/[^/]+/, "~");
export const folderName = (p?: string | null) => (p || "").replace(/\/+$/, "").split("/").pop() || p || "";

/** JSON con las claves ordenadas: el servidor puede devolver los mismos ajustes en otro orden. */
export const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(",")}]`
    : v && typeof v === "object"
      ? `{${Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon((v as Record<string, unknown>)[k])).join(",")}}`
      : JSON.stringify(v);
