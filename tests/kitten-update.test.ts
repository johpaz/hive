import { afterAll, beforeAll, expect, it } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

const root = await mkdtemp(join(tmpdir(), "kitten-update-"))
process.env.HIVE_TTS_ROOT = root
const platform = `${process.platform}-${process.arch}`
const base = join(root, "kitten")
const kitten = await import("../packages/core/src/gateway/tts/kitten")
const { default: pkg } = await import("../package.json")

async function fakeBundle(version: string) {
  const dir = join(base, `${version}-${platform}`)
  const py = process.platform === "win32" ? join(dir, "python", "python.exe") : join(dir, "python", "bin", "python3.12")
  await mkdir(join(dir, "model"), { recursive: true })
  await mkdir(join(py, ".."), { recursive: true })
  for (const f of ["worker.py", "model/config.json", "model/vocab.json", "model/voices_es.npz", "model/kitten_tts_2_mini_int4.onnx"])
    await writeFile(join(dir, f), f === "worker.py" ? "viejo" : "x")
  await writeFile(py, "")
  return dir
}

beforeAll(() => mkdir(base, { recursive: true }))
afterAll(() => rm(root, { recursive: true, force: true }))

it("al actualizar reutiliza la instalación anterior sin descargar", async () => {
  const old = await fakeBundle("0.0.1")
  expect(await kitten.adoptPrevious()).toBe(true)
  const current = join(base, `${pkg.version}-${platform}`)
  expect(existsSync(current)).toBe(true)
  expect(existsSync(old)).toBe(false)
  expect(await readFile(join(current, "model/kitten_tts_2_mini_int4.onnx"), "utf8")).toBe("x")
  expect(await readFile(join(current, "worker.py"), "utf8")).not.toBe("viejo")
})

it("sin instalación previa no adopta nada", async () => {
  await rm(base, { recursive: true, force: true })
  await mkdir(base, { recursive: true })
  expect(await kitten.adoptPrevious()).toBe(false)
})

it("borra las versiones viejas pero no la actual", async () => {
  const a = await fakeBundle("0.0.2")
  const b = await fakeBundle("0.0.3")
  const current = await fakeBundle(pkg.version)
  await kitten.pruneOldVersions()
  expect(existsSync(a) || existsSync(b)).toBe(false)
  expect(existsSync(current)).toBe(true)
})

it("con varias instalaciones previas adopta la más nueva", async () => {
  await rm(base, { recursive: true, force: true })
  await mkdir(base, { recursive: true })
  const viejo = await fakeBundle("0.0.9")
  const nuevo = await fakeBundle("0.0.10")
  await writeFile(join(nuevo, "model/config.json"), "nuevo")
  expect(await kitten.adoptPrevious()).toBe(true)
  const current = join(base, `${pkg.version}-${platform}`)
  expect(await readFile(join(current, "model/config.json"), "utf8")).toBe("nuevo")
  expect(existsSync(nuevo)).toBe(false)
  expect(existsSync(viejo)).toBe(true)
})
