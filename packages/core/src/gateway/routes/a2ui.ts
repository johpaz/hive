import { canvasManager } from "../../canvas/canvas-manager.ts";
import { resolveUserId } from "../../storage/onboarding.ts";
import {
  deleteSavedPanel,
  listSavedPanels,
  restoreSavedPanel,
  savePanel,
  type SavePanelInput,
} from "../../canvas/saved-panels.ts";

/**
 * Returns the durable-in-process A2UI surfaces for the authenticated user.
 * The client should use these IDs for cleanup instead of guessing a surface
 * name such as "main" or "saludo".
 */
export async function handleGetA2UISurfaces(
  req: Request,
  addCorsHeaders: (response: Response, request: Request) => Response,
): Promise<Response> {
  const userId = await resolveUserId({});
  if (!userId) {
    return addCorsHeaders(Response.json({ surfaces: [], sessionId: null }), req);
  }

  const sessionId = `canvas:${userId}`;
  return addCorsHeaders(Response.json({
    sessionId,
    surfaces: canvasManager.getA2UISurfaces(sessionId),
  }), req);
}

export async function handleDeleteA2UISurface(
  req: Request,
  addCorsHeaders: (response: Response, request: Request) => Response,
): Promise<Response> {
  const userId = await resolveUserId({});
  const surfaceId = decodeURIComponent(new URL(req.url).pathname.split("/").pop() ?? "");
  if (!userId || !surfaceId) {
    return addCorsHeaders(Response.json({ success: false, error: "surfaceId required" }, { status: 400 }), req);
  }

  const sessionId = `canvas:${userId}`;
  const known = canvasManager.getA2UISurfaces(sessionId).some((surface) => surface.surfaceId === surfaceId);
  if (!known) {
    return addCorsHeaders(Response.json({ success: false, error: "Surface not found", surfaceId }, { status: 404 }), req);
  }

  await canvasManager.sendA2UIMessage(sessionId, "a2ui:deleteSurface", { surfaceId });
  return addCorsHeaders(Response.json({ success: true, sessionId, surfaceId }), req);
}

// ─── Paneles guardados ───────────────────────────────────────────────────────

type Cors = (response: Response, request: Request) => Response;

function noUser(req: Request, addCorsHeaders: Cors): Response {
  return addCorsHeaders(Response.json({ success: false, error: "Usuario no identificado" }, { status: 401 }), req);
}

export async function handleListSavedPanels(req: Request, addCorsHeaders: Cors): Promise<Response> {
  const userId = await resolveUserId({});
  if (!userId) return addCorsHeaders(Response.json({ panels: [] }), req);
  return addCorsHeaders(Response.json({ panels: await listSavedPanels(userId) }), req);
}

export async function handleSaveA2UIPanel(req: Request, addCorsHeaders: Cors): Promise<Response> {
  const userId = await resolveUserId({});
  if (!userId) return noUser(req, addCorsHeaders);
  try {
    const body = (await req.json()) as Partial<SavePanelInput>;
    const panel = await savePanel(userId, body as SavePanelInput);
    return addCorsHeaders(Response.json({ success: true, panel }), req);
  } catch (err) {
    return addCorsHeaders(Response.json({ success: false, error: (err as Error).message }, { status: 400 }), req);
  }
}

export async function handleDeleteSavedPanel(req: Request, addCorsHeaders: Cors): Promise<Response> {
  const userId = await resolveUserId({});
  if (!userId) return noUser(req, addCorsHeaders);
  const id = decodeURIComponent(new URL(req.url).pathname.split("/").pop() ?? "");
  const ok = await deleteSavedPanel(userId, id);
  return addCorsHeaders(
    ok ? Response.json({ success: true, id }) : Response.json({ success: false, error: "Panel no encontrado" }, { status: 404 }),
    req,
  );
}

export async function handleRestoreSavedPanel(req: Request, addCorsHeaders: Cors): Promise<Response> {
  const userId = await resolveUserId({});
  if (!userId) return noUser(req, addCorsHeaders);
  const parts = new URL(req.url).pathname.split("/");
  const id = decodeURIComponent(parts[parts.length - 2] ?? "");
  const panel = await restoreSavedPanel(userId, id);
  return addCorsHeaders(
    panel
      ? Response.json({ success: true, surfaceId: panel.surface_id })
      : Response.json({ success: false, error: "Panel no encontrado" }, { status: 404 }),
    req,
  );
}
