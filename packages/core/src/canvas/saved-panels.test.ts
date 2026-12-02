import { beforeAll, describe, expect, it } from "bun:test"

// Antes de cargar nada que abra la BD: instancia efímera, nunca ~/.hive.
process.env.HIVE_DB_PATH = ":memory:"

const components = [
  { id: "root", component: "Column", children: ["name"] },
  { id: "name", component: "TextField", label: "Nombre" },
]

describe("saved-panels", () => {
  let store: typeof import("./saved-panels")

  beforeAll(async () => {
    const { ensureHiveDb } = await import("../storage/bootstrap")
    await ensureHiveDb()
    store = await import("./saved-panels")
  })

  it("guarda, lista y conserva lo que el usuario escribió", async () => {
    const saved = await store.savePanel("u1", {
      surfaceId: "form",
      components,
      dataModel: { name: "Ana" },
      theme: { agentDisplayName: "Bee" },
    })
    expect(saved.title).toBe("Bee")
    const list = await store.listSavedPanels("u1")
    expect(list).toHaveLength(1)
    expect(list[0]!.data_model).toEqual({ name: "Ana" })
  })

  it("misma superficie con otro contenido crea un guardado nuevo, no pisa el anterior", async () => {
    await store.savePanel("u2", { surfaceId: "main", components, dataModel: { name: "A" } })
    await store.savePanel("u2", { surfaceId: "main", components: [...components, { id: "x", component: "Text", text: "otro" }] })
    expect(await store.listSavedPanels("u2")).toHaveLength(2)
  })

  it("con id actualiza ese guardado", async () => {
    const [first] = await store.listSavedPanels("u2")
    await store.savePanel("u2", { id: first!.id, surfaceId: "main", components, dataModel: { name: "B" } })
    const list = await store.listSavedPanels("u2")
    expect(list).toHaveLength(2)
    expect(list.find((p) => p.id === first!.id)!.data_model).toEqual({ name: "B" })
  })

  it("rechaza un panel sin componentes", async () => {
    await expect(store.savePanel("u3", { surfaceId: "x", components: [] })).rejects.toThrow()
  })

  it("no deja ver ni borrar paneles de otro usuario", async () => {
    const [mine] = await store.listSavedPanels("u1")
    expect(await store.deleteSavedPanel("otro", mine!.id)).toBe(false)
    expect(await store.restoreSavedPanel("otro", mine!.id)).toBeNull()
    expect(await store.deleteSavedPanel("u1", mine!.id)).toBe(true)
    expect(await store.listSavedPanels("u1")).toHaveLength(0)
  })

  it("restaurar reemite la superficie en la caché del gateway", async () => {
    const { canvasManager } = await import("./canvas-manager")
    const p = await store.savePanel("u4", { surfaceId: "r", components, dataModel: { name: "Z" } })
    await store.restoreSavedPanel("u4", p.id)
    const info = canvasManager.getA2UISurfaces("canvas:u4")
    expect(info.map((s) => s.surfaceId)).toContain("r")
    expect(canvasManager.getCachedComponents("canvas:u4", "r")).toHaveLength(2)
  })
})
