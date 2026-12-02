# Changelog — 1.2.3

Gráficos nativos en Excel y canales más callados: solo la respuesta final.

## Añadido

- **Gráficos nativos en Excel.** `office_escribir_xlsx` y `office_editar_xlsx` crean gráficos de Excel editables que leen las celdas de la hoja: columnas, barras, líneas, torta, área y dispersión, hasta varios por hoja. Los rangos inválidos se omiten con un aviso, sin romper el libro.

## Cambiado

- **Los canales reciben solo la respuesta final.** El modo de narración por defecto pasa de «hitos» a «apagado»: en Telegram, WhatsApp y demás solo llega la respuesta, más el indicador nativo de «escribiendo…». Los canales que tenían el modo anterior sin haberlo elegido se migran a apagado; quien eligió «todos» lo conserva.
- **Se retiran el actualizador de escritorio y el diálogo de bienvenida** de la interfaz, junto con sus tarjetas y almacenes.

## Corregido

- **«Escribiendo…» desaparecía en turnos largos.** WhatsApp lo refresca cada 8 s y Telegram ya no deja temporizadores duplicados ni lo apaga con mensajes de progreso.
