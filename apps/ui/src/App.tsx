// Kanu: la ventana completa. Misma estructura (ids y clases) que la interfaz anterior, para que el
// estilo y las pruebas sean los mismos.
import { useEffect } from "react";
import { useK, get, set, anyModal } from "./store";
import { init } from "./general";
import { addBatchFiles, openBatch } from "./batch";
import { closeCompare, cutAt, drawRotate, drawSplit, histStep, setLineMode, setSpotMode, setTrimIn, setTrimOut } from "./editor";
import { playRange, seekTo, step, togglePlay } from "./player";
import { Header, setSide } from "./components/Header";
import { Home } from "./components/Home";
import { ClipList } from "./components/ClipList";
import { Viewer } from "./components/Viewer";
import { Panel } from "./components/Panel";
import { AboutModal, BatchModal, ExportModal, JobsDrawer, SettingsModal, StabModal } from "./components/Modals";
import { AutoCard, HoverTip, ResumeBar, Toast } from "./components/Overlays";

function onKey(e: KeyboardEvent) {
  const s = get();
  if (e.key === "Escape") {
    // ventanas que se cierran con Escape (la de exportar no, como antes)
    if (s.stabOpen) closeCompare();
    set({ aboutOpen: false, settingsOpen: false, ...(s.batchBusy ? {} : { batchOpen: false }) });
  }
  if (s.atHome) return;                      // en Inicio no hay reproductor ni ajustes
  const t = e.target as HTMLElement;
  const typing = (t.tagName === "INPUT" && (t as HTMLInputElement).type !== "range") || t.tagName === "TEXTAREA";
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (mod && (k === "z" || k === "y") && !typing && !anyModal()) {
    e.preventDefault();
    histStep(k === "y" || e.shiftKey ? 1 : -1);
    return;
  }
  if (mod) return;   // no confundir ⌘C, ⌘B… con los atajos de una letra
  if (t.tagName === "INPUT" && (t as HTMLInputElement).type !== "range") return;
  if (t.tagName === "SELECT" || t.tagName === "TEXTAREA") return;
  if (anyModal()) return;                    // con una ventana abierta, sin atajos
  if (!s.info) return;
  if (e.key === "ArrowRight") { step(e.shiftKey ? 0.1 : 1); e.preventDefault(); }
  if (e.key === "ArrowLeft") { step(e.shiftKey ? -0.1 : -1); e.preventDefault(); }
  if (e.key === " " || e.key === "k" || e.key === "K") { if (t.tagName === "BUTTON") t.blur(); togglePlay(); e.preventDefault(); }
  if (e.key === "Escape" && s.lineMode) setLineMode(false);
  if (e.key === "Escape" && s.spotMode && !s.spotBusy) setSpotMode(false);
  if (e.key === "j" || e.key === "J") step(-5);
  if (e.key === "l" || e.key === "L") step(5);
  if (e.key === "Home") { seekTo(playRange()[0]); e.preventDefault(); }
  if (e.key === "i" || e.key === "I") setTrimIn();
  if (e.key === "c" || e.key === "C") cutAt(get().t);
  if (e.key === "b" || e.key === "B") setSide(!get().sideMini);
  if (e.key === "o" || e.key === "O") setTrimOut();
}

export function App() {
  const atHome = useK((s) => s.atHome);
  const sideMini = useK((s) => s.sideMini);
  useEffect(() => { document.body.classList.toggle("at-home", atHome); if (atHome) document.getElementById("home")!.scrollTop = 0; }, [atHome]);
  useEffect(() => { document.body.classList.toggle("side-mini", sideMini); }, [sideMini]);

  useEffect(() => {
    document.addEventListener("keydown", onKey);
    // soltar videos en cualquier parte abre la tanda (y evita que el navegador los abra)
    const over = (e: DragEvent) => e.preventDefault();
    const drop = async (e: DragEvent) => {
      e.preventDefault();
      const t = e.target as Element;
      if (t.closest && (t.closest("#dropZone") || t.closest("#settingsModal"))) return;
      if (e.dataTransfer?.files.length) { const f = [...e.dataTransfer.files]; await openBatch(); addBatchFiles(f); }
    };
    document.addEventListener("dragover", over);
    document.addEventListener("drop", drop);
    // el visor sigue el giro y la cortina
    const unsub = useK.subscribe((s, p) => {
      if (s.settings?.rotate !== p.settings?.rotate || s.spotMode !== p.spotMode || s.info !== p.info) drawRotate();
      if (s.mode !== p.mode || s.split !== p.split) drawSplit();
    });
    init();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("dragover", over);
      document.removeEventListener("drop", drop);
      unsub();
    };
  }, []);

  return <>
    <Header />
    <HoverTip />
    <ResumeBar />
    <Home />
    <main>
      <ClipList />
      <Viewer />
      <Panel />
    </main>
    <BatchModal />
    <SettingsModal />
    <AboutModal />
    <ExportModal />
    <StabModal />
    <JobsDrawer />
    <Toast />
    <AutoCard />
  </>;
}
