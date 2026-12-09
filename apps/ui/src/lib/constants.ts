// Controles, etiquetas y textos fijos de la interfaz.

export type SliderDef = [key: string, label: string, min: number, max: number, step: number, cls?: string];

export const SLIDERS: { light: SliderDef[]; color: SliderDef[] } = {
  light: [
    ["exposure", "Exposición", -2, 2, 0.05],
    ["contrast", "Contraste", -100, 100, 1],
    ["highlights", "Altas luces", -100, 100, 1],
    ["shadows", "Sombras", -100, 100, 1],
    ["whites", "Blancos", -100, 100, 1],
    ["blacks", "Negros", -100, 100, 1],
  ],
  color: [
    ["temperature", "Temperatura", -100, 100, 1, "temp"],
    ["tint", "Tinte", -100, 100, 1, "tint"],
    ["vibrance", "Intensidad", -100, 100, 1],
    ["saturation", "Saturación", -100, 100, 1],
  ],
};

/** Por color (HSL): 8 gamas, mismo orden y centros (grados) que grade.HSL_COLORS en el motor. */
export const HSL: [color: string, label: string, hue: number][] = [
  ["red", "Rojos", 0], ["orange", "Naranjas", 30], ["yellow", "Amarillos", 60], ["green", "Verdes", 120],
  ["aqua", "Aguamarinas", 180], ["blue", "Azules", 225], ["purple", "Morados", 270], ["magenta", "Magentas", 315],
];
export const ZONES: [zone: string, label: string][] = [["shadows", "Sombras"], ["mid", "Medios tonos"], ["high", "Luces"]];
export const HSL_KEYS = HSL.flatMap(([c]) => ["h", "s", "l"].map((p) => `hsl_${c}_${p}`));
export const ZONE_KEYS = ZONES.flatMap(([z]) => [`zone_${z}_hue`, `zone_${z}_sat`]);
export const COLOR_KEYS = [...SLIDERS.light, ...SLIDERS.color].map((s) => s[0]).concat(HSL_KEYS, ZONE_KEYS);

/** Nombres de los ajustes para los avisos de deshacer. */
export const LABEL: Record<string, string> = {
  exposure: "Exposición", contrast: "Contraste", highlights: "Altas luces", shadows: "Sombras",
  whites: "Blancos", blacks: "Negros", temperature: "Temperatura", tint: "Tinte", vibrance: "Intensidad",
  saturation: "Saturación", rotate: "Enderezar", denoise: "Ruido", stabilize: "Estabilización",
  stab_method: "Método de estabilización", trim_in: "Entrada", trim_out: "Salida", sections: "Cortes",
  segment: "Cortes para stock", spots: "Manchas", status: "Estado",
};

// revisión para stock (🟢 🟡 🔵 🔴)
export const RV_LABEL: Record<string, string> = { bien: "Bien", revisar: "Revisar", repetido: "Repetido", descartar: "No se vende" };
export const RV_SHORT: Record<string, string> = {
  "Posible desenfoque": "foco", Desenfocado: "desenfocado", Quemado: "quemado", "Mucho blanco": "mucho blanco",
  "Muy oscuro": "oscuro", "Oscuro y con ruido": "oscuro", "Estabilización fuerte": "estab. fuerte", "Golpes sin cortar": "golpes",
};
export const RV_HINT: Record<string, string> = {
  bien: "Se exporta sin avisos", revisar: "Se exporta; conviene mirarlo",
  repetido: "Casi igual a otro clip; se exporta igual", descartar: "No se exporta al procesar una tanda",
};

/** Pasos de la corrección automática: nombre y parte del tiempo total que suele tomar. */
export const AUTO_STEPS: Record<string, [string, number]> = {
  luz: ["Midiendo luz y color", 0.10], ruido: ["Midiendo el ruido", 0.15],
  vibracion: ["Midiendo la vibración (recorre todo el video)", 0.45], estilo: ["Aplicando tu estilo de color", 0.12],
  horizonte: ["Enderezando el horizonte", 0.08], revision: ["Revisando foco, luz y repetidos", 0.10],
};

export const METHOD_NAME: Record<string, string> = { giroscopio: "giroscopio de la cámara", imagen: "análisis de imagen" };
/** Niveles de estabilización de menos a más. */
export const STAB_ORDER = ["off", "suave", "media", "fuerte"];

/** Secciones del panel abiertas la primera vez. */
export const PANEL_OPEN_DEFAULT = ["Enderezar", "Luz", "Color"];

export const VIDEO_RE = /\.(mp4|mov|mxf|m4v)$/i;

export const TIPS: [icon: string, title: string, html: string][] = [
  ["✦", "Corrige todo de una vez", "<b>✦ Corregir todo</b> analiza cada clip y aplica color natural, ruido, estabilización y horizonte. Los que ajustaste a mano no se tocan."],
  ["⇆", "Antes y después", "En el visor elige <b>Dividido</b> y arrastra la línea para comparar el original con la corrección."],
  ["⌨", "Atajos del reproductor", "<kbd>Espacio</kbd> o <kbd>K</kbd> reproduce, <kbd>J</kbd> / <kbd>L</kbd> saltan 5 s y <kbd>←</kbd> <kbd>→</kbd> mueven 1 s."],
  ["📐", "Horizonte torcido", "En <b>Enderezar</b> usa <b>Trazar línea recta</b> sobre un edificio o el horizonte y el clip se gira solo."],
  ["◎", "Manchas del sensor", "¿Un punto oscuro en el mismo sitio de todo el video? Márcalo en <b>Manchas del sensor</b> y Kanu le devuelve la luz."],
  ["↺", "Deshacer sin miedo", "<kbd>⌘</kbd> <kbd>Z</kbd> deshace cualquier ajuste y <kbd>⌘</kbd> <kbd>⇧</kbd> <kbd>Z</kbd> lo rehace. Doble clic en un control lo pone en 0."],
  ["🎞", "Un clip más por toma", "Si ralentizar un poco permite sacar otro clip de 12 a 14 s, Kanu lo hace sin inventar fotogramas."],
  ["🎨", "Tu propio estilo", "En <b>Ajustes</b> sube pares de antes y después editados por ti y Kanu aprende tu forma de corregir el color."],
];
