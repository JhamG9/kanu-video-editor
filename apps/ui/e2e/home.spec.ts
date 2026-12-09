import { test, expect, CLIPS, selectClip } from "./kanu";

test.describe("Inicio", () => {
  test("abre en Inicio con saludo, resumen y tandas", async ({ page, kanu }) => {
    await kanu.open(page);
    const h = new Date().getHours();
    await expect(page.locator("#homeHello")).toHaveText(h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches");
    await expect(page.locator("#homeTitle")).toHaveText(/^¿Qué preparamos hoy\s*para stock\?$/);
    await expect(page.locator("#homeTitle br")).toHaveCount(1);
    await expect(page.locator("#homeLead")).toHaveText("Tienes 3 videos en 2 tandas.");
    await expect(page.locator("body")).toHaveClass(/at-home/);
    // tarjetas de números
    const stats = page.locator("#homeStats .stat");
    await expect(stats).toHaveCount(4);
    await expect(stats.nth(0).locator(".v")).toHaveText("3");
    await expect(stats.nth(0).locator(".l")).toHaveText("videos en 2 tandas");
    await expect(stats.nth(1).locator(".v")).toHaveText("0 / 3");
    await expect(stats.nth(2).locator(".l")).toHaveText("finales listos · 0 MB");
    await expect(stats.nth(3).locator(".l")).toHaveText("en la cola · todo al día");
    // tandas: la más reciente primero
    await expect(page.locator("#homeTandasHint")).toHaveText("2 tandas · la más reciente primero");
    const tandas = page.locator("#homeTandas .tanda");
    await expect(tandas).toHaveCount(2);
    await expect(tandas.nth(0).locator(".nm")).toHaveText("Grabados el 12 nov 2026");
    await expect(tandas.nth(0).locator(".sub")).toHaveText("1 video");
    await expect(tandas.nth(1).locator(".nm")).toHaveText("Grabados el 10 nov 2026");
    await expect(tandas.nth(1).locator(".sub")).toHaveText("2 videos");
    await expect(tandas.nth(1).locator(".prog")).toHaveText("0/2 aprobados");
    await expect(tandas.nth(1).locator(".mosaic img")).toHaveCount(1);
    await expect(page.locator("#homeSteps")).toBeHidden();
    await expect(page.locator("#homeGyro")).toBeHidden();
    await expect(page.locator("#homeFinals .final")).toHaveText(/Aún no hay finales/);
    await expect(page.locator("#homeVersion")).toHaveText("Kanu 0.4.0");
    // seguir con el último clip
    await expect(page.locator("#homeContinue")).toBeVisible();
    await expect(page.locator("#homeContinue")).toContainText(`Seguir con ${CLIPS[0].replace(".mp4", "")}`);
    await expect(page.locator("#homeContinue small")).toHaveText("Grabados el 10 nov 2026");
  });

  test("consejos: puntos y cambio con clic", async ({ page, kanu }) => {
    await kanu.open(page);
    const dots = page.locator("#tipDots button");
    await expect(dots).toHaveCount(8);
    await expect(dots.nth(0)).toHaveClass("on");
    await expect(page.locator("#homeTip .tb > b")).toHaveText("Corrige todo de una vez");
    await dots.nth(3).click();
    await expect(dots.nth(3)).toHaveClass("on");
    await expect(page.locator("#homeTip .tb > b")).toHaveText("Horizonte torcido");
    await expect(page.locator("#homeTip .ti")).toHaveText("📐");
  });

  test("Inicio ↔ editor y abrir una tanda", async ({ page, kanu }) => {
    await kanu.open(page);
    await page.locator("#btnHome").click();
    await expect(page.locator("#home")).toBeHidden();
    await expect(page.locator("body")).not.toHaveClass(/at-home/);
    await page.locator("#btnHome").click();
    await expect(page.locator("#home")).toBeVisible();
    // la tanda del 12 de noviembre abre su primer clip sin aprobar
    await page.locator("#homeTandas .tanda").nth(0).click();
    await expect(page.locator("#home")).toBeHidden();
    await expect(page.locator("#clipName")).toHaveText("DJI_0001.mp4");
    await expect(page.locator(".grp.open .grp-head .nm", { hasText: "12 nov" })).toBeVisible();
  });

  test("seguir con el último clip", async ({ page, kanu }) => {
    await kanu.open(page);
    await page.locator("#homeContinue").click();
    await expect(page.locator("#home")).toBeHidden();
    await expect(page.locator("#clipName")).toHaveText(CLIPS[0]);
  });

  test("con un clip aprobado cambian los números", async ({ page, kanu }) => {
    await kanu.save("C0102.mp4", { status: "aprobado" });
    await kanu.open(page);
    await expect(page.locator("#homeLead")).toHaveText("Tienes 3 videos en 2 tandas, 1 aprobado.");
    await expect(page.locator("#homeStats .stat").nth(1).locator(".v")).toHaveText("1 / 3");
    await expect(page.locator("#homeStats .stat.ok .bar div")).toHaveAttribute("style", /^width: ?33%;?$/);
    await expect(page.locator("#homeTandas .tanda").nth(1).locator(".prog")).toHaveText("1/2 aprobados");
  });

  test("acerca de Kanu: se abre con el tucán y se cierra con clic o Escape", async ({ page, kanu }) => {
    await kanu.open(page);
    await page.locator("#homeToucan").click();
    await expect(page.locator("#iconModal")).toBeVisible();
    await expect(page.locator("#iconModal h1")).toHaveText("Kanu");
    await page.keyboard.press("Escape");
    await expect(page.locator("#iconModal")).toBeHidden();
    await page.locator("#homeAbout").click();
    await expect(page.locator("#iconModal")).toBeVisible();
    await page.locator("#iconModal").click();
    await expect(page.locator("#iconModal")).toBeHidden();
    await page.locator("#brand").click();
    await expect(page.locator("#iconModal")).toBeVisible();
  });

  test("en Inicio no hay atajos del reproductor", async ({ page, kanu }) => {
    await kanu.open(page);
    await page.keyboard.press("b");
    await expect(page.locator("body")).not.toHaveClass(/side-mini/);
  });

  test("el último clip editado es el que abre", async ({ page, kanu }) => {
    await kanu.edit(page);
    await selectClip(page, "C0102.mp4");
    await page.locator("#btnApprove").click();
    await expect.poll(async () => (await kanu.settings("C0102.mp4")).status).toBe("aprobado");
    await kanu.open(page);
    await expect(page.locator("#clipName")).toHaveText("C0102.mp4");
    await expect(page.locator("#homeContinue")).toContainText("Seguir con C0102");
  });
});

test.describe("Sin videos", () => {
  test("bienvenida y lista vacía", async ({ page, kanu }) => {
    await page.goto(kanu.emptyURL);
    await expect(page.locator("#homeTitle")).toHaveText("Bienvenido a Kanu");
    await expect(page.locator("#homeLead")).toHaveText(/^Tú sales a grabar\. Sube tu primera tanda/);
    await expect(page.locator("#homeSteps")).toBeVisible();
    await expect(page.locator("#homeStats")).toBeHidden();
    await expect(page.locator("#homeTandasSec")).toBeHidden();
    await expect(page.locator("#homeContinue")).toBeHidden();
    await page.locator("#btnHome").click();
    await expect(page.locator("#clipName")).toHaveText("Sin videos todavía");
    await expect(page.locator("#clipList .empty b")).toHaveText("Aún no hay videos");
    await page.locator("#emptyUpload").click();
    await expect(page.locator("#batchModal")).toBeVisible();
  });
});
