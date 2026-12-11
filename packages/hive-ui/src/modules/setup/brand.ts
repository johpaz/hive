/**
 * Textos de marca del asistente de configuración.
 *
 * Está aislado en un archivo propio porque es lo único que cambia entre Hive y
 * sus verticales derivados (hiveCrypto, hiveCode, HiveLearn): al derivar un
 * vertical se edita este archivo y la primera pantalla ya habla del producto
 * correcto, en vez de tener que perseguir cadenas por todo el asistente.
 */

export const SETUP_BRAND = {
  /** Nombre del producto, tal como se muestra al usuario. */
  name: "Hive",
} as const;

// Los textos de bienvenida (eyebrow, titular, párrafo, «¡Todo listo!») y la
// bajada de la cabecera viven en i18n/locales/{es,en}/setup.json → «brand».
// Al derivar un vertical, cambia `name` aquí y los textos de «brand» allí.
