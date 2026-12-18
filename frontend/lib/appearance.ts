/**
 * Aspecto de la app como en el iPhone: Claro, Oscuro o Automático (sigue al sistema).
 * Solo aplica dentro de la app (dashboard/demo); la landing se queda clara.
 */
export type Appearance = "light" | "dark" | "auto";

export const APPEARANCE_KEY = "fydry_appearance";
export const APPEARANCE_EVENT = "fydry_appearance_changed";
const DARK_QUERY = "(prefers-color-scheme: dark)";

export function getAppearance(): Appearance {
  if (typeof window === "undefined") return "auto";
  const saved = localStorage.getItem(APPEARANCE_KEY);
  return saved === "light" || saved === "dark" ? saved : "auto";
}

export function setAppearance(value: Appearance) {
  localStorage.setItem(APPEARANCE_KEY, value);
  window.dispatchEvent(new Event(APPEARANCE_EVENT));
}

export const resolvesDark = (value: Appearance) =>
  value === "dark" || (value === "auto" && window.matchMedia(DARK_QUERY).matches);

/** Pone o quita el modo oscuro y ajusta el color de la barra de estado del teléfono. */
export function applyDark(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((m) => m.setAttribute("content", dark ? "#000000" : "#ffffff"));
}

/**
 * Mantiene el aspecto aplicado mientras la app está abierta (cambios en Ajustes o del sistema).
 * Devuelve la función para limpiar al salir de la app (la landing vuelve a claro).
 */
export function watchAppearance(): () => void {
  const mql = window.matchMedia(DARK_QUERY);
  const update = () => applyDark(resolvesDark(getAppearance()));
  update();
  mql.addEventListener("change", update);
  window.addEventListener(APPEARANCE_EVENT, update);
  window.addEventListener("storage", update);
  return () => {
    mql.removeEventListener("change", update);
    window.removeEventListener(APPEARANCE_EVENT, update);
    window.removeEventListener("storage", update);
    applyDark(false);
  };
}

/** Script en línea para <head>: aplica el oscuro antes de pintar y evita el destello blanco. */
export const APPEARANCE_BOOT_SCRIPT = `(function(){try{
if(!/^\\/(dashboard|demo)(\\/|$)/.test(location.pathname))return;
var a=localStorage.getItem("${APPEARANCE_KEY}");
var d=a==="dark"||(a!=="light"&&window.matchMedia("${DARK_QUERY}").matches);
if(d)document.documentElement.classList.add("dark");
}catch(e){}})();`;
