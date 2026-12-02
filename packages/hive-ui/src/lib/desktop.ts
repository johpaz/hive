/** ¿Corre dentro de la app de escritorio (Tauri) y no en un navegador? */
export function isDesktopApp(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
