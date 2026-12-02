# Changelog — 1.2.1

Reels más ordenados (video primero, voz y música al final) y canales de mensajería que por fin obedecen al interruptor.

## Cambiado

- **Video primero, voz y música después.** Los clips se generan siempre sin audio; la voz y la música se ponen en un segundo paso con **«Poner voz y música»**, sin volver a aprobar ni pagar el video. El costo que apruebas son solo los clips y las imágenes de escena; la música (unos US$0.08) se pide aparte, al poner la voz.
- **Pocas escenas largas.** El Director de video reparte el reel en escenas de 8 a 15 s (uno de 15 s es un solo clip) en lugar de partir una idea en clips cortos.
- **El reel se entrega completo.** El Director espera a que termine la producción y entrega el reel con voz y música.
- **Gráficos con momento de entrada.** En un clip largo, el gráfico puede aparecer en el segundo en que se habla de eso (`at`).
- **Música de fondo** con volumen por defecto de 0.28.

## Corregido

- **Un canal apagado seguía respondiendo.** El interruptor solo cambiaba la base de datos; ahora detiene o arranca el canal en vivo y recuerda el estado al reiniciar. Telegram, Discord, Slack y Web ganan una desconexión real, con opción de borrar credenciales.
- **WhatsApp: guardar ajustes tiraba la conexión.** Los cambios de recepción se aplican en vivo, sin reconstruir el socket, así que dos guardados seguidos ya no se pisan.
- **WhatsApp: «solo mensajes propios» se ignoraba** y el canal siempre funcionaba en ese modo. Ahora respeta tu elección.
- **WhatsApp: el chat contigo mismo** no se reconocía en algunos dispositivos.
- **WhatsApp: desvincular** ahora quita también el dispositivo de «Dispositivos vinculados» de tu teléfono.
- **El diálogo de WhatsApp mostraba valores por defecto** cuando el canal estaba desconectado; ahora muestra los guardados, y el estado incluye el error si lo hay.
