/**
 * Catálogo de conectores: cada entrada es datos, no código.
 *
 * - `mcp-oauth`: servidor MCP remoto (transporte http) con OAuth 2.1 y registro dinámico de
 *   cliente. No hace falta registrar una app en el proveedor: Hive se registra solo.
 * - `nativo`: integración propia de Hive que ya existe (Google). Se muestra en el mismo
 *   catálogo, pero se conecta con su flujo de siempre.
 *
 * Los endpoints de `mcp-oauth` se verificaron (401 con `WWW-Authenticate` + metadata del servidor
 * de autorización con `registration_endpoint` y PKCE S256) el 2026-12-02. Verificar la URL antes
 * de añadir uno nuevo: no todos los que piden OAuth admiten registro dinámico (Slack, GitHub,
 * HubSpot, Asana, Xero, Box, Zendesk y DocuSign exigen una app registrada y no sirven aquí).
 * El orden del arreglo es el orden en que la UI muestra las categorías.
 *
 * Probados el 2026-12-02 y que NO sirven desde una app local (por eso no están): Dropbox y Figma
 * solo registran a socios aprobados; Alegra y Gamma solo aceptan una lista cerrada de
 * direcciones de retorno (rechazan hasta `localhost`); Calendly exige https en producción;
 * Similarweb bloquea con 403 a los clientes automáticos. Calendly, Alegra y Gamma se podrían
 * conectar con un retorno https propio (el intermediario en la nube de la fase 2).
 */

export type ConnectorKind = "mcp-oauth" | "nativo";
export type ConnectorCategory =
  | "productividad" | "diseno" | "desarrollo" | "datos" | "reuniones" | "soporte" | "finanzas" | "automatizacion" | "google";

export interface ConnectorDef {
  id: string;
  name: string;
  description: string;
  category: ConnectorCategory;
  kind: ConnectorKind;
  /** Solo `mcp-oauth`: endpoint MCP (Streamable HTTP). */
  url?: string;
  /** Solo `nativo`: servicio de Google que representa. */
  googleService?: "gmail" | "calendar" | "drive";
  /** Sitio del proveedor, para el enlace «más información». */
  homepage?: string;
  /**
   * Confirmación inicial de acciones. Por defecto «writes»; «always» en los que mueven dinero
   * o tocan infraestructura y datos, donde un error cuesta caro.
   */
  defaultConfirm?: "always" | "writes" | "never";
}

export const CONNECTORS: readonly ConnectorDef[] = [
  {
    id: "notion",
    name: "Notion",
    description: "Busca, lee y crea páginas y bases de datos de tu espacio de trabajo.",
    category: "productividad",
    kind: "mcp-oauth",
    url: "https://mcp.notion.com/mcp",
    homepage: "https://www.notion.com",
  },
  {
    id: "atlassian",
    name: "Atlassian",
    description: "Consulta y gestiona incidencias de Jira y páginas de Confluence.",
    category: "productividad",
    kind: "mcp-oauth",
    url: "https://mcp.atlassian.com/v2/mcp",
    homepage: "https://www.atlassian.com",
  },
  {
    id: "monday",
    name: "monday",
    description: "Consulta y actualiza tableros, elementos y proyectos del equipo.",
    category: "productividad",
    kind: "mcp-oauth",
    url: "https://mcp.monday.com/mcp",
    homepage: "https://monday.com",
  },
  {
    id: "airtable",
    name: "Airtable",
    description: "Lee y edita bases, tablas y registros.",
    category: "productividad",
    kind: "mcp-oauth",
    url: "https://mcp.airtable.com/mcp",
    homepage: "https://airtable.com",
  },
  {
    id: "clickup",
    name: "ClickUp",
    description: "Gestiona tareas, listas y documentos de tu espacio de trabajo.",
    category: "productividad",
    kind: "mcp-oauth",
    url: "https://mcp.clickup.com/mcp",
    homepage: "https://clickup.com",
  },
  {
    id: "todoist",
    name: "Todoist",
    description: "Consulta y crea tareas y proyectos personales.",
    category: "productividad",
    kind: "mcp-oauth",
    url: "https://ai.todoist.net/mcp",
    homepage: "https://todoist.com",
  },
  {
    id: "miro",
    name: "Miro",
    description: "Lee y organiza tableros de ideas y diagramas.",
    category: "productividad",
    kind: "mcp-oauth",
    url: "https://mcp.miro.com",
    homepage: "https://miro.com",
  },
  {
    id: "jotform",
    name: "Jotform",
    description: "Consulta formularios y las respuestas recibidas.",
    category: "productividad",
    kind: "mcp-oauth",
    url: "https://mcp.jotform.com",
    homepage: "https://www.jotform.com",
  },
  {
    id: "canva",
    name: "Canva",
    description: "Busca y crea diseños en tu cuenta.",
    category: "diseno",
    kind: "mcp-oauth",
    url: "https://mcp.canva.com/mcp",
    homepage: "https://www.canva.com",
  },
  {
    id: "webflow",
    name: "Webflow",
    description: "Gestiona sitios, páginas y contenido del CMS.",
    category: "diseno",
    kind: "mcp-oauth",
    url: "https://mcp.webflow.com/mcp",
    homepage: "https://webflow.com",
  },
  {
    id: "wix",
    name: "Wix",
    description: "Gestiona sitios, productos y contenido de tu cuenta de Wix.",
    category: "diseno",
    kind: "mcp-oauth",
    url: "https://mcp.wix.com/mcp",
    homepage: "https://www.wix.com",
  },
  {
    id: "linear",
    name: "Linear",
    description: "Consulta y gestiona incidencias, proyectos y ciclos del equipo.",
    category: "desarrollo",
    kind: "mcp-oauth",
    url: "https://mcp.linear.app/mcp",
    homepage: "https://linear.app",
  },
  {
    id: "sentry",
    name: "Sentry",
    description: "Revisa errores, incidencias y su contexto para depurar más rápido.",
    category: "desarrollo",
    kind: "mcp-oauth",
    url: "https://mcp.sentry.dev/mcp",
    homepage: "https://sentry.io",
  },
  {
    id: "vercel",
    name: "Vercel",
    description: "Consulta proyectos, despliegues y registros.",
    category: "desarrollo",
    kind: "mcp-oauth",
    url: "https://mcp.vercel.com",
    homepage: "https://vercel.com",
    defaultConfirm: "always",
  },
  {
    id: "netlify",
    name: "Netlify",
    description: "Consulta y gestiona sitios y despliegues.",
    category: "desarrollo",
    kind: "mcp-oauth",
    url: "https://netlify-mcp.netlify.app/mcp",
    homepage: "https://www.netlify.com",
    defaultConfirm: "always",
  },
  {
    id: "supabase",
    name: "Supabase",
    description: "Consulta y administra proyectos, tablas y bases de datos.",
    category: "desarrollo",
    kind: "mcp-oauth",
    url: "https://mcp.supabase.com/mcp",
    homepage: "https://supabase.com",
    defaultConfirm: "always",
  },
  {
    id: "neon",
    name: "Neon",
    description: "Consulta y administra proyectos y bases de datos Postgres.",
    category: "desarrollo",
    kind: "mcp-oauth",
    url: "https://mcp.neon.tech/mcp",
    homepage: "https://neon.com",
    defaultConfirm: "always",
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    description: "Consulta y administra DNS, Workers y la configuración de tu cuenta.",
    category: "desarrollo",
    kind: "mcp-oauth",
    url: "https://mcp.cloudflare.com/mcp",
    homepage: "https://www.cloudflare.com",
    defaultConfirm: "always",
  },
  {
    id: "posthog",
    name: "PostHog",
    description: "Consulta analítica de producto, eventos y experimentos.",
    category: "datos",
    kind: "mcp-oauth",
    url: "https://mcp.posthog.com/mcp",
    homepage: "https://posthog.com",
  },
  {
    id: "mixpanel",
    name: "Mixpanel",
    description: "Consulta métricas, embudos y retención.",
    category: "datos",
    kind: "mcp-oauth",
    url: "https://mcp.mixpanel.com/mcp",
    homepage: "https://mixpanel.com",
  },
  {
    id: "ahrefs",
    name: "Ahrefs",
    description: "Consulta datos de SEO: backlinks, palabras clave y tráfico.",
    category: "datos",
    kind: "mcp-oauth",
    url: "https://api.ahrefs.com/mcp/mcp",
    homepage: "https://ahrefs.com",
  },
  {
    id: "semrush",
    name: "Semrush",
    description: "Consulta datos de SEO y de la competencia.",
    category: "datos",
    kind: "mcp-oauth",
    url: "https://mcp.semrush.com/v1/mcp",
    homepage: "https://www.semrush.com",
  },
  {
    id: "fireflies",
    name: "Fireflies",
    description: "Busca en las transcripciones y resúmenes de tus reuniones.",
    category: "reuniones",
    kind: "mcp-oauth",
    url: "https://api.fireflies.ai/mcp",
    homepage: "https://fireflies.ai",
  },
  {
    id: "granola",
    name: "Granola",
    description: "Consulta las notas de tus reuniones.",
    category: "reuniones",
    kind: "mcp-oauth",
    url: "https://mcp.granola.ai/mcp",
    homepage: "https://www.granola.ai",
  },
  {
    id: "intercom",
    name: "Intercom",
    description: "Consulta conversaciones y contactos de atención al cliente.",
    category: "soporte",
    kind: "mcp-oauth",
    url: "https://mcp.intercom.com/mcp",
    homepage: "https://www.intercom.com",
  },
  {
    id: "mercado-pago",
    name: "Mercado Pago",
    description: "Consulta pagos, cobros y movimientos de tu cuenta.",
    category: "finanzas",
    kind: "mcp-oauth",
    url: "https://mcp.mercadopago.com/mcp",
    homepage: "https://www.mercadopago.com",
    defaultConfirm: "always",
  },
  {
    id: "stripe",
    name: "Stripe",
    description: "Consulta pagos, clientes y suscripciones.",
    category: "finanzas",
    kind: "mcp-oauth",
    url: "https://mcp.stripe.com",
    homepage: "https://stripe.com",
    defaultConfirm: "always",
  },
  {
    id: "paypal",
    name: "PayPal",
    description: "Consulta transacciones, facturas y pagos.",
    category: "finanzas",
    kind: "mcp-oauth",
    url: "https://mcp.paypal.com/mcp",
    homepage: "https://www.paypal.com",
    defaultConfirm: "always",
  },
  {
    id: "zapier",
    name: "Zapier",
    description: "Ejecuta acciones en miles de aplicaciones con tus automatizaciones.",
    category: "automatizacion",
    kind: "mcp-oauth",
    url: "https://mcp.zapier.com/api/mcp/mcp",
    homepage: "https://zapier.com",
  },
  {
    id: "google-gmail",
    name: "Gmail",
    description: "Lee, busca y redacta correos. Usa la conexión de Google de Hive.",
    category: "google",
    kind: "nativo",
    googleService: "gmail",
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    description: "Consulta tu agenda y crea eventos. Usa la conexión de Google de Hive.",
    category: "google",
    kind: "nativo",
    googleService: "calendar",
  },
  {
    id: "google-drive",
    name: "Google Drive",
    description: "Busca y lee archivos de tu Drive. Usa la conexión de Google de Hive.",
    category: "google",
    kind: "nativo",
    googleService: "drive",
  },
];

export function getConnector(id: string): ConnectorDef | undefined {
  return CONNECTORS.find((c) => c.id === id);
}

/** Id del servidor MCP que respalda un conector (coincide con el id del catálogo). */
export function mcpServerIdFor(connectorId: string): string {
  return connectorId;
}
