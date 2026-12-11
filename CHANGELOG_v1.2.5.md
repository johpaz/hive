# Changelog — 1.2.5

Actualizar ya no vuelve a descargar la voz local, y el selector de confirmación de los conectores se lee bien.

## Corregido

- **Kitten TTS se descargaba de nuevo en cada actualización.** La instalación vivía en una carpeta por versión de Hive, así que cada versión nueva bajaba otra vez unos 380 MB aunque el modelo fuera el mismo. Ahora Hive reutiliza la instalación anterior más reciente (renombrándola, sin copiar) y solo descarga si no hay ninguna completa.
- **Las versiones viejas de Kitten ya no se acumulan.** Hive borra las carpetas de versiones anteriores tras instalar o reutilizar; quien tenía varias recupera ~380 MB por cada una.
- **Selector de confirmación de los conectores ilegible en la app de escritorio.** Se veía como una barra clara sin texto en Linux; ahora usa el selector del resto de Hive.
