# Changelog — 1.2.7

Ajustes del estudio de video y de la integración continua.

## Corregido

- **Estudio de video: las tarjetas ya no exigen un prompt.** Las tarjetas del proyecto pueden crearse sin texto de prompt en vez de rechazarse.
- **Excel:** ajuste menor en la escritura de hojas (`office_escribir_xlsx`).

## Interno

- La integración continua ya no ejecuta las pruebas de navegador (se activan con `BROWSER_TESTS=1`), instala las herramientas que necesitan las pruebas y usa versiones más recientes de las acciones de checkout y de subida de artefactos.
