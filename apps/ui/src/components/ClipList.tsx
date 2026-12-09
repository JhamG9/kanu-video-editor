// Lista de clips a la izquierda: una caja por tanda subida o por día de grabación.
import { useK, set } from "../store";
import { groupsOf, type ClipInfo } from "../lib/api";
import { clipShort, fmt } from "../lib/format";
import { saveOpenGroups } from "../general";
import { openBatch } from "../batch";
import { selectClip } from "../editor";
import { ReviewChip, reviewOf } from "./Review";
import { cx } from "./Icons";

export function ClipList() {
  const clips = useK((s) => s.clips);
  const cur = useK((s) => s.cur);
  const ready = useK((s) => s.ready);
  const openGroups = useK((s) => s.openGroups);
  const closedByUser = useK((s) => s.closedByUser);
  if (ready && !clips.length) {
    return (
      <aside id="clipList" className="clips">
        <div className="empty"><div className="empty-ic">⇪</div><b>Aún no hay videos</b>
          <span className="hint">Sube tu primera tanda o suelta los archivos aquí.</span>
          <button className="primary" id="emptyUpload" onClick={openBatch}>Subir videos</button></div>
      </aside>
    );
  }
  return (
    <aside id="clipList" className="clips">
      {groupsOf(clips).map((g) => {
        const has = g.clips.some((c) => c.name === cur);
        const open = openGroups.includes(g.id) || (has && !closedByUser.includes(g.id));
        const ok = g.clips.filter((c) => c.settings.status === "aprobado").length;
        const n = g.clips.length;
        return (
          <section key={g.id} className={cx("grp", open && "open")}>
            <div className="grp-head" title={`${g.title} · ${n} video${n > 1 ? "s" : ""}`} onClick={() => toggleGroup(g.id, open)}>
              <span className="chev">▸</span><span className="cnt">{n}</span>
              <div className="grp-t"><div className="nm">{g.title}</div>
                <div className="sub">{n} video{n > 1 ? "s" : ""}{g.sub ? " · " + g.sub : ""}{ok ? ` · ${ok} aprobado${ok > 1 ? "s" : ""}` : ""}</div></div>
            </div>
            <div className="grp-body">
              {g.clips.map((c) => <ClipCard key={c.name} c={c} on={c.name === cur} />)}
            </div>
          </section>
        );
      })}
    </aside>
  );
}

function toggleGroup(id: string, open: boolean) {
  if (!open) set((s) => ({ openGroups: [...s.openGroups.filter((x) => x !== id), id], closedByUser: s.closedByUser.filter((x) => x !== id) }));
  else set((s) => ({ openGroups: s.openGroups.filter((x) => x !== id), closedByUser: [...s.closedByUser.filter((x) => x !== id), id] }));
  saveOpenGroups();
}

function ClipCard({ c, on }: { c: ClipInfo; on: boolean }) {
  const stabLevels = useK((s) => s.stabLevels);
  const denoiseLabels = useK((s) => s.denoiseLabels);
  const st = c.settings.status, dn = c.settings.denoise, sb = c.settings.stabilize;
  const spots = c.settings.spots || [];
  const extra = [sb !== "off" ? `Estab. ${(stabLevels || {})[sb] || sb}` : "", dn !== "off" ? `Ruido ${denoiseLabels[dn] || dn}` : "",
    spots.length ? `${spots.length} mancha${spots.length > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
  return (
    <div className={cx("clip", on && "on")} onClick={() => selectClip(c.name)}>
      <div className="thumb"><img loading="lazy" src={`/api/frame?clip=${encodeURIComponent(c.name)}&t=${(c.meta.duration * 0.4).toFixed(2)}&w=320`} />
        {st === "aprobado" && <span className="ok-mark" title="Aprobado">✓</span>}</div>
      <div className="meta"><div className="nm">{clipShort(c.name)}</div>
        <div className="sub">{fmt(c.meta.duration)} · {clipBadge(c)}</div>
        <div className="sub"><span className={`status st-${st}`}>{st}</span></div>
        {reviewOf(c.settings) && <div className="sub rv-row"><ReviewChip s={c.settings} short /></div>}
        {extra && <div className="sub dim">{extra}</div>}</div>
    </div>
  );
}

export function clipBadge(c: ClipInfo) {
  const n = c.segments.length, p = c.plan;
  return `${n} clip${n > 1 ? "s" : ""}${p.speed > 1.001 ? ` · ${p.speed.toFixed(1)}×` : ""}${p.short ? " · corto" : ""}`;
}
