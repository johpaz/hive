/**
 * Internacionalización de la interfaz (español / inglés).
 *
 * Orden para elegir el idioma: lo que el usuario escogió en esta máquina
 * (localStorage) → el idioma de su perfil → el del sistema → español.
 * El idioma del perfil lo aplica `useSyncLanguageWithProfile`.
 */
import i18n from "i18next";
import { initReactI18next } from "react-i18next";

export const SUPPORTED_LANGUAGES = ["es", "en"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = "es";
export const LANGUAGE_STORAGE_KEY = "hive-lang";

/** Normaliza "en-US", "es_CO", "English"… a un idioma soportado, o null. */
export function normalizeLanguage(value: string | null | undefined): Language | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (v.startsWith("es") || v.startsWith("spanish") || v.startsWith("espa")) return "es";
  if (v.startsWith("en") || v.startsWith("english") || v.startsWith("ingl")) return "en";
  return null;
}

export function storedLanguage(): Language | null {
  try {
    return normalizeLanguage(localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function detectInitialLanguage(): Language {
  const nav = typeof navigator !== "undefined" ? navigator.language : undefined;
  return storedLanguage() ?? normalizeLanguage(nav) ?? DEFAULT_LANGUAGE;
}

// Cada archivo locales/<idioma>/<espacio>.json es un espacio de nombres: agregar
// uno nuevo no requiere tocar este archivo.
const files = import.meta.glob<Record<string, unknown>>("./locales/*/*.json", { eager: true, import: "default" });
const resources: Record<string, Record<string, Record<string, unknown>>> = {};
for (const [path, content] of Object.entries(files)) {
  const m = path.match(/\.\/locales\/([^/]+)\/([^/]+)\.json$/);
  if (m) (resources[m[1]] ??= {})[m[2]] = content;
}
export const NAMESPACES = Object.keys(resources[DEFAULT_LANGUAGE] ?? {});

void i18n.use(initReactI18next).init({
  resources,
  lng: detectInitialLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: [...SUPPORTED_LANGUAGES],
  ns: NAMESPACES,
  defaultNS: "common",
  interpolation: { escapeValue: false }, // React ya escapa
  returnNull: false,
});

function reflectOnDocument(lng: string) {
  if (typeof document !== "undefined") document.documentElement.lang = lng;
}
reflectOnDocument(i18n.language);
i18n.on("languageChanged", reflectOnDocument);

export default i18n;
