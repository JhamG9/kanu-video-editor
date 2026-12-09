import { test, expect, CLIPS, selectClip, savedSetting, slide, toast, panel } from "./kanu";

test.describe("Lista de clips", () => {
  test("cajas por día de grabación, la más reciente primero y abierta", async ({ page, kanu }) => {
    await kanu.edit(page);
    const groups = page.locator("#clipList .grp");
    await expect(groups).toHaveCount(2);
    await expect(groups.nth(0).locator(".grp-head .nm")).toHaveText("Grabados el 12 nov 2026");
    await expect(groups.nth(0).locator(".grp-head .cnt")).toHaveText("1");
    await expect(groups.nth(0).locator(".grp-head .sub")).toHaveText("1 video");
    await expect(groups.nth(1).locator(".grp-head .sub")).toHaveText("2 videos");
    await expect(groups.nth(1).locator(".grp-head")).toHaveAttribute("title", "Grabados el 10 nov 2026 · 2 videos");
    // abierta: la más reciente (primera vez) y la del clip actual
    await expect(groups.nth(0)).toHaveClass(/open/);
    await expect(groups.nth(1)).toHaveClass(/open/);
  });

  test("tarjeta de clip: nombre, duración, plan y estado", async ({ page, kanu }) => {
    await kanu.edit(page);
    const card = page.locator(".clip.on");
    await expect(card.locator(".nm")).toHaveText("C0101");
    await expect(card.locator(".sub").nth(0)).toHaveText("0:04.0 · 1 clip · 1.2× · corto");
    await expect(card.locator(".status")).toHaveText("pendiente");
    await expect(card.locator(".status")).toHaveClass("status st-pendiente");
    await expect(card.locator(".thumb img")).toHaveAttribute("src", "/api/frame?clip=C0101.mp4&t=1.60&w=320");
    await expect(card.locator(".ok-mark")).toHaveCount(0);
  });

  test("abrir y cerrar cajas se recuerda", async ({ page, kanu }) => {
    await kanu.edit(page);
    const g = (i: number) => page.locator("#clipList .grp").nth(i);
    await g(0).locator(".grp-head").click();
    await expect(g(0)).not.toHaveClass(/open/);
    await expect(g(0).locator(".clip")).toBeHidden();
    // la caja del clip abierto se cierra a mano y se vuelve a abrir
    await g(1).locator(".grp-head").click();
    await expect(g(1)).not.toHaveClass(/open/);
    await g(1).locator(".grp-head").click();
    await expect(g(1)).toHaveClass(/open/);
    await page.reload();
    await expect(page.locator("#clipName")).toHaveText(/mp4/);
    await expect(g(0)).not.toHaveClass(/open/);
    await expect(g(1)).toHaveClass(/open/);
  });

  test("si se cierran todas, al volver se abre la más reciente", async ({ page, kanu }) => {
    await kanu.edit(page);
    await page.locator("#clipList .grp").nth(0).locator(".grp-head").click();
    await page.reload();
    await expect(page.locator("#clipName")).toHaveText(/mp4/);
    await expect(page.locator("#clipList .grp").nth(0)).toHaveClass(/open/);
  });

  test("elegir otro clip lo carga en el panel", async ({ page, kanu }) => {
    await kanu.edit(page);
    await selectClip(page, "DJI_0001.mp4");
    await expect(page.locator("#clipName")).toHaveAttribute("title", "DJI_0001.mp4");
    await expect(page.locator("#timeLabel")).toHaveText("0:00.0 / 0:06.0");
    await expect(page.locator("#clipStatus")).toHaveText("pendiente");
  });

  test("achicar la lista (botón y tecla B) se recuerda", async ({ page, kanu }) => {
    await kanu.edit(page);
    await page.locator("#btnSide").click();
    await expect(page.locator("body")).toHaveClass(/side-mini/);
    await page.reload();
    await expect(page.locator("body")).toHaveClass(/side-mini/);
    await page.locator("#btnHome").click();
    await page.keyboard.press("b");
    await expect(page.locator("body")).not.toHaveClass(/side-mini/);
  });
});

test.describe("Ajustes de color", () => {
  test("mover un control muestra el valor, marca manual y guarda", async ({ page, kanu }) => {
    await kanu.edit(page);
    await slide(page, "contrast", 25);
    await expect(page.locator("#v_contrast")).toHaveText("+25");
    await expect(page.locator("#v_contrast")).toHaveClass(/changed/);
    await expect(page.locator("#clipStatus")).toHaveText("manual");
    await savedSetting(kanu, CLIPS[0], "contrast", 25);
    await savedSetting(kanu, CLIPS[0], "status", "manual");
    await expect(panel(page, "Luz").locator(".pnl-sum")).toHaveText("1 ajuste");
    await slide(page, "exposure", -0.35);
    await expect(page.locator("#v_exposure")).toHaveText("-0.35 EV");
    await expect(panel(page, "Luz").locator(".pnl-sum")).toHaveText("2 ajustes");
    await slide(page, "exposure", 0.5);
    await expect(page.locator("#v_exposure")).toHaveText("+0.50 EV");
    await expect(page.locator(".clip.on .status")).toHaveText("manual");
  });

  test("doble clic pone el control en cero", async ({ page, kanu }) => {
    await kanu.edit(page);
    await slide(page, "saturation", 40);
    await expect(page.locator("#v_saturation")).toHaveText("+40");
    await page.locator("#s_saturation").dblclick();
    await expect(page.locator("#v_saturation")).toHaveText("0");
    await expect(page.locator("#v_saturation")).not.toHaveClass(/changed/);
    await savedSetting(kanu, CLIPS[0], "saturation", 0);
  });

  test("clic en el número pide el valor exacto (con límites)", async ({ page, kanu }) => {
    await kanu.edit(page);
    page.once("dialog", (d) => d.accept("250"));
    await page.locator("#v_temperature").click();
    await expect(page.locator("#v_temperature")).toHaveText("+100");
    page.once("dialog", (d) => d.accept("abc"));
    await page.locator("#v_temperature").click();
    await expect(page.locator("#v_temperature")).toHaveText("+100");
    await savedSetting(kanu, CLIPS[0], "temperature", 100);
  });

  test("al cargar un clip se ven sus valores guardados", async ({ page, kanu }) => {
    await kanu.save("C0102.mp4", { vibrance: 33, tint: -12, exposure: 0.25 });
    await kanu.edit(page, "C0102.mp4");
    await expect(page.locator("#v_vibrance")).toHaveText("+33");
    await expect(page.locator("#v_tint")).toHaveText("-12");
    await expect(page.locator("#v_exposure")).toHaveText("+0.25 EV");
    await expect(page.locator("#s_vibrance")).toHaveValue("33");
    await expect(panel(page, "Color").locator(".pnl-sum")).toHaveText("2 ajustes");
  });

  test("restablecer pone todo el color en cero y apaga el ruido", async ({ page, kanu }) => {
    await kanu.save(CLIPS[0], { contrast: 30, hsl_red_s: 20, zone_mid_sat: 40, denoise: "media" });
    await kanu.edit(page);
    await page.locator("#btnReset").click();
    await expect(page.locator("#v_contrast")).toHaveText("0");
    await savedSetting(kanu, CLIPS[0], "contrast", 0);
    await savedSetting(kanu, CLIPS[0], "hsl_red_s", 0);
    await savedSetting(kanu, CLIPS[0], "zone_mid_sat", 0);
    await savedSetting(kanu, CLIPS[0], "denoise", "off");
    await savedSetting(kanu, CLIPS[0], "status", "manual");
  });

  test("por color: muestras, cambio de gama y punto de modificado", async ({ page, kanu }) => {
    await kanu.edit(page);
    await panel(page, "Por color").locator(".pnl-head").click();
    const sw = page.locator("#hslSw .sw");
    await expect(sw).toHaveCount(8);
    await expect(sw.nth(0)).toHaveClass(/on/);
    await expect(sw.nth(0)).toHaveAttribute("title", "Rojos");
    await expect(page.locator('#slHsl .hsl-g[data-c="red"]')).toBeVisible();
    await expect(page.locator('#slHsl .hsl-g[data-c="green"]')).toBeHidden();
    await sw.nth(3).click();
    await expect(sw.nth(3)).toHaveClass(/on/);
    await expect(page.locator('#slHsl .hsl-g[data-c="green"]')).toBeVisible();
    await expect(page.locator('#slHsl .hsl-g[data-c="green"] .sl-top span').first()).toHaveText("Tono · verdes");
    await slide(page, "hsl_green_s", -30);
    await expect(sw.nth(3)).toHaveClass(/mod/);
    await expect(panel(page, "Por color").locator(".pnl-sum")).toHaveText("verdes");
    await savedSetting(kanu, CLIPS[0], "hsl_green_s", -30);
    await sw.nth(5).click();
    await slide(page, "hsl_blue_h", 10);
    await expect(panel(page, "Por color").locator(".pnl-sum")).toHaveText("verdes y azules");
    await sw.nth(0).click();
    await slide(page, "hsl_red_l", 5);
    await expect(panel(page, "Por color").locator(".pnl-sum")).toHaveText("3 gamas");
    await page.locator(".hsl-reset").click();
    await expect(panel(page, "Por color").locator(".pnl-sum")).toHaveText("sin cambios");
    await expect(page.locator("#hslSw .sw.mod")).toHaveCount(0);
    await savedSetting(kanu, CLIPS[0], "hsl_green_s", 0);
  });

  test("por zonas: tono en grados y punto de color", async ({ page, kanu }) => {
    await kanu.edit(page);
    await panel(page, "Por zonas").locator(".pnl-head").click();
    await expect(page.locator("#v_zone_shadows_hue")).toHaveText("0°");
    await slide(page, "zone_shadows_hue", 210);
    await expect(page.locator("#v_zone_shadows_hue")).toHaveText("210°");
    await expect(page.locator("#v_zone_shadows_hue")).not.toHaveClass(/changed/);
    await expect(page.locator("#zd_shadows")).toHaveAttribute("style", /transparent/);
    await slide(page, "zone_shadows_sat", 50);
    await expect(page.locator("#v_zone_shadows_hue")).toHaveClass(/changed/);
    await expect(page.locator("#v_zone_shadows_sat")).toHaveText("+50");
    await expect(page.locator("#zd_shadows")).not.toHaveAttribute("style", /transparent/);
    await expect(panel(page, "Por zonas").locator(".pnl-sum")).toHaveText("sombras");
    await slide(page, "zone_high_sat", 10);
    await expect(panel(page, "Por zonas").locator(".pnl-sum")).toHaveText("sombras, luces");
  });

  test("copiar, pegar y aplicar a todos", async ({ page, kanu }) => {
    await kanu.edit(page);
    await expect(page.locator("#btnPaste")).toBeDisabled();
    await slide(page, "contrast", 15);
    await slide(page, "hsl_red_h", 7);
    await page.locator("#btnCopy").click();
    await expect(toast(page)).toHaveText("Ajustes copiados");
    await expect(page.locator("#btnPaste")).toBeEnabled();
    await selectClip(page, "C0102.mp4");
    await expect(page.locator("#v_contrast")).toHaveText("0");
    await page.locator("#btnPaste").click();
    await expect(toast(page)).toHaveText("Ajustes pegados");
    await expect(page.locator("#v_contrast")).toHaveText("+15");
    await savedSetting(kanu, "C0102.mp4", "hsl_red_h", 7);
    await savedSetting(kanu, "C0102.mp4", "status", "manual");
    // aplicar a todos pide confirmación; al cancelar no cambia nada
    page.once("dialog", (d) => d.dismiss());
    await page.locator("#btnPasteAll").click();
    await expect.poll(async () => (await kanu.settings("DJI_0001.mp4")).contrast).toBe(0);
    page.once("dialog", (d) => { expect(d.message()).toBe("¿Aplicar el color y la reducción de ruido de este clip a TODOS los clips?"); d.accept(); });
    await page.locator("#btnPasteAll").click();
    await expect(toast(page)).toHaveText("Aplicado a todos");
    await savedSetting(kanu, "DJI_0001.mp4", "contrast", 15);
    await savedSetting(kanu, "DJI_0001.mp4", "status", "manual");
  });
});

test.describe("Deshacer y rehacer", () => {
  test("botones, atajos y avisos", async ({ page, kanu }) => {
    await kanu.edit(page);
    await expect(page.locator("#btnUndo")).toBeDisabled();
    await expect(page.locator("#btnRedo")).toBeDisabled();
    await slide(page, "contrast", 20);
    await savedSetting(kanu, CLIPS[0], "contrast", 20);
    await expect(page.locator("#btnUndo")).toBeEnabled();
    await slide(page, "whites", -10);
    await savedSetting(kanu, CLIPS[0], "whites", -10);
    await page.locator("#btnUndo").click();
    await expect(toast(page)).toHaveText("↶ Deshecho: Blancos");
    await expect(page.locator("#v_whites")).toHaveText("0");
    await savedSetting(kanu, CLIPS[0], "whites", 0);
    await expect(page.locator("#btnRedo")).toBeEnabled();
    await page.keyboard.press("Control+Shift+z");
    await expect(toast(page)).toHaveText("↷ Rehecho: Blancos");
    await expect(page.locator("#v_whites")).toHaveText("-10");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+z");
    await expect(page.locator("#v_contrast")).toHaveText("0");
    await expect(page.locator("#clipStatus")).toHaveText("pendiente");
    await expect(page.locator("#btnUndo")).toBeDisabled();
    await page.keyboard.press("Control+z");
    await expect(toast(page)).toHaveText("No hay nada que deshacer");
    await page.keyboard.press("Control+y");
    await expect(page.locator("#v_contrast")).toHaveText("+20");
    await savedSetting(kanu, CLIPS[0], "contrast", 20);
  });

  test("cada clip tiene su propio historial", async ({ page, kanu }) => {
    await kanu.edit(page);
    await slide(page, "shadows", 12);
    await savedSetting(kanu, CLIPS[0], "shadows", 12);
    await selectClip(page, "C0102.mp4");
    await expect(page.locator("#btnUndo")).toBeDisabled();
    await selectClip(page, CLIPS[0]);
    await expect(page.locator("#btnUndo")).toBeEnabled();
  });

  test("varios cambios a la vez se describen en número", async ({ page, kanu }) => {
    await kanu.edit(page);
    await slide(page, "contrast", 5);
    await slide(page, "whites", 5);
    await slide(page, "blacks", 5);
    await slide(page, "shadows", 5);
    await savedSetting(kanu, CLIPS[0], "shadows", 5);
    await page.locator("#btnUndo").click();
    await expect(toast(page)).toHaveText("↶ Deshecho: 4 ajustes");
  });
});

test.describe("Estado y aprobación", () => {
  test("aprobar y quitar la aprobación vuelve al estado anterior", async ({ page, kanu }) => {
    await kanu.edit(page);
    await expect(page.locator("#btnApprove")).toHaveText("✓ Aprobar");
    await expect(page.locator("#btnApprove")).toHaveAttribute("title", "Marcar el clip como listo: «Corregir todo» no lo toca");
    await slide(page, "contrast", 3);
    await page.locator("#btnApprove").click();
    await expect(toast(page)).toHaveText("Clip aprobado");
    await expect(page.locator("#btnApprove")).toHaveText("✓ Aprobado");
    await expect(page.locator("#btnApprove")).toHaveClass(/on/);
    await expect(page.locator("#clipStatus")).toHaveText("aprobado");
    await savedSetting(kanu, CLIPS[0], "status", "aprobado");
    await expect(page.locator(".clip.on .ok-mark")).toBeVisible();
    await expect(page.locator(".grp.open .grp-head .sub", { hasText: "aprobado" })).toHaveText("2 videos · 1 aprobado");
    await page.locator("#btnApprove").click();
    await expect(toast(page)).toHaveText("Aprobación quitada");
    await expect(page.locator("#clipStatus")).toHaveText("manual");
    await savedSetting(kanu, CLIPS[0], "status", "manual");
  });
});

test.describe("Secciones del panel", () => {
  test("abiertas por defecto, resúmenes y se recuerdan", async ({ page, kanu }) => {
    await kanu.edit(page);
    const keys = ["Enderezar", "Manchas del sensor", "Luz", "Color", "Por color", "Por zonas", "Ruido", "Cortes para stock", "Estabilización"];
    await expect(page.locator("#panel .pnl")).toHaveCount(keys.length);
    for (const [i, k] of keys.entries()) await expect(page.locator("#panel .pnl").nth(i)).toHaveAttribute("data-k", k);
    for (const k of keys) {
      if (["Enderezar", "Luz", "Color"].includes(k)) await expect(panel(page, k)).toHaveClass(/open/);
      else await expect(panel(page, k)).not.toHaveClass(/open/);
    }
    await expect(panel(page, "Enderezar").locator(".pnl-sum")).toHaveText("derecho");
    await expect(panel(page, "Manchas del sensor").locator(".pnl-sum")).toHaveText("ninguna");
    await expect(panel(page, "Luz").locator(".pnl-sum")).toHaveText("sin cambios");
    await expect(panel(page, "Ruido").locator(".pnl-sum")).toHaveText("Apagado");
    await expect(panel(page, "Cortes para stock").locator(".pnl-sum")).toHaveText("1 clip de 4.8 s");
    await expect(panel(page, "Estabilización").locator(".pnl-sum")).toHaveText("Apagada");
    // el botón ✦ Auto del título no pliega la sección
    await expect(panel(page, "Enderezar").locator(".pnl-head button")).toHaveText("✦ Auto");
    await panel(page, "Luz").locator(".pnl-head").click();
    await expect(panel(page, "Luz")).not.toHaveClass(/open/);
    await panel(page, "Ruido").locator(".pnl-head").click();
    await expect(panel(page, "Ruido")).toHaveClass(/open/);
    await page.reload();
    await expect(page.locator("#clipName")).toHaveText(/mp4/);
    await expect(panel(page, "Luz")).not.toHaveClass(/open/);
    await expect(panel(page, "Ruido")).toHaveClass(/open/);
    await expect(panel(page, "Enderezar")).toHaveClass(/open/);
  });
});

test.describe("Enderezar", () => {
  test("botones de 0.1°, valor, recorte y cero", async ({ page, kanu }) => {
    await kanu.edit(page);
    await expect(page.locator("#v_rotate")).toHaveText("+0.0°".replace("+", ""));
    await expect(page.locator("#rotInfo")).toHaveText("");
    await page.locator("#btnRotP").click();
    await page.locator("#btnRotP").click();
    await expect(page.locator("#v_rotate")).toHaveText("+0.2°");
    await expect(page.locator("#v_rotate")).toHaveClass(/changed/);
    await expect(page.locator("#rotInfo")).toHaveText("Recorta 0.6 % por lado para no dejar bordes.");
    await expect(panel(page, "Enderezar").locator(".pnl-sum")).toHaveText("+0.2°");
    await savedSetting(kanu, CLIPS[0], "rotate", 0.2);
    await page.locator("#btnRotM").click();
    await page.locator("#btnRotM").click();
    await page.locator("#btnRotM").click();
    await expect(page.locator("#v_rotate")).toHaveText("-0.1°");
    await page.locator("#btnRot0").click();
    await expect(page.locator("#v_rotate")).toHaveText("0.0°");
    await savedSetting(kanu, CLIPS[0], "rotate", 0);
    await expect(page.locator("#clipStatus")).toHaveText("manual");
  });

  test("control deslizante con límite de ±15° y cuadrícula", async ({ page, kanu }) => {
    await kanu.edit(page);
    await slide(page, "rotate", 3.4);
    await expect(page.locator("#v_rotate")).toHaveText("+3.4°");
    await expect(page.locator("#straightGrid")).toBeVisible();
    await expect(page.locator("#straightGrid")).toBeHidden();
    page.once("dialog", (d) => d.accept("40"));
    await page.locator("#v_rotate").click();
    await expect(page.locator("#v_rotate")).toHaveText("+15.0°");
    await savedSetting(kanu, CLIPS[0], "rotate", 15);
  });

  test("trazar una línea recta endereza el clip", async ({ page, kanu }) => {
    await kanu.edit(page);
    await page.locator("#btnLine").click();
    await expect(page.locator("#btnLine")).toHaveClass(/on/);
    await expect(page.locator("#lineLayer")).toBeVisible();
    await expect(toast(page)).toHaveText("Traza una línea sobre algo que debería estar recto");
    const b = (await page.locator("#lineLayer").boundingBox())!;
    await page.mouse.move(b.x + 100, b.y + 200);
    await page.mouse.down();
    await page.mouse.move(b.x + 300, b.y + 210, { steps: 5 });
    await page.mouse.move(b.x + 500, b.y + 220, { steps: 5 });
    await page.mouse.up();
    await expect(toast(page)).toHaveText("Enderezado -2.9°");
    await expect(page.locator("#v_rotate")).toHaveText("-2.9°");
    await expect(page.locator("#lineLayer")).toBeHidden();
    await expect(page.locator("#btnLine")).not.toHaveClass(/on/);
  });

  test("una línea muy corta no hace nada y Escape sale", async ({ page, kanu }) => {
    await kanu.edit(page);
    await page.locator("#btnLine").click();
    const b = (await page.locator("#lineLayer").boundingBox())!;
    await page.mouse.move(b.x + 100, b.y + 200);
    await page.mouse.down();
    await page.mouse.move(b.x + 105, b.y + 203);
    await page.mouse.up();
    await expect(page.locator("#lineLayer")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#lineLayer")).toBeHidden();
    await expect(page.locator("#v_rotate")).toHaveText("0.0°");
  });
});

test.describe("Visor", () => {
  test("modos después, dividido y antes", async ({ page, kanu }) => {
    await kanu.edit(page);
    const btn = (m: string) => page.locator(`#viewMode button[data-mode="${m}"]`);
    await expect(btn("after")).toHaveClass("on");
    await expect(page.locator("#wipe")).toBeHidden();
    await expect(page.locator("#tagBefore")).toBeHidden();
    await expect(page.locator("#tagAfter")).toBeVisible();
    await btn("split").click();
    await expect(btn("split")).toHaveClass("on");
    await expect(page.locator("#wipe")).toBeVisible();
    await expect(page.locator("#wipe")).toHaveAttribute("style", /left: 50%/);
    await expect(page.locator("#tagBefore")).toBeVisible();
    await expect(page.locator("#tagAfter")).toBeVisible();
    // arrastrar la cortina
    const s = (await page.locator("#stage").boundingBox())!;
    const w = (await page.locator("#wipe").boundingBox())!;
    await page.mouse.move(w.x + w.width / 2, s.y + s.height / 2);
    await page.mouse.down();
    await page.mouse.move(s.x + s.width * 0.25, s.y + s.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator("#wipe")).toHaveAttribute("style", /left: 2[45](\.\d+)?%;/);
    await btn("before").click();
    await expect(page.locator("#wipe")).toBeHidden();
    await expect(page.locator("#tagAfter")).toBeHidden();
    await expect(page.locator("#tagBefore")).toBeVisible();
  });

  test("teclas de tiempo y barra de tiempo", async ({ page, kanu }) => {
    await kanu.edit(page, "DJI_0001.mp4");
    await expect(page.locator("#timeLabel")).toHaveText("0:00.0 / 0:06.0");
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#timeLabel")).toHaveText("0:01.0 / 0:06.0");
    await page.keyboard.press("Shift+ArrowRight");
    await expect(page.locator("#timeLabel")).toHaveText("0:01.1 / 0:06.0");
    await page.keyboard.press("l");
    await expect(page.locator("#timeLabel")).toHaveText("0:06.0 / 0:06.0");   // no pasa del final
    await page.keyboard.press("Home");
    await expect(page.locator("#timeLabel")).toHaveText("0:00.0 / 0:06.0");
    await page.keyboard.press("l");
    await page.keyboard.press("j");
    await page.keyboard.press("Shift+ArrowRight");
    await expect(page.locator("#timeLabel")).toHaveText("0:00.1 / 0:06.0");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("j");
    await expect(page.locator("#timeLabel")).toHaveText("0:00.0 / 0:06.0");   // ni del inicio
    await expect(page.locator("#scrub")).toHaveValue("0");
    await page.locator("#tpFwd").click();
    await expect(page.locator("#timeLabel")).toHaveText("0:05.0 / 0:06.0");
    await expect(page.locator("#scrub")).toHaveValue("833");
    await page.locator("#tpStart").click();
    await expect(page.locator("#timeLabel")).toHaveText("0:00.0 / 0:06.0");
    await page.locator("#scrub").evaluate((el: HTMLInputElement) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "500");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(page.locator("#timeLabel")).toHaveText("0:03.0 / 0:06.0");
    await expect(page.locator("#loading")).toBeHidden();
  });

  test("controles del reproductor: repetir y sonido", async ({ page, kanu }) => {
    await kanu.edit(page);
    await expect(page.locator("#tpLoop")).toHaveClass(/on/);
    await expect(page.locator("#tpMute")).not.toHaveClass(/on/);
    await expect(page.locator("#tpPlay svg path")).toHaveCount(1);
    await page.locator("#tpLoop").click();
    await expect(page.locator("#tpLoop")).not.toHaveClass(/on/);
    await page.locator("#tpMute").click();
    await expect(page.locator("#tpMute")).toHaveClass(/on/);
  });

  test("reproducir y pausar con el botón, la tecla y el clic en el video", async ({ page, kanu }) => {
    await kanu.edit(page, "DJI_0001.mp4");
    await page.locator("#tpPlay").click();
    await expect(page.locator("#tpPlay")).toHaveClass(/playing/, { timeout: 30_000 });
    await expect(page.locator("#tpPlay svg rect")).toHaveCount(2);
    await expect(page.locator("#timeLabel")).not.toHaveText("0:00.0 / 0:06.0");
    await page.keyboard.press(" ");
    await expect(page.locator("#tpPlay")).not.toHaveClass(/playing/);
    await page.locator("#stage").click();
    await expect(page.locator("#playFlash")).toHaveText("▶");
    await expect(page.locator("#tpPlay")).toHaveClass(/playing/, { timeout: 30_000 });
    await page.locator("#stage").click();
    await expect(page.locator("#playFlash")).toHaveText("❚❚");
    await expect(page.locator("#tpPlay")).not.toHaveClass(/playing/);
  });

  test("ruido al 100%: panel con recortes y zona", async ({ page, kanu }) => {
    await kanu.edit(page);
    await expect(page.locator("#noisePanel")).toBeHidden();
    await page.locator("#btnNoise").click();
    await expect(page.locator("#noisePanel")).toBeVisible();
    await expect(page.locator("#cropMark")).toBeVisible();
    await expect(page.locator("#cropBLabel")).toHaveText("Con reducción: Media (vista previa; el clip está en Apagado)");
    await page.locator("#btnNoiseClose").click();
    await expect(page.locator("#noisePanel")).toBeHidden();
    await expect(page.locator("#cropMark")).toBeHidden();
  });
});

test.describe("Ruido, cortes y estabilización", () => {
  test("reducción de ruido: opciones, resumen y guardado", async ({ page, kanu }) => {
    await kanu.edit(page);
    const sel = page.locator("#denoise");
    await expect(sel.locator("option")).toHaveText(["Apagado", "Suave", "Media", "Fuerte", "Máxima (lenta)"]);
    await panel(page, "Ruido").locator(".pnl-head").click();
    await sel.selectOption("fuerte");
    await savedSetting(kanu, CLIPS[0], "denoise", "fuerte");
    await expect(panel(page, "Ruido").locator(".pnl-sum")).toHaveText("Fuerte");
    await expect(page.locator("#clipStatus")).toHaveText("manual");
    await expect(page.locator(".clip.on .sub.dim")).toHaveText("Ruido Fuerte");
  });

  test("cortes para stock: duración y ralentizar", async ({ page, kanu }) => {
    await kanu.edit(page, "DJI_0001.mp4");
    await panel(page, "Cortes para stock").locator(".pnl-head").click();
    await expect(page.locator("#segOn")).toBeChecked();
    await expect(page.locator("#segMin")).toHaveValue("12");
    await expect(page.locator("#segMax")).toHaveValue("14");
    await expect(page.locator("#segSlow")).toHaveValue("1.2");
    await expect(page.locator("#segInfo")).toHaveText(/^Salen 1 clip de 7\.2 s · ralentizado 1\.20× → 25p\s*Más corto que 12 s aun ralentizando\.$/);
    await page.locator("#segSlow").selectOption("1");
    await expect(page.locator("#segInfo")).toHaveText(/^Salen 1 clip de 6\.0 s · velocidad normal \(30p\)/);
    await page.locator("#segMin").fill("3");
    await page.locator("#segMin").press("Tab");
    await page.locator("#segMax").fill("3");
    await page.locator("#segMax").press("Tab");
    await expect(page.locator("#segInfo")).toHaveText(/^Salen 2 clips de 3\.0 s/);
    await expect(panel(page, "Cortes para stock").locator(".pnl-sum")).toHaveText("2 clips de 3.0 s");
    await expect.poll(async () => (await kanu.settings("DJI_0001.mp4")).segment).toEqual({ enabled: true, min: 3, max: 3, max_slow: 1 });
    await expect(page.locator(".clip.on .sub").nth(0)).toHaveText("0:06.0 · 2 clips");
    await expect(page.locator("#segMarks .seg-mark")).toHaveCount(1);
    await expect(page.locator("#segMarks .seg-label").nth(1)).toHaveText("#2 Sin estab.");
    await expect(page.locator("#segMarks .seg-label").nth(0)).toHaveText("#1 Sin estab.");
  });

  test("estabilización: niveles, métodos y textos", async ({ page, kanu }) => {
    await kanu.edit(page);
    await panel(page, "Estabilización").locator(".pnl-head").click();
    await expect(page.locator("#stabLevel option")).toHaveText(["Apagada", "Suave", "Media", "Fuerte"]);
    await expect(page.locator("#stabMethod option")).toHaveText(["Automático", "Giroscopio de la cámara", "Análisis de imagen (como Premiere)"]);
    await expect(page.locator("#stabInfo")).toHaveText("Sin estabilizar.");
    await page.locator("#stabLevel").selectOption("media");
    await savedSetting(kanu, CLIPS[0], "stabilize", "media");
    await expect(panel(page, "Estabilización").locator(".pnl-sum")).toHaveText("Media");
    await expect(page.locator("#stabInfo")).toHaveText("Se estabilizará al exportar. Para verla antes, usa Comparar (~1 min).");
    await expect(page.locator("#btnStabPreview")).toBeVisible();
    await expect(page.locator(".clip.on .sub.dim")).toHaveText("Estab. Media");
    await page.locator("#stabMethod").selectOption("imagen");
    await savedSetting(kanu, CLIPS[0], "stab_method", "imagen");
  });
});
