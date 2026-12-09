import path from "node:path";
import { test, expect, CLIPS, toast } from "./kanu";

test.describe("Exportar y cola", () => {
  test("ventana de exportar: clips, formatos y resumen", async ({ page, kanu }) => {
    await kanu.save("C0102.mp4", { status: "aprobado" });
    await kanu.edit(page);
    await page.locator("#btnExport").click();
    await expect(page.locator("#exportModal")).toBeVisible();
    const clips = page.locator("#exClips input");
    await expect(clips).toHaveCount(3);
    await expect(clips.nth(0)).toBeChecked();
    await expect(clips.nth(1)).not.toBeChecked();
    await expect(page.locator("#exClips label").nth(1)).toContainText("C0102.mp4 aprobado");
    const presets = page.locator("#exPresets input");
    await expect(presets).toHaveCount(5);
    await expect(page.locator("#exPresets label")).toHaveText(["4K H.264 (stock)", "4K HEVC 10-bit", "4K ProRes 422 HQ", "1080p H.264", "Vertical 9:16 1080×1920"]);
    await expect(presets.nth(0)).toBeChecked();
    await expect(page.locator("#exUpload")).toBeChecked();
    await expect(page.locator("#exAudio")).not.toBeChecked();
    await expect(page.locator("#exSummary")).toHaveText("1 archivo a generar");
    await expect(page.locator("#exDirName")).toHaveText("videos subir");
    await page.locator("#exAll").click();
    await expect(page.locator("#exSummary")).toHaveText("3 archivos a generar");
    await page.locator("#exAll").click();
    await expect(page.locator("#exSummary")).toHaveText("0 archivos a generar");
    await page.locator("#exApproved").click();
    await expect(clips.nth(1)).toBeChecked();
    await expect(page.locator("#exSummary")).toHaveText("1 archivo a generar");
    await presets.nth(3).check();
    await expect(page.locator("#exSummary")).toHaveText("2 archivos a generar");
    await page.locator("#exNone").click();
    await expect(page.locator("#exSummary")).toHaveText("0 archivos a generar");
    await page.locator("#exGo").click();
    await expect(toast(page)).toHaveText("Elige al menos un clip y un formato");
    await page.locator("#exCancel").click();
    await expect(page.locator("#exportModal")).toBeHidden();
  });

  test("cola de exportación: abrir y cerrar", async ({ page, kanu }) => {
    await kanu.edit(page);
    await expect(page.locator("#jobsBadge")).toBeHidden();
    await page.locator("#btnJobs").click();
    await expect(page.locator("#jobsDrawer")).toBeVisible();
    await expect(page.locator("#jobsList .job")).toHaveText(/No hay exportaciones\.|\.mp4/);
    await page.locator("#jbClose").click();
    await expect(page.locator("#jobsDrawer")).toBeHidden();
    await page.locator("#btnJobs").click();
    await page.locator("#btnJobs").click();
    await expect(page.locator("#jobsDrawer")).toBeHidden();
  });
});

test.describe("Subir videos", () => {
  test("ventana de tanda: opciones, archivos y resumen", async ({ page, kanu }) => {
    await kanu.edit(page);
    await page.locator("#btnBatch").click();
    await expect(page.locator("#batchModal")).toBeVisible();
    await expect(page.locator("#batchForm")).toBeVisible();
    await expect(page.locator("#batchProgress")).toBeHidden();
    const opts = page.locator("#batchOpts .opt-chip");
    await expect(opts).toHaveCount(3);
    await expect(opts).toHaveText(["Ya viene estable (trípode, dron o gimbal)", "Conservar colores cálidos (amanecer o atardecer)", "Sin ralentizar"]);
    await opts.nth(1).click();
    await expect(opts.nth(1)).toHaveClass(/on/);
    await opts.nth(1).click();
    await expect(opts.nth(1)).not.toHaveClass(/on/);
    await expect(page.locator("#batchMin")).toHaveValue("12");
    await expect(page.locator("#batchMax")).toHaveValue("14");
    await expect(page.locator("#batchGo")).toBeDisabled();
    await expect(page.locator("#batchUpload")).toBeDisabled();
    const fix = path.join(kanu.data, "..", "fixtures");
    await page.locator("#batchFiles").setInputFiles([path.join(fix, "C0101.mp4"), path.join(fix, "C0102.mp4")]);
    const rows = page.locator("#batchList .bf");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator("span").nth(0)).toHaveText("C0101.mp4");
    await expect(rows.nth(0).locator(".hint")).toHaveText("1 MB");
    await expect(page.locator("#batchSummary")).toHaveText("2 videos · 1 MB");
    await expect(page.locator("#batchGo")).toBeEnabled();
    await expect(page.locator("#batchSpace")).toBeVisible();
    await expect(page.locator("#batchSpace")).toContainText("libres · la tanda necesita ~");
    // el mismo archivo no se agrega dos veces; lo que no es video se ignora
    await page.locator("#batchFiles").setInputFiles([path.join(fix, "C0101.mp4")]);
    await expect(rows).toHaveCount(2);
    await page.locator("#batchFiles").setInputFiles({ name: "notas.txt", mimeType: "text/plain", buffer: Buffer.from("hola") });
    await expect(toast(page)).toHaveText("1 archivo no son video y no se agregaron");
    await rows.nth(0).locator(".x").click();
    await expect(rows).toHaveCount(1);
    await expect(page.locator("#batchSummary")).toHaveText("1 video · 1 MB");
    await page.keyboard.press("Escape");
    await expect(page.locator("#batchModal")).toBeHidden();
    // al volver a abrir sigue la lista
    await page.locator("#btnBatch").click();
    await expect(rows).toHaveCount(1);
    await page.locator("#batchCancel").click();
    await expect(page.locator("#batchModal")).toBeHidden();
  });

  test("solo subir: los videos quedan en una tanda nueva", async ({ page, kanu }) => {
    await kanu.edit(page);
    await page.locator("#btnBatch").click();
    const fix = path.join(kanu.data, "..", "fixtures");
    await page.locator("#batchFiles").setInputFiles([path.join(fix, "C0101.mp4")]);
    await page.locator("#batchTitle").fill("Prueba de tanda");
    await page.locator("#batchUpload").click();
    await expect(page.locator("#batchProgress")).toBeVisible();
    await expect(page.locator("#bpTitle")).toHaveText("Videos subidos");
    await expect(page.locator("#bpStage")).toHaveText("1 en «Prueba de tanda»");
    await expect(page.locator("#bpDone")).toBeVisible();
    await expect(page.locator("#bpHide")).toBeHidden();
    await expect(page.locator("#batchPill")).toBeVisible();
    await expect(page.locator("#batchPill")).toHaveClass(/done/);
    await expect(page.locator("#batchPillTxt")).toHaveText("Tanda lista ✓");
    await page.locator("#bpDone").click();
    await expect(page.locator("#batchModal")).toBeHidden();
    await expect(page.locator("#batchPill")).toBeHidden();
    // la tanda aparece en la lista, abierta
    await expect(page.locator(".grp.open .grp-head .nm", { hasText: "Prueba de tanda" })).toBeVisible();
    await expect(page.locator(".grp", { hasText: "Prueba de tanda" }).locator(".grp-head .sub")).toHaveText(/^1 video · Subida el/);
  });
});

test.describe("Ajustes", () => {
  test("mi estilo, carpetas y cierre", async ({ page, kanu }) => {
    await kanu.edit(page);
    await page.locator("#btnSettings").click();
    await expect(page.locator("#settingsModal")).toBeVisible();
    await expect(page.locator("#setPairs .hint")).toHaveText("Todavía no hay pares.");
    await expect(page.locator("#setLearn")).toBeDisabled();
    await expect(page.locator("#setLearn")).toHaveText("✦ Aprender mi estilo");
    await expect(page.locator("#setLearnTxt")).toHaveText("Sube videos editados o ajusta clips a mano en Kanu.");
    await expect(page.locator("#setKanuTxt")).toHaveText("Todavía no ajustaste clips a mano.");
    await expect(page.locator("#setEnabled")).toBeDisabled();
    await expect(page.locator("#setLut")).toBeDisabled();
    await expect(page.locator("#setLutName")).toHaveText("Subir .cube");
    await expect(page.locator("#setExDir")).toHaveText(/videos subir$/);
    await expect(page.locator("#setExReset")).toBeHidden();
    await expect(page.locator("#setWorkDir")).toHaveText(/\.cache$/);
    await expect(page.locator("#setWorkNote")).toHaveText(/libres\.$/);
    await page.keyboard.press("Escape");
    await expect(page.locator("#settingsModal")).toBeHidden();
    await page.locator("#btnSettings").click();
    await page.locator("#setClose").click();
    await expect(page.locator("#settingsModal")).toBeHidden();
  });

  test("clips ajustados a mano cuentan para aprender", async ({ page, kanu }) => {
    await kanu.save(CLIPS[1], { status: "manual", contrast: 10 });
    await kanu.edit(page);
    await page.locator("#btnSettings").click();
    await expect(page.locator("#setKanu")).toBeChecked();
    await expect(page.locator("#setKanuTxt")).toHaveText("1 clip ajustado a mano: C0102");
    await expect(page.locator("#setLearn")).toBeEnabled();
    await expect(page.locator("#setLearnTxt")).toHaveText("1 ejemplo listo. Pulsa Aprender.");
    await page.locator("label.switch", { has: page.locator("#setKanu") }).click();
    await expect(page.locator("#setKanu")).not.toBeChecked();
    await expect(page.locator("#setLearn")).toBeDisabled();
  });
});

test.describe("Revisión para stock", () => {
  const review = {
    level: "revisar", manual: null,
    why: [{ level: "revisar", title: "Posible desenfoque", detail: "la nitidez baja en el centro" }],
    repeat: null,
  };

  test("marca, detalle al pasar el mouse y cambio a mano", async ({ page, kanu }) => {
    kanu.seed(CLIPS[0], { review });
    await kanu.edit(page);
    const chip = page.locator("#clipReview .rv");
    await expect(chip).toHaveText("Revisar · foco");
    await expect(chip).toHaveClass("rv rv-revisar");
    await expect(page.locator(".clip.on .rv-row .rv")).toHaveText("Revisar");
    await chip.hover();
    await expect(page.locator("#tip")).toBeVisible();
    await expect(page.locator("#tip h4")).toHaveText("● Revisar");
    await expect(page.locator("#tip li")).toHaveText("Posible desenfoque — la nitidez baja en el centro");
    await page.mouse.move(5, 5);
    await expect(page.locator("#tip")).toBeHidden();
    await expect(page.locator("#rvPickBtn")).toHaveText("Cambiar marca ▾");
    await page.locator("#rvPickBtn").click();
    const menu = page.locator("#rvMenu");
    await expect(menu).toBeVisible();
    await expect(menu.locator("button .t")).toHaveText(["Marca de Kanu", "Bien", "Revisar", "Repetido", "No se vende"]);
    await expect(menu.locator("button").nth(0)).toHaveClass("on");
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await page.locator("#rvPickBtn").click();
    await menu.locator('button[data-v="descartar"]').click();
    await expect(toast(page)).toHaveText("Marcado a mano como «No se vende»");
    await expect(menu).toBeHidden();
    await expect(chip).toHaveText("No se vende · foco".replace(" · foco", ""));
    await expect(chip).toHaveClass("rv rv-descartar manual");
    await expect(page.locator("#rvPickBtn")).toHaveText("A mano ▾");
    await expect.poll(async () => (await kanu.settings(CLIPS[0])).review.manual).toBe("descartar");
    await chip.hover();
    await expect(page.locator("#tip h4")).toHaveText("● No se vende · marcado a mano");
    await expect(page.locator("#tip .dim").last()).toHaveText("Kanu lo había marcado como «Revisar».");
    await page.locator("#rvPickBtn").click();
    await menu.locator('button[data-v=""]').click();
    await expect(toast(page)).toHaveText("Vuelve la marca de Kanu");
    await expect(chip).toHaveText("Revisar · foco");
    // clic fuera cierra el menú
    await page.locator("#rvPickBtn").click();
    await page.locator("#clipName").click();
    await expect(menu).toBeHidden();
  });

  test("repetido de otro clip", async ({ page, kanu }) => {
    kanu.seed(CLIPS[0], { review: { level: "repetido", why: [], repeat: { of: "C0102.mp4", minutes: 5, others: [] } } });
    await kanu.edit(page);
    await expect(page.locator("#clipReview .rv")).toHaveText("Repetido de 0102");
    await page.locator("#clipReview .rv").hover();
    await expect(page.locator("#tip li")).toHaveText(/^Casi igual a C0102 — misma vista, grabado con 5 min de diferencia\. Se queda C0102/);
  });

  test("sin revisión no hay marca", async ({ page, kanu }) => {
    await kanu.edit(page);
    await expect(page.locator("#clipReview")).toBeEmpty();
    await expect(page.locator("#rvPick")).toBeHidden();
  });
});

test.describe("Corrección automática", () => {
  test("✦ Auto con su tarjeta de avance", async ({ page, kanu }) => {
    test.setTimeout(180_000);
    await kanu.edit(page);
    await page.locator("#btnAuto").click();
    await expect(page.locator("#btnAuto")).toHaveText("Analizando…");
    await expect(page.locator("#btnAuto")).toBeDisabled();
    await expect(page.locator("#autoCard")).toBeVisible();
    await expect(page.locator("#acTitle")).toHaveText("Corrigiendo con ✦ Auto");
    await expect(page.locator("#acClip")).toHaveText(CLIPS[0]);
    await expect(page.locator("#acSteps li")).toHaveCount(6);
    await expect(page.locator("#acNote")).toHaveText("Suele tardar 30–40 s. Puedes seguir mirando otros clips mientras tanto.");
    await expect(page.locator("#panel")).toHaveClass(/busy/);
    await expect(toast(page)).toHaveText("✦ Listo: corrección automática aplicada", { timeout: 150_000 });
    await expect(page.locator("#autoCard")).toBeHidden();
    await expect(page.locator("#panel")).not.toHaveClass(/busy/);
    await expect(page.locator("#btnAuto")).toHaveText("✦ Auto");
    await expect(page.locator("#clipStatus")).toHaveText("auto");
    await expect(page.locator("#autoWhy")).toBeVisible();
    await expect(page.locator("#autoWhy summary")).toContainText("✦ Corrección automática");
  });

  test("corregir todo deja quietos los clips tuyos", async ({ page, kanu }) => {
    await kanu.save(CLIPS[0], { status: "manual" });
    await kanu.save(CLIPS[1], { status: "aprobado" });
    await kanu.save(CLIPS[2], { status: "aprobado" });
    await kanu.edit(page);
    await page.locator("#btnAutoAll").click();
    await expect(toast(page)).toHaveText("Todos los clips tienen ajustes tuyos o están aprobados: no hay nada que corregir");
  });
});
