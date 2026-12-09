// Revisión para stock (🟢 🟡 🔵 🔴): la marca de Kanu o la puesta a mano, con su detalle.
import { useEffect } from "react";
import { useK, set } from "../store";
import { RV_HINT, RV_LABEL, RV_SHORT } from "../lib/constants";
import { clipNum, clipShort, esc } from "../lib/format";
import { setManualReview } from "../editor";
import type { Settings } from "../lib/api";
import { cx, hid } from "./Icons";

export function reviewOf(s?: Settings | null) {
  const r = s && s.review;
  if (!r || (!r.level && !r.manual)) return null;
  return { r, lv: r.manual || r.level as string };
}

/** Texto del detalle (lo que se ve al pasar el mouse). */
export function reviewTip(s: Settings) {
  const o = reviewOf(s); if (!o) return "";
  const { r, lv } = o, why: any[] = r.why || [];
  let h = `<h4 class="lv-${lv}">● ${RV_LABEL[lv]}${r.manual ? " · marcado a mano" : ""}</h4>`;
  const items = why.map((w) => `<li><b class="lv-${w.level}">${esc(w.title)}</b> — ${esc(w.detail)}</li>`);
  if (r.repeat) {
    const rp = r.repeat;
    items.push(`<li><b class="lv-repetido">Casi igual a ${esc(clipShort(rp.of))}</b> — misma vista${rp.minutes != null ? `, grabado con ${rp.minutes} min de diferencia` : ""}.`
      + ` Se queda ${esc(clipShort(rp.of))} porque se ve mejor (más nítido o con menos estabilización).`
      + (rp.others && rp.others.length ? ` También se parece a ${rp.others.map(clipShort).map(esc).join(", ")}.` : "")
      + ` Los bancos de stock suelen rechazar tomas casi iguales.</li>`);
  }
  h += items.length ? `<ul>${items.join("")}</ul>` : `<div>Foco, luz y movimiento en orden.</div>`;
  if (lv === "descartar") h += `<div class="dim">No se exporta al procesar una tanda. Si te sirve, cambia la marca a mano.</div>`;
  if (r.manual && r.manual !== r.level) h += `<div class="dim">Kanu lo había marcado como «${RV_LABEL[r.level] || "Bien"}».</div>`;
  return h;
}

export function ReviewChip({ s, short = false }: { s: Settings; short?: boolean }) {
  const o = reviewOf(s); if (!o) return null;
  const { r, lv } = o;
  const first = (r.why || []).find((w: any) => w.level === lv);
  const extra = short ? "" : lv === "repetido" && r.repeat ? ` de ${clipNum(r.repeat.of)}` : first ? ` · ${RV_SHORT[first.title] || ""}` : "";
  const tip = reviewTip(s);
  return <>
    <span className={cx("rv", `rv-${lv}`, r.manual && "manual")} data-tip={tip}>{RV_LABEL[lv]}{extra.replace(/ · $/, "")}</span>
    {r.repeat && lv !== "repetido" && <>{" "}<span className="rv rv-repetido" data-tip={tip}>Repetido</span></>}
  </>;
}

/** Marca del clip abierto y su menú para cambiarla a mano. */
export function ClipMarks() {
  const s = useK((x) => x.settings);
  const open = useK((x) => x.rvMenuOpen);
  const o = reviewOf(s);
  useEffect(() => {
    const click = (e: MouseEvent) => { if (!(e.target as Element).closest?.("#rvPick")) set({ rvMenuOpen: false }); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") set({ rvMenuOpen: false }); };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key); };
  }, []);
  const manual = o ? s!.review.manual : null, kanu = o ? s!.review.level || "bien" : "bien";
  const item = (v: string, cls: string, title: string, hint: React.ReactNode) => (
    <button key={v || "kanu"} data-v={v} className={(manual || "") === v ? "on" : ""}>
      <span className={`d ${cls}`}></span><span className={cx("t", v && "t-" + v)}>{title}</span><span className="h">{hint}</span>
    </button>
  );
  return (
    <div className="clip-marks"><span id="clipStatus" className={`status st-${s?.status ?? ""}`}>{s?.status}</span>
      <span id="clipReview">{s && <ReviewChip s={s} />}</span>
      <div id="rvPick" className={hid(!o, "rv-pick")}>
        <button id="rvPickBtn" className="rv-pick-btn" title="Cambiar la marca de este clip a mano"
          onClick={(e) => { e.stopPropagation(); set((x) => ({ rvMenuOpen: !x.rvMenuOpen })); }}>
          {o && (manual ? <><span className={`d d-${manual}`}></span>A mano ▾</> : "Cambiar marca ▾")}
        </button>
        <div id="rvMenu" className={hid(!open, "rv-menu")} role="menu"
          onClick={(e) => { const b = (e.target as Element).closest("button[data-v]") as HTMLElement | null; if (b) setManualReview(b.dataset.v!); }}>
          {o && <>
            {item("", "d-kanu", "Marca de Kanu", <>Dejar la de Kanu: <span className={`t-${kanu}`}>● {RV_LABEL[kanu]}</span></>)}
            <div className="sep"></div>
            {Object.keys(RV_LABEL).map((k) => item(k, "d-" + k, RV_LABEL[k], RV_HINT[k]))}
          </>}
        </div>
      </div>
    </div>
  );
}
