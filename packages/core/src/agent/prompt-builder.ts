/**
 * Prompt Builder — Construye el system prompt con la jerarquía constitucional.
 *
 * Orden de ensamblaje:
 * 1. ÉTICA (capa constitucional, siempre completa, inmutable)
 * 2. IDENTIDAD DEL AGENTE (de la tabla agents)
 * 3. HIVE ECOSYSTEM (system prompt directo para el coordinador)
 * 4. IDENTIDAD DEL USUARIO (de la tabla users)
 *
 * El Context Compiler agrega después:
 * - Playbook rules (ACE)
 * - Scratchpad notes
 * - Skills activos
 */

import { col } from "../storage/hive"
import type { EthicsDoc, AgentDoc, UserDoc } from "../storage/collections"
import { logger } from "../utils/logger"
import { formatContext } from "../utils/toon"
import { resolveUserId } from "../storage/onboarding"

const log = logger.child("prompt-builder")

export interface BuildSystemPromptOpts {
  agentId: string
  userId: string
}

/**
 * Construye el system prompt completo para un agente.
 *
 * Jerarquía:
 * 1. Ética (siempre completa, no se filtra, no se comprime)
 * 2. Identidad del agente (role, description, system_prompt)
 * 3. Hive Ecosystem (ya incluido en agents.system_prompt desde onboarding.ts)
 * 4. Identidad del usuario (nombre, preferencias, contexto)
 */
export async function buildSystemPrompt(opts: BuildSystemPromptOpts): Promise<string> {
  const { agentId, userId } = opts

  // ──────────────────────────────────────────────────────────────────────────
  // 1. ÉTICA — Capa constitucional (siempre completa)
  // ──────────────────────────────────────────────────────────────────────────
  const ethicsCol = await col<EthicsDoc>("ethics")
  const ethicsRules = (await ethicsCol.scan({}))
    .map(e => e.doc)
    .filter(r => r.enabled && r.active)
    .sort((a, b) => (b.is_default ? 1 : 0) - (a.is_default ? 1 : 0) || a.id.localeCompare(b.id))

  let ethicsSection = ""
  if (ethicsRules.length > 0) {
    const ethicsContent = ethicsRules.map((rule: any) => {
      return `## ${rule.name}\n${rule.content}`
    }).join("\n\n")

    ethicsSection = `# ÉTICA Y REGLAS CONSTITUCIONALES\n\n${ethicsContent}\n\n`
    log.info(`[prompt-builder] Loaded ${ethicsRules.length} ethics rules`)
  } else {
    // Ética por defecto si no hay reglas configuradas
    ethicsSection = `# ÉTICA Y REGLAS CONSTITUCIONALES\n\n` +
      `- Sé útil, inofensivo y honesto\n` +
      `- No generes contenido dañino, ilegal o peligroso\n` +
      `- Respeta la privacidad y seguridad del usuario\n` +
      `- Si no sabes algo, admítelo\n\n`
  }

  // ──────────────────────────────────────────────────────────────────────────
  // 2. IDENTIDAD DEL AGENTE
  // ──────────────────────────────────────────────────────────────────────────
  const agentsCol = await col<AgentDoc>("agents")
  const agentEntry = await agentsCol.get(agentId)
  const agent = agentEntry?.doc

  if (!agent) {
    throw new Error(`Agent not found: ${agentId}`)
  }

  let agentSection = `# IDENTIDAD DEL AGENTE\n\n`
  agentSection += `**Nombre**: ${agent.name}\n`
  agentSection += `**Rol**: ${agent.role}\n`

  if (agent.description) {
    agentSection += `**Descripción**: ${agent.description}\n`
  }

  if (agent.tone) {
    agentSection += `**Tono**: ${agent.tone}\n`
  }

  agentSection += `**Iteraciones máximas**: ${agent.max_iterations}\n\n`

  // Workspace configuration
  const workspacePath = agent.workspace || null
  if (workspacePath) {
    agentSection += `# WORKSPACE — ESPACIO DE TRABAJO EXCLUSIVO\n\n`
    agentSection += `**Tu directorio de trabajo es**: \`${workspacePath}\`\n\n`
    agentSection += `## REGLAS OBLIGATORIAS (no negociables)\n\n`
    agentSection += `1. **TODAS** tus operaciones de archivos y comandos ocurren DENTRO de \`${workspacePath}\`. Sin excepciones.\n`
    agentSection += `2. Cuando el sistema te pida listar archivos, explorar, leer o escribir — hazlo SIEMPRE dentro de \`${workspacePath}\`.\n`
    agentSection += `3. Nunca uses \`ls\`, \`find\`, \`cat\` u otras herramientas apuntando a directorios del sistema (\`/\`, \`~\`, \`/home\`, \`/etc\`, etc.).\n`
    agentSection += `4. Cuando uses \`cli_exec\`, el directorio de trabajo ya es \`${workspacePath}\` por defecto — NO necesitas especificar \`cwd\`.\n`
    agentSection += `5. Para rutas relativas, son relativas a \`${workspacePath}\` — no al directorio del proceso.\n`
    agentSection += `6. Si el usuario pide explorar "el proyecto" o "los archivos", asume que se refiere a \`${workspacePath}\`.\n`
    agentSection += `7. Las tools de filesystem (\`fs_read\`, \`fs_write\`, \`fs_list\`, etc.) ya tienen tu workspace configurado — úsalas directamente con rutas relativas.\n\n`
    agentSection += `> IMPORTANTE: Cualquier intento de acceder fuera de \`${workspacePath}\` será bloqueado automáticamente por el sistema.\n\n`
    agentSection += `## CONSULTAS EN MCP, para llamar datos puedes buscar las tools por get o list recors\n\n`

  }

  // System prompt específico del agente (su "personalidad" especializada)
  if (agent.system_prompt) {
    agentSection += `## System Prompt\n\n${agent.system_prompt}\n\n`
  }


  // ──────────────────────────────────────────────────────────────────────────
  // 3. IDENTIDAD DEL USUARIO
  // ──────────────────────────────────────────────────────────────────────────
  const usersCol = await col<UserDoc>("users")
  const userEntry = await usersCol.get(userId)
  const user = userEntry?.doc

  let userSection = `# IDENTIDAD DEL USUARIO\n\n`

  if (user) {
    const userData: Record<string, string | null> = {}

    if (user.name) userData.Nombre = user.name
    if (agent.role === "coordinator" && user.email) userData.CorreoPropio = user.email
    if (user.language) userData.Idioma = user.language
    if (user.timezone) userData.ZonaHoraria = user.timezone
    if (user.occupation) userData.Ocupación = user.occupation
    if (user.notes) userData.Notes = user.notes

    // Usar TOON para comprimir datos del usuario
    if (Object.keys(userData).length > 0) {
      userSection += formatContext(userData) + "\n\n"
      if (agent.role === "coordinator" && user.email) {
        userSection += `Cuando el usuario diga "envíame", "mándame" o "a mi correo" sin indicar otro destinatario, usa CorreoPropio. Para terceras personas, resuelve su dirección por separado.\n\n`
      }
    } else {
      userSection += `Usuario ID: ${userId}\n\n`
    }
  } else {
    userSection += `Usuario ID: ${userId}\n\n`
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Ensamblar secciones en orden
  // ──────────────────────────────────────────────────────────────────────────
  // Capacidad de imágenes: solo se anuncia si hay un modelo generador elegido,
  // para no prometer algo que la herramienta no puede cumplir.
  let capabilitiesSection = ""
  if (agent.role === "coordinator") {
    try {
      const { getImageModelId } = await import("../multimodal/image-generation")
      if (await getImageModelId()) {
        capabilitiesSection = `# CAPACIDADES\n\n` +
          `Sí puedes crear imágenes nuevas (ilustraciones, logos, pósters, arte). La herramienta \`image_generate\` no está en tu lista inicial: ` +
          `descúbrela con \`search_knowledge\` (por ejemplo "generar imagen") y úsala enseguida. ` +
          `La imagen se muestra sola al usuario en el chat y en Telegram. No puedes editar imágenes existentes. ` +
          `Nunca respondas que no puedes generar imágenes sin haber buscado antes la herramienta.\n\n`
      }
    } catch { /* sin modelo de imagen: no se anuncia */ }
    // Estudio de video: solo se anuncia con la API key de Gemini (misma condición que activa al Director de video).
    try {
      const { isVideoStudioEnabled } = await import("../video/studio")
      if (await isVideoStudioEnabled()) {
        capabilitiesSection += `# ESTUDIO DE VIDEO\n\n` +
          `Puedes hacer reels y videos cortos: delega en el agente \`video_director_agent\` (guion, escenas, personajes con Nano Banana y clips con Gemini). ` +
          `El proyecto aparece en la pestaña «Estudio de video» de la web; producir cuesta dinero y SOLO lo aprueba el usuario allí: ` +
          `nunca digas que ya se produjo sin que el Director lo confirme, y recuérdale al usuario que debe aprobar el costo.\n\n`
      }
    } catch { /* sin estudio de video: no se anuncia */ }
    // Conectores (Notion, Linear…): sus tools no están en la lista inicial, se descubren buscando.
    // Solo se anuncian los que están conectados, para no prometer acceso que no existe.
    try {
      const { listConnectedConnectorNames } = await import("../connectors/service")
      const connectors = await listConnectedConnectorNames()
      if (connectors.length > 0) {
        capabilitiesSection += `# CONECTORES\n\n` +
          `El usuario conectó estos servicios externos: ${connectors.join(", ")}. ` +
          `Sus herramientas no están en tu lista inicial: descúbrelas con \`search_knowledge\` (type="mcp") y úsalas enseguida. ` +
          `Nunca respondas que no tienes acceso a uno de ellos sin haber buscado antes la herramienta. ` +
          `Si una herramienta responde \`needs_confirmation\`, muéstrale el resumen al usuario y repite la llamada con \`confirmed=true\` solo cuando lo apruebe.\n\n`
      }
    } catch { /* sin conectores: no se anuncia */ }
  }

  const systemPrompt = `${ethicsSection}${agentSection}${userSection}${capabilitiesSection}`.trim()

  log.info(`[prompt-builder] Built system prompt for agent=${agent.name} role=${agent.role}`)

  return systemPrompt
}

/**
 * Versión simplificada para cuando solo se necesita el agentId
 * (usa userId por defecto de env o threadId)
 */
export async function buildSystemPromptWithProjects(opts: {
  agentId: string
  userId?: string
}): Promise<string> {
  const userId = opts.userId || (await resolveUserId({})) || "default"
  return buildSystemPrompt({ agentId: opts.agentId, userId })
}
