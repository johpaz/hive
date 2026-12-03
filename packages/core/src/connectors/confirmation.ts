/**
 * Aprobación de acciones de conectores. Mismo patrón que las tools de Google
 * (`needsConfirmation`): la acción no corre hasta que el coordinador confirma con el usuario y
 * repite la llamada con `confirmed: true`.
 *
 * - "always": toda tool del conector pide confirmación.
 * - "writes" (por defecto): solo las que no se declaran de solo lectura. Si el servidor no
 *   declara `readOnlyHint`, la tool se trata como de escritura: ante la duda, se confirma.
 * - "never": sin confirmación.
 */
import { CONFIRMED_PARAM, needsConfirmation } from "../tools/google/shared.ts";
import type { ConfirmMode } from "./service.ts";

export interface ToolAnnotationsLike {
  readOnlyHint?: boolean;
}

export function requiresConfirmation(mode: ConfirmMode, annotations?: ToolAnnotationsLike): boolean {
  if (mode === "never") return false;
  if (mode === "always") return true;
  return annotations?.readOnlyHint !== true;
}

/** Añade `confirmed` al schema de la tool para que el modelo pueda repetir la llamada ya aprobada. */
export function withConfirmedParam(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = { ...((schema.properties as Record<string, unknown> | undefined) ?? {}) };
  if (!("confirmed" in properties)) properties.confirmed = CONFIRMED_PARAM;
  return { ...schema, type: schema.type ?? "object", properties };
}

/**
 * Devuelve el aviso de confirmación pendiente, o `null` si la tool puede ejecutarse (y los
 * parámetros limpios, sin `confirmed`, que el servidor remoto no conoce).
 */
export function gateConnectorCall(
  connectorName: string,
  toolName: string,
  params: Record<string, unknown>,
  mode: ConfirmMode,
  annotations?: ToolAnnotationsLike,
): { pending: ReturnType<typeof needsConfirmation> } | { params: Record<string, unknown> } {
  const { confirmed: _confirmed, ...clean } = params;
  if (!requiresConfirmation(mode, annotations)) return { params: clean };
  const pending = needsConfirmation(params, { conector: connectorName, herramienta: toolName, parametros: clean });
  return pending ? { pending } : { params: clean };
}
