# Changelog — 1.2.4

Conectores: Notion, Linear, Stripe y más de veinte servicios, conectados con un clic desde Hive.

## Añadido

- **Sección «Conectores».** Nueva pantalla en el menú lateral con un catálogo de 29 servicios (Notion, Atlassian, Linear, Canva, Stripe, Supabase, Zapier y otros) más Gmail, Calendar y Drive de Google. Se conectan con un botón y la autorización en el navegador; Hive se registra solo en cada servicio, sin crear aplicaciones ni copiar claves.
- **Los agentes usan los conectores.** El coordinador sabe qué servicios tienes conectados y descubre sus herramientas buscando, sin agentes nuevos por conector. Los resultados grandes o binarios van al almacén de artefactos y no al contexto.
- **Confirmación de acciones.** Las herramientas que modifican datos piden tu aprobación antes de ejecutarse. Se elige por conector: confirmar solo lo que modifica (por defecto), confirmar todo o no pedir confirmación. Vercel, Netlify, Supabase, Neon, Cloudflare, Mercado Pago, Stripe y PayPal arrancan en «confirmar todo».
- **Logos reales de cada servicio**, estado de la conexión («Conectado», «Requiere autorización») y lista de herramientas disponibles.
- **App de escritorio:** la autorización se abre en el navegador del sistema y la app se actualiza sola al volver.

## Cambiado

- El cliente MCP admite OAuth 2.1 con registro dinámico y renovación de tokens; los tokens se guardan cifrados. Si una autorización caduca o se revoca, el conector pasa a «Requiere autorización» en vez de fallar en silencio.

## Notas

- Alegra, Calendly, Dropbox, Figma, Gamma y Similarweb no se pueden conectar desde una instalación local (exigen una dirección de retorno https o solo registran a socios); Slack, GitHub y HubSpot tampoco admiten registro automático. Quedan para una fase posterior.
