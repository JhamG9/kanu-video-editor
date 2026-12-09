import { test, expect, CLIPS, panel, toast } from "./kanu";

test.describe("Manchas del sensor", () => {
  test("poner, mover, quitar círculos y cancelar", async ({ page, kanu }) => {
    await kanu.edit(page);
    await panel(page, "Manchas del sensor").locator(".pnl-head").click();
    await expect(page.locator("#spotInfo")).toHaveText("Para el polvo del sensor: un punto difuso que está en el mismo lugar en todo el video.");
    await page.locator("#btnSpot").click();
    await expect(page.locator("#btnSpot")).toBeHidden();
    await expect(page.locator("#spotActions")).toBeVisible();
    await expect(page.locator("#spotLayer")).toBeVisible();
    await expect(page.locator("#btnSpotGo")).toBeDisabled();
    await expect(page.locator("#spotInfo")).toHaveText("Haz clic sobre cada mancha para poner un círculo encima.");
    const b = (await page.locator("#spotLayer").boundingBox())!;
    await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.4);
    await page.mouse.click(b.x + b.width * 0.7, b.y + b.height * 0.6);
    await expect(page.locator("#spotLayer circle.spot")).toHaveCount(2);
    await expect(page.locator("#spotLayer circle.handle")).toHaveCount(2);
    await expect(page.locator("#spotList .spot-item")).toHaveText(["◎ Mancha 1 · por medir✕", "◎ Mancha 2 · por medir✕"]);
    await expect(page.locator("#btnSpotGo")).toBeEnabled();
    await expect(page.locator("#btnSpotGo")).toHaveText("▶ Empezar (2)");
    await expect(page.locator("#spotInfo")).toHaveText("Mueve cada círculo arrastrándolo y agrándalo con su punto. Cuando todo esté cuadrado, pulsa Empezar.");
    // agrandar el primero con su punto y luego moverlo desde el borde izquierdo
    const spot = page.locator("#spotLayer circle.spot").first();
    const attr = async (a: string) => Number(await spot.getAttribute(a));
    const r0 = await attr("r"), cx0 = await attr("cx");
    const hb = (await page.locator("#spotLayer circle.handle").first().boundingBox())!;
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2 + 60, hb.y + hb.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => attr("r")).toBeGreaterThan(r0 * 3);
    const sb = (await spot.boundingBox())!;
    await page.mouse.move(sb.x + sb.width * 0.15, sb.y + sb.height / 2);
    await page.mouse.down();
    await page.mouse.move(sb.x + sb.width * 0.15 - 50, sb.y + sb.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => attr("cx")).toBeLessThan(cx0 - 20);
    await expect(page.locator("#spotLayer circle.spot")).toHaveCount(2);
    // quitar el segundo
    await page.locator("#spotList [data-del]").nth(1).click();
    await expect(page.locator("#spotList .spot-item")).toHaveCount(1);
    await expect(page.locator("#btnSpotGo")).toHaveText("▶ Empezar (1)");
    // cancelar con Escape
    await page.keyboard.press("Escape");
    await expect(page.locator("#spotLayer")).toBeHidden();
    await expect(page.locator("#btnSpot")).toBeVisible();
    await expect(page.locator("#spotList .spot-item")).toHaveCount(0);
    await expect(panel(page, "Manchas del sensor").locator(".pnl-sum")).toHaveText("ninguna");
  });

  test("manchas ya guardadas se listan y se pueden quitar", async ({ page, kanu }) => {
    await kanu.save(CLIPS[0], { spots: [{ x: 200, y: 150, r: 12, a: 0.18, s: 4, fit: null }] });
    await kanu.edit(page);
    await expect(panel(page, "Manchas del sensor").locator(".pnl-sum")).toHaveText("1 marcada");
    await panel(page, "Manchas del sensor").locator(".pnl-head").click();
    await expect(page.locator("#spotList .spot-item")).toHaveText("◎ Mancha 1 · oscurecía 18 %✕");
    await expect(page.locator(".clip.on .sub.dim")).toHaveText("1 mancha");
    await page.locator("#spotList [data-del]").click();
    await expect(page.locator("#spotList .spot-item")).toHaveCount(0);
    await expect.poll(async () => (await kanu.settings(CLIPS[0])).spots).toEqual([]);
    await expect(page.locator("#clipStatus")).toHaveText("manual");
  });
});

test.describe("Exportar de verdad", () => {
  test("los archivos van a la cola y se ven en el cajón", async ({ page, kanu }) => {
    test.setTimeout(180_000);
    await kanu.edit(page);
    await page.locator("#btnExport").click();
    await page.locator("#exPresets input").nth(0).uncheck();
    await page.locator("#exPresets input").nth(3).check();
    await page.locator("#exUpload").uncheck();
    await page.locator("#exGo").click();
    await expect(toast(page)).toHaveText("1 archivos en cola");
    await expect(page.locator("#exportModal")).toBeHidden();
    await expect(page.locator("#jobsDrawer")).toBeVisible();
    const job = page.locator("#jobsList .job").first();
    await expect(job.locator(".jt b")).toHaveText(/^C0101.*\.mp4$/);
    await expect(job.locator(".jt .hint")).toHaveText("1080p H.264");
    await expect(job).toHaveClass(/listo/, { timeout: 150_000 });
    await expect(page.locator("#jobsBadge")).toBeHidden();
    await page.locator("#jbClear").click();
    await expect(page.locator("#jobsList .job")).toHaveText("No hay exportaciones.");
  });
});
