/** Parseo de skills en formato SKILL.md (frontmatter YAML simple + cuerpo markdown). */

export interface ParsedSkill {
  name: string;
  body: string;
  tools: string;
  triggers: string;
  category: string;
  version: number;
}

export const SKILL_TEMPLATE = `---
name: mi_skill
description: "Qué hace esta skill, en una línea."
version: 1.0.0
category: general
tools: [tool.uno, tool.dos]
triggers:
  - "frase que activa la skill"
  - "otra frase de activación"
---

# Mi skill

Instrucciones detalladas para el agente: cuándo usarla, pasos a seguir,
formato de salida esperado y ejemplos.
`;

const unquote = (s: string) => s.trim().replace(/^["']|["']$/g, "");

function parseList(raw: string | string[] | undefined): string {
  if (raw === undefined) return "";
  if (Array.isArray(raw)) return raw.map(unquote).filter(Boolean).join(", ");
  const t = raw.trim();
  const inner = t.startsWith("[") && t.endsWith("]") ? t.slice(1, -1) : t;
  return inner.split(",").map(unquote).filter(Boolean).join(", ");
}

export function parseSkillMarkdown(text: string, fallbackName = ""): ParsedSkill {
  const src = text.replace(/^﻿/, "").replace(/\r\n/g, "\n");
  const fields: Record<string, string | string[]> = {};
  let body = src;

  const m = src.match(/^---\n([\s\S]*?)\n---\n?/);
  if (m) {
    body = src.slice(m[0].length);
    let currentKey: string | null = null;
    for (const line of m[1].split("\n")) {
      const item = line.match(/^\s+-\s+(.*)$/);
      if (item && currentKey) {
        const cur = fields[currentKey];
        fields[currentKey] = [...(Array.isArray(cur) ? cur : []), item[1]];
        continue;
      }
      const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
      if (kv) {
        currentKey = kv[1];
        fields[currentKey] = kv[2];
      }
    }
  }

  const str = (k: string) => (typeof fields[k] === "string" ? unquote(fields[k] as string) : "");
  const version = parseFloat(str("version"));

  return {
    name: str("name") || fallbackName,
    body: body.replace(/^\n+/, "").trimEnd(),
    tools: parseList(fields.tools),
    triggers: parseList(fields.triggers),
    category: str("category"),
    version: Number.isFinite(version) ? version : 1,
  };
}
