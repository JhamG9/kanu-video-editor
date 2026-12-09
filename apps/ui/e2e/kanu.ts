// Ayudas comunes de las pruebas de punta a punta. Las mismas pruebas corren contra la interfaz anterior
// (proyecto «legacy») y la nueva («react»): si las dos pasan, se comportan igual.
import { test as base, expect, type Page, type APIRequestContext } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

export const CLIPS = ["C0101.mp4", "C0102.mp4", "DJI_0001.mp4"];

export type Kanu = {
  data: string;
  emptyURL: string;
  /** Borra los ajustes y tandas guardados: cada prueba empieza como si nada se hubiera tocado. */
  reset: () => void;
  /** Abre Kanu y espera a que el editor tenga un clip cargado (detrás de Inicio). */
  open: (page: Page) => Promise<void>;
  /** Abre Kanu y pasa al editor con el clip indicado. */
  edit: (page: Page, clip?: string) => Promise<void>;
  clip: (name: string) => Promise<any>;
  settings: (name: string) => Promise<any>;
  save: (name: string, patch: Record<string, unknown>) => Promise<void>;
  /** Escribe ajustes directo en el archivo, para lo que solo pone el motor (p. ej. la revisión). */
  seed: (name: string, patch: Record<string, unknown>) => void;
};

export const test = base.extend<{ kanu: Kanu }>({
  kanu: async ({ request }, use, info) => {
    const meta = info.project.metadata as { emptyURL: string; data: string };
    const data = path.resolve(meta.data);
    const k: Kanu = {
      data,
      emptyURL: meta.emptyURL,
      reset() {
        for (const d of ["ajustes", "tandas", "estilo"]) {
          const p = path.join(data, d);
          if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) fs.rmSync(path.join(p, f), { recursive: true, force: true });
        }
        fs.rmSync(path.join(data, "preferencias.json"), { force: true });
      },
      async open(page) {
        await page.goto("/");
        await expect(page.locator("#home")).toBeVisible();
        await expect(page.locator("#clipName")).toHaveText(/\.mp4$/);
        await expect(page.locator("#loading")).toBeHidden();
      },
      async edit(page, clip = CLIPS[0]) {
        await k.open(page);
        await page.locator("#btnHome").click();
        await expect(page.locator("#home")).toBeHidden();
        if ((await page.locator("#clipName").textContent()) !== clip) await selectClip(page, clip);
        await expect(page.locator("#loading")).toBeHidden();
      },
      clip: (name) => getJSON(request, `/api/clip?clip=${encodeURIComponent(name)}`),
      settings: async (name) => (await getJSON(request, `/api/clip?clip=${encodeURIComponent(name)}`)).settings,
      seed(name, patch) {
        const dir = path.join(data, "ajustes");
        fs.mkdirSync(dir, { recursive: true });
        const f = path.join(dir, name.replace(/\.[^.]+$/, "") + ".json");
        const old = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
        fs.writeFileSync(f, JSON.stringify({ ...old, ...patch }));
      },
      async save(name, patch) {
        const s = { ...(await k.settings(name)), ...patch };
        const r = await request.post(`/api/settings?clip=${encodeURIComponent(name)}`, { data: JSON.stringify(s) });
        expect(r.ok()).toBeTruthy();
      },
    };
    k.reset();
    await use(k);
  },
});

async function getJSON(request: APIRequestContext, url: string) {
  const r = await request.get(url);
  expect(r.ok()).toBeTruthy();
  return r.json();
}

/** Abre la caja del clip si hace falta y hace clic en su tarjeta. */
export async function selectClip(page: Page, clip: string) {
  const card = page.locator(".clip", { has: page.locator(".nm", { hasText: new RegExp(`^${clip.replace(/\.[^.]+$/, "")}$`) }) });
  if (!(await card.isVisible())) {
    const groups = page.locator(".grp:not(.open) .grp-head");
    for (let i = 0; i < (await groups.count()); i++) {
      await groups.nth(i).click();
      if (await card.isVisible()) break;
    }
  }
  await card.click();
  await expect(page.locator("#clipName")).toHaveText(clip);
  await expect(page.locator(".clip.on .nm")).toHaveText(clip.replace(/\.[^.]+$/, ""));
}

/** Espera a que el ajuste quede guardado en el motor (el guardado espera 350 ms). */
export async function savedSetting(kanu: Kanu, clip: string, key: string, value: unknown) {
  await expect.poll(async () => (await kanu.settings(clip))[key], { timeout: 5000 }).toEqual(value);
}

/** Mueve un control deslizante a un valor como lo haría el usuario (evento input). */
export async function slide(page: Page, key: string, value: number) {
  await page.locator(`#s_${key}`).evaluate((el: HTMLInputElement, v) => {
    // con el «setter» nativo, como lo hace el navegador (React vigila el de la propia caja)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

export const toast = (page: Page) => page.locator("#toast");
export const panel = (page: Page, key: string) => page.locator(`.pnl[data-k="${key}"]`);

export { expect };
