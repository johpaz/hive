/**
 * Paneles guardados — persistencia de las superficies A2UI.
 *
 * Las superficies viven solo en memoria (cliente y caché del gateway). Aquí se
 * guarda una foto en HiveDB para que sobreviva al cierre de la app o al reinicio.
 */

import { col, nextId } from "../storage/hive"
import type { SavedPanelDoc } from "../storage/collections"
import { canvasManager } from "./canvas-manager"

const TITLE_MAX = 120

export interface SavePanelInput {
  /** Si viene, actualiza ese guardado; si no, se crea uno nuevo. */
  id?: string
  surfaceId: string
  catalogId?: string
  theme?: Record<string, unknown> | null
  rootId?: string | null
  components: unknown[]
  dataModel?: Record<string, unknown>
  title?: string
}

async function panelsCol() {
  return col<SavedPanelDoc>("savedPanels")
}

function defaultTitle(input: SavePanelInput): string {
  const agent = input.theme?.agentDisplayName
  const base = typeof agent === "string" && agent.trim() ? agent.trim() : input.surfaceId
  return base
}

export async function listSavedPanels(userId: string): Promise<SavedPanelDoc[]> {
  const c = await panelsCol()
  const rows = await c.findBy("user_id", userId)
  return rows.map((r) => r.doc).sort((a, b) => b.updated_at - a.updated_at)
}

/**
 * Guarda la superficie. Cada guardado es independiente: el agente reutiliza el mismo
 * `surfaceId` para componentes distintos, así que el id de la superficie no identifica
 * el guardado. Solo se actualiza uno existente si el cliente pasa su `id`.
 */
export async function savePanel(userId: string, input: SavePanelInput): Promise<SavedPanelDoc> {
  if (!input.surfaceId) throw new Error("surfaceId requerido")
  if (!Array.isArray(input.components) || input.components.length === 0) {
    throw new Error("El panel no tiene componentes que guardar")
  }
  const c = await panelsCol()
  const now = Date.now()
  let existing: SavedPanelDoc | undefined
  if (input.id) {
    existing = (await c.get(input.id))?.doc
    if (!existing || existing.user_id !== userId) throw new Error("Panel guardado no encontrado")
  }
  const title = (input.title?.trim() || existing?.title || defaultTitle(input)).slice(0, TITLE_MAX)
  const doc: SavedPanelDoc = {
    id: existing?.id ?? `panel-${await nextId("savedPanels")}`,
    user_id: userId,
    title,
    surface_id: input.surfaceId,
    catalog_id: input.catalogId ?? "basic",
    theme: input.theme ?? null,
    root_id: input.rootId ?? null,
    components: input.components,
    data_model: input.dataModel ?? {},
    created_at: existing?.created_at ?? now,
    updated_at: now,
  }
  await c.put(doc.id, doc)
  return doc
}

export async function deleteSavedPanel(userId: string, id: string): Promise<boolean> {
  const c = await panelsCol()
  const existing = await c.get(id)
  if (!existing || existing.doc.user_id !== userId) return false
  await c.delete(id)
  return true
}

/**
 * Vuelve a emitir la superficie por el mismo camino que usa el agente, de modo que
 * se rehidratan a la vez la caché del gateway y todas las ventanas conectadas.
 * Si ya hay una superficie con ese id en pantalla se reemplaza.
 */
export async function restoreSavedPanel(userId: string, id: string): Promise<SavedPanelDoc | null> {
  const c = await panelsCol()
  const existing = await c.get(id)
  if (!existing || existing.doc.user_id !== userId) return null
  const panel = existing.doc
  const sessionId = `canvas:${userId}`

  // No pisar lo que haya en pantalla: si el id está ocupado, se abre con uno propio.
  const taken = canvasManager.getA2UISurfaces(sessionId).some((s) => s.surfaceId === panel.surface_id)
  const surfaceId = taken ? `${panel.surface_id}-${panel.id}` : panel.surface_id
  if (canvasManager.getA2UISurfaces(sessionId).some((s) => s.surfaceId === surfaceId)) {
    await canvasManager.sendA2UIMessage(sessionId, "a2ui:deleteSurface", { surfaceId })
  }
  await canvasManager.sendA2UIMessage(sessionId, "a2ui:createSurface", {
    surfaceId,
    catalogId: panel.catalog_id,
    theme: panel.theme ?? {},
    sendDataModel: false,
  })
  await canvasManager.sendA2UIMessage(sessionId, "a2ui:updateComponents", {
    surfaceId,
    components: panel.components,
  })
  if (Object.keys(panel.data_model).length > 0) {
    await canvasManager.sendA2UIMessage(sessionId, "a2ui:updateDataModel", {
      surfaceId,
      path: "/",
      value: panel.data_model,
    })
  }
  return panel
}
