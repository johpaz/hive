# Changelog — 1.1.9

Primer arreglo de la voz local en Windows.

## Corregido

- **Kitten TTS no se instalaba en Windows.** El paquete de voz se descomprimía con el `tar` de Git for Windows, que confundía la ruta del disco (`C:\…`) con un equipo remoto. Ahora se busca el `tar` propio del sistema. La corrección completa llegó en 1.1.10.
