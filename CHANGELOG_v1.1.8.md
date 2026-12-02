# Changelog — 1.1.8

Hive crea imágenes desde el chat y estrena una voz local en español que funciona sin conexión.

## Añadido

- **Generación de imágenes.** Pídele una imagen al agente en el chat web o en Telegram. Se genera con el modelo que elijas en Providers → Imagen (FLUX de NVIDIA, por ahora).
- **Carpeta visible para lo que Hive crea.** Las imágenes y demás archivos quedan en una carpeta de tu equipo, con nombres legibles, y no escondidos junto a la base de datos.
- **Kitten TTS 2 Mini como voz local.** Reemplaza a Piper en español: funciona sin conexión y arranca con el gateway. Providers → Voz muestra su estado y deja escucharla.
- **Más modelos de transcripción:** Parakeet y Canary de NVIDIA, Scribe de ElevenLabs y GPT Transcribe de OpenAI.
- **Reconciliación de modelos de voz activos** al cambiar de proveedor, y pruebas de humo para Kitten TTS y la transcripción.

## Corregido

- **Piper en macOS Intel** devolvía 404 al descargar el binario: se corrigió el nombre.
