// Pruebas de las funciones puras compartidas: deben dar exactamente lo mismo que la interfaz anterior.
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import * as F from "./format";
import * as C from "./constants";
import { groupsOf, type ClipInfo } from "./api";

/** Funciones y constantes de la interfaz anterior (app.js), leídas tal cual para comparar. */
const legacy = (() => {
  const src = fs.readFileSync(path.resolve(__dirname, "../../../legacy-ui/app.js"), "utf8");
  const pick = (re: RegExp) => { const m = src.match(re); if (!m) throw new Error("no encontrado: " + re); return m[0]; };
  const code = [
    pick(/^const fmt = [^\n]+/m), pick(/^const SLIDERS = \{[\s\S]*?\n\};/m), pick(/^const HSL = [\s\S]*?\];/m),
    pick(/^const ZONES = [^\n]+/m), pick(/^const HSL_KEYS = [^\n]+/m), pick(/^const ZONE_KEYS = [^\n]+/m),
    pick(/^const COLOR_KEYS = [^\n]+/m), pick(/^const hueCss = [^\n]+/m), pick(/^const LABEL = \{[\s\S]*?\};/m),
    pick(/^const canon = [\s\S]*?;\n/m), pick(/^const RV_LABEL = [^\n]+/m), pick(/^const RV_SHORT = \{[\s\S]*?\};/m),
    pick(/^const clipShort = [^\n]+/m), pick(/^const clipNum = [^\n]+/m), pick(/^const RV_HINT = \{[\s\S]*?\};/m),
    pick(/^const AUTO_STEPS = \{[\s\S]*?\};/m), pick(/^const METHOD_NAME = [^\n]+/m), pick(/^const STAB_ORDER = [^\n]+/m),
    pick(/^const VIDEO_RE = [^\n]+/m), pick(/^const fmtSize = [^\n]+/m), pick(/^const PANEL_OPEN_DEFAULT = [^\n]+/m),
    pick(/^const shortPath = [^\n]+/m), pick(/^const folderName = [^\n]+/m), pick(/^const esc = [^\n]+/m),
    pick(/^const plural = [^\n]+/m), pick(/^const ago = [\s\S]*?\n\};/m), pick(/^const TIPS = \[[\s\S]*?\n\];/m),
    pick(/^function groupsOf\(clips\) \{[\s\S]*?\n\}/m),
  ].join("\n");
  const names = ["fmt", "SLIDERS", "HSL", "ZONES", "HSL_KEYS", "ZONE_KEYS", "COLOR_KEYS", "hueCss", "LABEL", "canon", "RV_LABEL",
    "RV_SHORT", "clipShort", "clipNum", "RV_HINT", "AUTO_STEPS", "METHOD_NAME", "STAB_ORDER", "VIDEO_RE", "fmtSize",
    "PANEL_OPEN_DEFAULT", "shortPath", "folderName", "esc", "plural", "ago", "TIPS", "groupsOf"];
  const ctx: Record<string, any> = { Date };
  vm.runInNewContext(code + `\nthis.out = {${names.join(",")}};`, ctx);
  return Object.assign(ctx.out as Record<string, any>, { ctx });
})();

const same = (a: unknown, b: unknown) => expect(JSON.stringify(a)).toBe(JSON.stringify(b));

describe("constantes iguales a la interfaz anterior", () => {
  for (const k of ["SLIDERS", "HSL", "ZONES", "HSL_KEYS", "ZONE_KEYS", "COLOR_KEYS", "LABEL", "RV_LABEL", "RV_SHORT", "RV_HINT",
    "AUTO_STEPS", "METHOD_NAME", "STAB_ORDER", "PANEL_OPEN_DEFAULT", "TIPS"] as const) {
    it(k, () => same((C as any)[k], legacy[k]));
  }
  it("VIDEO_RE", () => expect(String(C.VIDEO_RE)).toBe(String(legacy.VIDEO_RE)));
});

describe("formatos iguales a la interfaz anterior", () => {
  const nums = [0, 0.04, 0.05, 0.96, 1, 5.95, 9.99, 59.94, 59.96, 60, 61.3, 75.3, 599.9, 3600.4];
  it("fmt", () => { for (const n of nums) expect(F.fmt(n)).toBe(legacy.fmt(n)); });
  it("fmtSize", () => { for (const n of [0, 1, 4e5, 5e5, 1e6, 999e6, 1e9, 1.25e9, 12.34e9]) expect(F.fmtSize(n)).toBe(legacy.fmtSize(n)); });
  it("esc", () => { for (const s of ["a<b>&\"c'", 5, "«ñ»"]) expect(F.esc(s)).toBe(legacy.esc(s)); });
  it("plural", () => {
    for (const n of [0, 1, 2]) { expect(F.plural(n, "video")).toBe(legacy.plural(n, "video")); expect(F.plural(n, "final listo", "finales listos")).toBe(legacy.plural(n, "final listo", "finales listos")); }
  });
  it("ago", () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    legacy.ctx.Date = Date;                                  // el código anterior usa el mismo reloj detenido
    const now = Date.now() / 1000;
    for (const d of [5, 59, 61, 3599, 3601, 86399, 86401, 3 * 86400]) expect(F.ago(now - d)).toBe(legacy.ago(now - d));
    vi.useRealTimers();
  });
  it("hueCss", () => { for (const h of [-30, 0, 45, 359, 360, 390]) { expect(F.hueCss(h)).toBe(legacy.hueCss(h)); expect(F.hueCss(h, 20, 80)).toBe(legacy.hueCss(h, 20, 80)); } });
  it("clipShort y clipNum", () => {
    for (const n of ["C0259.MP4", "DJI_20260816154636_0365_D.MP4", "video.final.mov", "AB12.mp4", "x"]) {
      expect(F.clipShort(n)).toBe(legacy.clipShort(n)); expect(F.clipNum(n)).toBe(legacy.clipNum(n));
    }
  });
  it("shortPath y folderName", () => {
    for (const p of ["/Users/ana/Movies/videos subir", "/Volumes/Disco/finales/", "relativa", ""]) {
      expect(F.shortPath(p)).toBe(legacy.shortPath(p)); expect(F.folderName(p)).toBe(legacy.folderName(p));
    }
  });
  it("canon ordena las claves", () => {
    const a = { b: 1, a: [{ y: 2, x: null }], c: "z" }, b = { c: "z", a: [{ x: null, y: 2 }], b: 1 };
    expect(F.canon(a)).toBe(F.canon(b));
    expect(F.canon(a)).toBe(legacy.canon(a));
  });
});

describe("cajas de la lista", () => {
  const clip = (name: string, g?: ClipInfo["group"]) => ({ name, group: g }) as ClipInfo;
  const clips = [
    clip("a", { id: "d:2026-11-10", title: "10 nov", sub: "", sort: "2026-11-10" }),
    clip("b", { id: "t:1", title: "Tanda", sub: "nota", sort: "2026-11-20" }),
    clip("c", { id: "d:2026-11-10", title: "10 nov", sub: "", sort: "2026-11-10" }),
    clip("d"),
  ];
  it("igual que antes: la más reciente primero y los clips en su orden", () => same(groupsOf(clips), legacy.groupsOf(clips)));
  it("los clips sin caja van a «Videos»", () => expect(groupsOf([clip("x")])[0].title).toBe("Videos"));
});
