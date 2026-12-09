import { test, expect, savedSetting, toast } from "./kanu";

const CLIP = "DJI_0001.mp4";

test.describe("Línea de tiempo", () => {
  test("cortar en tramos, descartar uno y unir", async ({ page, kanu }) => {
    await kanu.edit(page, CLIP);
    await expect(page.locator("#secBar")).toBeHidden();
    await expect(page.locator("#btnCutClear")).toBeHidden();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("c");
    await expect(toast(page)).toHaveText("Corte en 0:02.0 · clic en un tramo para descartarlo");
    await expect(page.locator("#secBar")).toBeVisible();
    await expect(page.locator("#btnCutClear")).toBeVisible();
    await savedSetting(kanu, CLIP, "sections", [[0, 2, true], [2, 6, true]]);
    const secs = page.locator("#secBar .sec");
    await expect(secs).toHaveCount(2);
    await expect(secs.nth(0).locator(".sec-name")).toHaveText(/^1 · \d+\.\d s/);
    await expect(secs.nth(0)).toHaveAttribute("title", /Clic: descartar este tramo · Clic derecho: unir con el siguiente$/);
    await expect(page.locator("#segMarks .cut-mark")).toHaveCount(1);
    await expect(page.locator("#segInfo")).toContainText("tramos:");
    await expect(page.locator("#clipStatus")).toHaveText("manual");
    // descartar el primero
    await secs.nth(0).click();
    await expect(secs.nth(0)).toHaveClass(/off/);
    await expect(secs.nth(0)).toHaveText("1 · descartado");
    await savedSetting(kanu, CLIP, "sections", [[0, 2, false], [2, 6, true]]);
    await expect(page.locator("#segInfo")).toContainText("1. descartado");
    // muy cerca de otro corte
    await page.locator("#btnCut").click();
    await expect(toast(page)).toHaveText("Muy cerca de otro corte o del borde");
    // unir con clic derecho
    await secs.nth(0).click({ button: "right" });
    await expect(page.locator("#secBar")).toBeHidden();
    await savedSetting(kanu, CLIP, "sections", []);
  });

  test("quitar cortes", async ({ page, kanu }) => {
    await kanu.edit(page, CLIP);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("c");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("c");
    await expect(page.locator("#secBar .sec")).toHaveCount(3);
    await page.locator("#btnCutClear").click();
    await expect(page.locator("#secBar")).toBeHidden();
    await savedSetting(kanu, CLIP, "sections", []);
  });

  test("entrada y salida (teclas I y O) y quitar recorte", async ({ page, kanu }) => {
    await kanu.edit(page, CLIP);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("i");
    await expect(toast(page)).toHaveText("Entrada en 0:01.0");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await page.locator("#btnOut").click();
    await expect(toast(page)).toHaveText("Salida en 0:04.0");
    await expect(page.locator("#trimZone")).toHaveAttribute("style", /left: 16\.66\d*%; width: 50%/);
    await savedSetting(kanu, CLIP, "trim_in", 1);
    await savedSetting(kanu, CLIP, "trim_out", 4);
    await page.locator("#tpStart").click();
    await expect(page.locator("#timeLabel")).toHaveText("0:01.0 / 0:06.0");
    await page.locator("#btnTrimClear").click();
    await expect(page.locator("#trimZone")).toHaveAttribute("style", "left: 0%; width: 100%;");
    await savedSetting(kanu, CLIP, "trim_out", null);
  });

  test("al abrir un clip empieza en su punto de entrada", async ({ page, kanu }) => {
    await kanu.save(CLIP, { trim_in: 2.5 });
    await kanu.edit(page, CLIP);
    await expect(page.locator("#timeLabel")).toHaveText("0:02.5 / 0:06.0");
  });

  test("con una ventana abierta no hay atajos", async ({ page, kanu }) => {
    await kanu.edit(page, CLIP);
    await page.locator("#btnExport").click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("b");
    await expect(page.locator("#timeLabel")).toHaveText("0:00.0 / 0:06.0");
    await expect(page.locator("body")).not.toHaveClass(/side-mini/);
  });

  test("escribir en un campo no dispara atajos", async ({ page, kanu }) => {
    await kanu.edit(page, CLIP);
    await page.locator('.pnl[data-k="Cortes para stock"] .pnl-head').click();
    await page.locator("#segMin").focus();
    await page.keyboard.press("c");
    await page.keyboard.press("b");
    await expect(page.locator("#secBar")).toBeHidden();
    await expect(page.locator("body")).not.toHaveClass(/side-mini/);
  });
});
