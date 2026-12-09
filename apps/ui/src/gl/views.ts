// Los tres visores WebGL: el principal y los dos recortes de «Ruido al 100%».
// Cada componente registra el suyo al montarse; la lógica los usa desde aquí.
import type { Renderer } from "./Renderer";

export const views: { view: Renderer | null; cropA: Renderer | null; cropB: Renderer | null } = {
  view: null, cropA: null, cropB: null,
};

export const allViews = () => [views.view, views.cropA, views.cropB].filter(Boolean) as Renderer[];
