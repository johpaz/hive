import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Comprueba que cada t("clave") escrita literalmente en el código exista en el
 * diccionario de su espacio de nombres. Sin esto, una clave mal escrita se vería
 * en pantalla como el texto «login.submit» sin que nada falle.
 * Las claves dinámicas (t(`panels.${id}.title`)) no se pueden verificar aquí.
 */
const SRC = join(__dirname, "..");
const LOCALES = join(__dirname, "locales", "es");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "i18n" || name === "test" || name === "node_modules") continue;
      walk(p, out);
    } else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

function lookup(dict: unknown, key: string): boolean {
  let cur: any = dict;
  for (const part of key.split(".")) {
    if (cur == null || typeof cur !== "object") return false;
    cur = cur[part];
  }
  return cur !== undefined;
}

describe("claves de traducción usadas en el código", () => {
  const dicts: Record<string, unknown> = {};
  for (const f of readdirSync(LOCALES)) {
    dicts[f.replace(/\.json$/, "")] = JSON.parse(readFileSync(join(LOCALES, f), "utf8"));
  }

  it("todas existen en español", () => {
    const missing: string[] = [];
    for (const file of walk(SRC)) {
      const src = readFileSync(file, "utf8");
      const nsMatches = [...src.matchAll(/useTranslation\(\s*"([\w-]+)"\s*\)/g)];
      if (nsMatches.length === 0) continue;
      const ns = nsMatches[0][1];
      if (nsMatches.some((m) => m[1] !== ns)) continue; // varios espacios en un archivo: se revisa a mano
      for (const m of src.matchAll(/(?<![\w.$])t\(\s*"([\w.-]+)"/g)) {
        const key = m[1];
        const found =
          lookup(dicts[ns], key) || lookup(dicts[ns], `${key}_one`) || lookup(dicts[ns], `${key}_other`);
        if (!found) missing.push(`${relative(SRC, file)} → ${ns}:${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
