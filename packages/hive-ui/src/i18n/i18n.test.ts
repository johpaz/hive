import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeLanguage } from "@/i18n";

const dir = join(__dirname, "locales");

function flatten(obj: unknown, prefix = ""): string[] {
  if (obj === null || typeof obj !== "object") return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) =>
    flatten(v, prefix ? `${prefix}.${k}` : k),
  );
}
const load = (lng: string, ns: string) =>
  JSON.parse(readFileSync(join(dir, lng, `${ns}.json`), "utf8"));

describe("traducciones", () => {
  const namespaces = readdirSync(join(dir, "es")).map((f) => f.replace(/\.json$/, ""));

  it("inglés y español tienen los mismos archivos", () => {
    expect(readdirSync(join(dir, "en")).sort()).toEqual(readdirSync(join(dir, "es")).sort());
  });

  it.each(namespaces)("«%s» tiene las mismas claves en es y en", (ns) => {
    expect(flatten(load("en", ns)).sort()).toEqual(flatten(load("es", ns)).sort());
  });

  it.each(namespaces)("«%s» no deja textos vacíos", (ns) => {
    for (const lng of ["es", "en"]) {
      const values = JSON.stringify(load(lng, ns));
      expect(values).not.toMatch(/:\s*""/);
    }
  });
});

describe("normalizeLanguage", () => {
  it("reconoce variantes regionales y nombres", () => {
    expect(normalizeLanguage("en-US")).toBe("en");
    expect(normalizeLanguage("es_CO")).toBe("es");
    expect(normalizeLanguage("Spanish")).toBe("es");
    expect(normalizeLanguage("English")).toBe("en");
  });
  it("devuelve null para lo desconocido o vacío", () => {
    expect(normalizeLanguage("fr-FR")).toBeNull();
    expect(normalizeLanguage("")).toBeNull();
    expect(normalizeLanguage(undefined)).toBeNull();
  });
});
