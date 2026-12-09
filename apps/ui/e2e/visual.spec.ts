// La interfaz nueva debe verse igual que la anterior: se abren las dos lado a lado (cada una con su
// motor y los mismos videos de prueba), se hace lo mismo en ambas y se comparan las capturas píxel a píxel.
// Solo corre en el proyecto «react» y necesita el servidor de «legacy» (KANU_E2E sin filtrar).
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

const URLS = { legacy: "http://localhost:8791", react: "http://localhost:8792" };
const OUT = path.resolve("test-results/visual");

function reset(name: string) {
  const data = path.resolve(`e2e/.data/${name}`);
  for (const d of ["ajustes", "tandas", "estilo"]) {
    const p = path.join(data, d);
    if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) fs.rmSync(path.join(p, f), { recursive: true, force: true });
  }
  fs.rmSync(path.join(data, "preferencias.json"), { force: true });
}

/** Peticiones al motor en curso por página (sin contar los sondeos periódicos de la cola). */
const inflight = new WeakMap<Page, Set<unknown>>();
function track(page: Page) {
  const set = new Set<unknown>(); inflight.set(page, set);
  const poll = (u: string) => /\/api\/(jobs|auto\/progress|batch|system)\b/.test(u);
  page.on("request", (r) => { if (!poll(r.url())) set.add(r); });
  page.on("response", (r) => { if (r.status() >= 500) console.log(`500 ${page.url()} → ${r.url()}`); });
  page.on("pageerror", (e) => console.log(`error ${page.url()}: ${e.message}`));
  for (const ev of ["requestfinished", "requestfailed"] as const) page.on(ev, (r) => set.delete(r));
  return page;
}

/** Espera a que no quede nada cargando: peticiones, imágenes, fotograma del visor y fondo de Inicio. */
async function settle(page: Page) {
  await expect(page.locator("#loading")).toBeHidden();
  const set = inflight.get(page);
  if (set) for (let quiet = 0, t = 0; quiet < 3 && t < 100; t++) { await page.waitForTimeout(150); quiet = set.size ? 0 : quiet + 1; }
  await page.waitForFunction(() => [...document.images].every((i) => i.complete || i.loading === "lazy"));
  await page.waitForTimeout(700);
}

async function shot(page: Page) {
  return PNG.sync.read(await page.screenshot({ animations: "disabled", caret: "hide" }));
}

/** Compara las dos capturas; guarda las tres imágenes si difieren más de lo tolerado. */
async function same(a: Page, b: Page, name: string, maxRatio = 0.002) {
  const [x, y] = [await shot(a), await shot(b)];
  expect(`${y.width}x${y.height}`).toBe(`${x.width}x${x.height}`);
  const diff = new PNG({ width: x.width, height: x.height });
  const n = pixelmatch(x.data, y.data, diff.data, x.width, x.height, { threshold: 0.1 });
  const ratio = n / (x.width * x.height);
  console.log(`visual ${name}: ${n} px distintos`);
  if (ratio > maxRatio || n > 100) {
    fs.mkdirSync(OUT, { recursive: true });
    for (const [k, img] of [["legacy", x], ["react", y], ["diff", diff]] as const) fs.writeFileSync(path.join(OUT, `${name}-${k}.png`), PNG.sync.write(img));
  }
  expect(ratio, `${name}: ${n} píxeles distintos (ver test-results/visual/${name}-diff.png)`).toBeLessThanOrEqual(maxRatio);
}

/** Hace lo mismo en las dos interfaces. */
async function both(pages: Page[], fn: (p: Page) => Promise<unknown>) {
  for (const p of pages) await fn(p);
  for (const p of pages) await settle(p);
}

test.describe("Se ve igual que la interfaz anterior", () => {
  test.skip(!(process.env.KANU_E2E ?? "legacy,react").split(",").includes("legacy"), "necesita los dos servidores");
  let L: Page, R: Page;
  test.beforeEach(async ({ browser }) => {
    reset("legacy"); reset("react");
    const ctx = { viewport: { width: 1440, height: 900 }, locale: "es-CO", timezoneId: "America/Bogota" };
    L = track(await (await browser.newContext(ctx)).newPage());
    R = track(await (await browser.newContext(ctx)).newPage());
    await both([L, R], async (p) => {
      await p.goto(p === L ? URLS.legacy : URLS.react);
      await expect(p.locator("#home")).toBeVisible();
      await expect(p.locator("#clipName")).toHaveText(/\.mp4$/);
      await expect(p.locator("#heroBg")).toHaveClass(/on/);
    });
  });
  test.afterEach(async () => { await L.context().close(); await R.context().close(); });

  test("Inicio", async () => {
    await same(L, R, "inicio");
    await both([L, R], (p) => p.locator("#tipDots button").nth(3).click());
    await same(L, R, "inicio-consejo");
  });

  test("editor con un clip", async () => {
    await both([L, R], (p) => p.locator("#btnHome").click());
    await same(L, R, "editor");
    await both([L, R], (p) => p.locator('#viewMode button[data-mode="split"]').click());
    await same(L, R, "editor-dividido");
  });

  test("panel con todas las secciones abiertas y cambios", async () => {
    await both([L, R], async (p) => {
      await p.locator("#btnHome").click();
      for (const k of await p.locator(".pnl").all()) if (!(await k.getAttribute("class"))!.includes("open")) await k.locator(".pnl-head").click();
      await p.locator('#hslSw .sw[data-c="blue"]').click();
      await p.locator("#btnRotP").click();
      await p.locator("#btnRotP").click();
    });
    await same(L, R, "panel-arriba");
    await both([L, R], (p) => p.locator("#panel").evaluate((e) => (e.scrollTop = e.scrollHeight)));
    await same(L, R, "panel-abajo");
  });

  test("línea de tiempo con cortes", async () => {
    await both([L, R], async (p) => {
      await p.locator("#btnHome").click();
      for (const k of ["ArrowRight", "c", "ArrowRight", "c"]) await p.keyboard.press(k);
      await p.locator("#secBar .sec").nth(1).click();
    });
    await same(L, R, "cortes");
  });

  test("ventanas", async () => {
    await both([L, R], async (p) => { await p.locator("#btnHome").click(); await p.locator("#btnExport").click(); });
    await same(L, R, "exportar");
    await both([L, R], async (p) => { await p.locator("#exCancel").click(); await p.locator("#btnBatch").click(); });
    await same(L, R, "subir");
    await both([L, R], async (p) => { await p.locator("#batchCancel").click(); await p.locator("#btnSettings").click(); });
    await same(L, R, "ajustes");
    await both([L, R], async (p) => { await p.locator("#setClose").click(); await p.locator("#brand").click(); });
    await same(L, R, "acerca");
    await both([L, R], async (p) => { await p.locator("#iconModal").click(); await p.locator("#btnJobs").click(); });
    await same(L, R, "cola");
  });

  test("lista achicada y sin videos", async ({ browser }) => {
    await both([L, R], async (p) => { await p.locator("#btnHome").click(); await p.keyboard.press("b"); await p.waitForTimeout(400); });
    await same(L, R, "lista-achicada");
    const ctx = { viewport: { width: 1440, height: 900 }, locale: "es-CO", timezoneId: "America/Bogota" };
    const [l, r] = [track(await (await browser.newContext(ctx)).newPage()), track(await (await browser.newContext(ctx)).newPage())];
    await both([l, r], async (p) => { await p.goto(p === l ? "http://localhost:8793" : "http://localhost:8794"); await expect(p.locator("#homeTitle")).toHaveText("Bienvenido a Kanu"); });
    await same(l, r, "vacio-inicio");
    await both([l, r], (p) => p.locator("#btnHome").click());
    await same(l, r, "vacio-editor");
    await l.context().close(); await r.context().close();
  });
});
