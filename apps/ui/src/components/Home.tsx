// Inicio: lo primero que se ve al abrir Kanu.
import { useEffect, useState } from "react";
import { useK, set } from "../store";
import { groupsOf, loadImage, type ClipInfo } from "../lib/api";
import { ago, clipShort, folderName, fmtSize, plural } from "../lib/format";
import { TIPS } from "../lib/constants";
import { openClip, openExports, openGroup, showTip } from "../general";
import { openBatch } from "../batch";
import { IcUpload, cx, hid } from "./Icons";

const thumbUrl = (c: ClipInfo, w = 320) => `/api/frame?clip=${encodeURIComponent(c.name)}&t=${(c.meta.duration * 0.4).toFixed(2)}&w=${w}`;
const openAbout = (e: React.MouseEvent) => { e.preventDefault(); set({ aboutOpen: true }); };

export function Home() {
  const atHome = useK((s) => s.atHome);
  const clips = useK((s) => s.clips);
  const cur = useK((s) => s.cur);
  const data = useK((s) => s.homeData) || { finals: { count: 0, bytes: 0, latest: [] } };
  const pending = useK((s) => s.jobsPending);
  const stabAvailable = useK((s) => s.stabAvailable);
  const groups = groupsOf(clips);
  const ok = clips.filter((c) => c.settings.status === "aprobado").length;
  const empty = !clips.length;
  const h = new Date().getHours();
  const last = clips.find((c) => c.name === (cur || data.last_edited));
  const pct = clips.length ? Math.round((ok / clips.length) * 100) : 0;

  return (
    <section id="home" className={hid(!atHome, "home")} aria-label="Inicio">
      <div className="home-wrap">
        <div className="hero" id="hero">
          <HeroBg clip={last} />
          <div className="hero-txt">
            <div className="hero-kicker" id="homeHello">{h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches"}</div>
            <h1 id="homeTitle">{empty ? "Bienvenido a Kanu" : <>¿Qué preparamos hoy<br />para stock?</>}</h1>
            <p id="homeLead">{empty
              ? "Tú sales a grabar. Sube tu primera tanda y Kanu se encarga del resto: color, ruido, estabilización, cortes y exportación en 4K."
              : `Tienes ${plural(clips.length, "video")} en ${plural(groups.length, "tanda")}` +
                (ok ? `, ${plural(ok, "aprobado")}` : "") +
                (data.finals.count ? ` y ${plural(data.finals.count, "final listo", "finales listos")} para subir.` : ".")}</p>
            <div className="hero-actions">
              <button className="primary big" id="homeUpload" onClick={openBatch}><IcUpload /> Subir videos</button>
              <button className={hid(!last, "glass big")} id="homeContinue" onClick={() => last && openClip(last.name)}>
                {last && <><img src={thumbUrl(last)} alt="" /><span>Seguir con <b>{clipShort(last.name)}</b><br /><small>{last.group?.title || ""}</small></span></>}
              </button>
            </div>
            <div className="hero-drop">o suelta los videos en cualquier parte de esta ventana</div>
          </div>
          <img className="hero-toucan" src="/static/icon.png?v=6" alt="" id="homeToucan" title="Acerca de Kanu" onClick={openAbout} />
        </div>

        <div className={hid(empty, "stats")} id="homeStats">
          <div className="stat"><div className="v">{clips.length}</div><div className="l">{clips.length === 1 ? "video" : "videos"} en {plural(groups.length, "tanda")}</div></div>
          <div className="stat ok"><div className="v">{ok}<span className="hint" style={{ fontSize: 14, fontWeight: 500 }}> / {clips.length}</span></div><div className="l">aprobados</div><div className="bar"><div style={{ width: `${pct}%` }}></div></div></div>
          <div className="stat"><div className="v">{data.finals.count}</div><div className="l">finales listos · {data.finals.bytes ? fmtSize(data.finals.bytes) : "0 MB"}</div></div>
          <div className="stat"><div className="v" id="statQueue">{pending}</div><div className="l">{pending ? "exportando ahora" : "en la cola · todo al día"}</div></div>
        </div>

        <div className={hid(stabAvailable !== false, "notice")} id="homeGyro">
          <span><b>Falta Gyroflow.</b> Todo funciona menos la estabilización. Es gratis.</span>
          <a href="https://gyroflow.xyz/download" target="_blank" rel="noopener">Descargar Gyroflow →</a>
        </div>

        <section className={hid(empty, "hsec")} id="homeTandasSec">
          <div className="hsec-h"><h2>Tus tandas</h2><span className="hint" id="homeTandasHint">{groups.length ? `${plural(groups.length, "tanda")} · la más reciente primero` : ""}</span></div>
          <div className="tandas" id="homeTandas">
            {groups.map((g) => {
              const okG = g.clips.filter((c) => c.settings.status === "aprobado").length;
              const man = g.clips.filter((c) => c.settings.status === "manual").length;
              const pics = g.clips.slice(0, 3);
              return (
                <button key={g.id} className="tanda" onClick={() => {
                  openGroup(g.id);
                  openClip((g.clips.find((c) => c.settings.status !== "aprobado") || g.clips[0]).name);
                }}>
                  <div className={cx("mosaic", pics.length < 3 && "one")}>
                    {(pics.length < 3 ? pics.slice(0, 1) : pics).map((c, i) => <img key={c.name} loading="lazy" src={thumbUrl(c, i ? 320 : 640)} alt="" />)}
                  </div>
                  <div className="info"><div className="nm" title={g.title}>{g.title}</div>
                    <div className="sub">{plural(g.clips.length, "video")}{g.sub ? " · " + g.sub : ""}{man ? ` · ${plural(man, "ajustado a mano", "ajustados a mano")}` : ""}</div>
                    <div className="prog"><div className="bar"><div style={{ width: `${Math.round((okG / g.clips.length) * 100)}%` }}></div></div>{okG}/{g.clips.length} aprobados</div></div>
                </button>
              );
            })}
          </div>
        </section>

        <section className={hid(!empty, "hsec")} id="homeSteps">
          <div className="hsec-h"><h2>Así de fácil</h2></div>
          <div className="steps">
            <div className="step"><span className="n">1</span><b>Sube tus videos</b><span>De la cámara, el dron o el celular. Los originales nunca se tocan.</span></div>
            <div className="step"><span className="n">2</span><b>Kanu los corrige</b><span>Color natural, ruido, estabilización, horizonte recto y cortes de 12 a 14 s.</span></div>
            <div className="step"><span className="n">3</span><b>Revisa y exporta</b><span>Compara antes y después, ajusta si quieres y exporta en 4K listo para stock.</span></div>
          </div>
        </section>

        <div className="hcols">
          <section className="hsec">
            <div className="hsec-h"><h2>Listos para subir</h2><button className="ghost small" id="homeOpenFinals" onClick={openExports}>Abrir carpeta</button></div>
            <div className="finals" id="homeFinals">
              {data.finals.latest.length ? <>
                {data.finals.latest.map((f: any) => (
                  <div key={f.name} className="final"><span className="dot"></span><span className="nm">{f.name}</span>
                    <span className="hint">{fmtSize(f.bytes)} · {ago(f.mtime)}</span></div>
                ))}
                {data.finals.count > data.finals.latest.length &&
                  <div className="more">y {plural(data.finals.count - data.finals.latest.length, "más", "más")} en <b title={data.export_dir || ""}>{folderName(data.export_dir) || "videos subir"}</b></div>}
              </> : <div className="final hint">Aún no hay finales. Cuando exportes, aparecen aquí listos para subir al banco de stock.</div>}
            </div>
          </section>
          <section className="hsec">
            <div className="hsec-h"><h2>¿Sabías que…?</h2><TipDots /></div>
            <Tip />
          </section>
        </div>

        <footer className="home-foot"><span id="homeVersion">{`Kanu ${data.version || ""}`.trim()}</span> · Dibujado a plumilla, hecho a pico · <a href="#" id="homeAbout" onClick={openAbout}>Acerca de Kanu</a></footer>
      </div>
    </section>
  );
}

/** Fondo del encabezado: un fotograma grande del último clip, que aparece cuando termina de cargar. */
function HeroBg({ clip }: { clip?: ClipInfo }) {
  const [bg, setBg] = useState<{ for: string; src: string; on: boolean } | null>(null);
  const name = clip?.name;
  useEffect(() => {
    if (!clip || bg?.for === clip.name) return;
    const src = thumbUrl(clip, 1600);
    setBg((b) => ({ for: clip.name, src: b?.src ?? "", on: false }));
    loadImage(src).then(() => setBg({ for: clip.name, src, on: true })).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  return <div className={cx("hero-bg", bg?.on && "on")} id="heroBg" style={bg?.src ? { backgroundImage: `url("${bg.src}")` } : undefined}></div>;
}

function TipDots() {
  const tip = useK((s) => s.tip);
  return (
    <div className="tip-dots" id="tipDots">
      {TIPS.map((_, j) => <button key={j} className={j === tip ? "on" : ""} data-i={j} aria-label={`Consejo ${j + 1}`} onClick={() => showTip(j)}></button>)}
    </div>
  );
}

function Tip() {
  const tip = useK((s) => s.tip);
  const anim = useK((s) => s.tipAnim);
  const [ic, t, body] = TIPS[tip];
  // la animación de cambio vuelve a empezar con cada consejo nuevo
  return (
    <div className={anim ? "tip swap" : "tip"} id="homeTip" key={anim}>
      <span className="ti">{ic}</span><div className="tb"><b>{t}</b><span dangerouslySetInnerHTML={{ __html: body }}></span></div>
    </div>
  );
}
