import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Check, FolderOpen, Layers, Save, Trash2 } from "lucide-react";
import { useCanvasStore } from "@/stores/canvasStore";
import { A2UIRenderer } from "./A2UIRenderer";
import type { A2UIActionMessage, A2UISurface } from "@/types/a2ui";
import { apiClient } from "@/lib/api";

interface SavedPanel {
  id: string;
  title: string;
  surface_id: string;
  updated_at: number;
  components: unknown[];
}

/** Huella del contenido: el agente reutiliza el surfaceId, así que el id no identifica el panel. */
const signature = (components: unknown[]) => JSON.stringify(components);

/** Primer texto legible del panel (el título que ve el usuario). */
function deriveTitle(surface: A2UISurface): string | undefined {
  for (const c of surface.components) {
    const text = (c as { text?: unknown }).text;
    if (typeof text === "string" && text.trim()) return text.trim().replace(/^\W+/u, "").slice(0, 80);
  }
  return surface.theme?.agentDisplayName;
}

export function A2UISurfacePanel() {
  const { t } = useTranslation("common");
  const a2uiSurfaces = useCanvasStore((s) => s.a2uiSurfaces);
  const sendA2UIAction = useCanvasStore((s) => s.sendA2UIAction);
  const deleteA2UISurface = useCanvasStore((s) => s.deleteA2UISurface);
  const [deletingSurfaceId, setDeletingSurfaceId] = useState<string | null>(null);

  const [savingSurfaceId, setSavingSurfaceId] = useState<string | null>(null);
  const [savedPanels, setSavedPanels] = useState<SavedPanel[]>([]);
  const [showSaved, setShowSaved] = useState(false);
  // Lo que el usuario ha escrito en los campos, por superficie: el store no lo tiene.
  const localModels = useRef(new Map<string, Record<string, unknown>>());
  const handleLocalDataModel = useCallback((surfaceId: string, model: Record<string, unknown>) => {
    localModels.current.set(surfaceId, model);
  }, []);

  const loadSaved = useCallback(async () => {
    try {
      const res = await apiClient<{ panels: SavedPanel[] }>("/api/a2ui/saved");
      setSavedPanels(res.panels ?? []);
    } catch {
      // Sin lista guardada el panel sigue funcionando.
    }
  }, []);

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  const savedMatch = (surface: A2UISurface) =>
    savedPanels.find((p) => signature(p.components) === signature(surface.components));

  const handleSaveSurface = async (surface: A2UISurface) => {
    setSavingSurfaceId(surface.surfaceId);
    try {
      await apiClient("/api/a2ui/saved", {
        method: "POST",
        body: {
          id: savedMatch(surface)?.id,
          title: savedMatch(surface) ? undefined : deriveTitle(surface),
          surfaceId: surface.surfaceId,
          catalogId: surface.catalogId,
          theme: surface.theme ?? null,
          rootId: surface.rootId ?? null,
          components: surface.components,
          dataModel: { ...surface.dataModel, ...(localModels.current.get(surface.surfaceId) ?? {}) },
        },
        showError: true,
      });
      await loadSaved();
    } catch {
      // apiClient already presents the server error to the user.
    } finally {
      setSavingSurfaceId(null);
    }
  };

  const handleRestorePanel = async (id: string) => {
    try {
      await apiClient(`/api/a2ui/saved/${encodeURIComponent(id)}/restore`, { method: "POST", showError: true });
      setShowSaved(false);
    } catch {
      // apiClient already presents the server error to the user.
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      await apiClient(`/api/a2ui/saved/${encodeURIComponent(id)}`, { method: "DELETE", showError: true });
      await loadSaved();
    } catch {
      // apiClient already presents the server error to the user.
    }
  };

  const handleA2UIAction = useCallback((action: A2UIActionMessage) => {
    sendA2UIAction(action);
  }, [sendA2UIAction]);

  const handleDeleteSurface = async (surfaceId: string) => {
    setDeletingSurfaceId(surfaceId);
    try {
      await apiClient(`/api/a2ui/surfaces/${encodeURIComponent(surfaceId)}`, {
        method: "DELETE",
        showError: true,
      });
      deleteA2UISurface(surfaceId);
    } catch {
      // apiClient already presents the server error to the user.
    } finally {
      setDeletingSurfaceId(null);
    }
  };

  const surfacesList = Array.from(a2uiSurfaces.values());
  const isEmpty = surfacesList.length === 0;

  return (
    <div className="flex flex-1 flex-col overflow-hidden"
      style={{
        backgroundImage: "radial-gradient(circle, rgba(59,130,246,0.03) 1px, transparent 1px)",
        backgroundSize: "40px 40px",
      }}
    >
      {isEmpty ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-white/20">
          <Layers className="h-10 w-10 opacity-30" />
          <p className="text-sm">Sin paneles interactivos activos</p>
          <p className="text-xs text-white/15">{t("panel.resultsAndFormsCreated")}</p>
        </div>
      ) : (
        <ScrollArea className="flex-1 p-6">
          {surfacesList.length > 0 && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {surfacesList.map((surface) => (
                <div
                  key={surface.surfaceId}
                  className="rounded-xl border border-blue-500/20 bg-[rgba(255,255,255,0.02)] backdrop-blur-sm p-4"
                  style={surface.theme?.primaryColor
                    ? { borderColor: `${surface.theme.primaryColor}33` }
                    : undefined}
                >
                  <div className="flex items-center justify-between gap-3 mb-3 pb-3 border-b border-white/5">
                    {surface.theme?.agentDisplayName ? (
                      <div className="flex items-center gap-2">
                      {surface.theme.iconUrl && (
                        <img src={surface.theme.iconUrl} alt="" className="w-5 h-5 rounded-full" />
                      )}
                      <span className="text-xs font-semibold uppercase tracking-wider"
                        style={{ color: surface.theme.primaryColor ?? "#93c5fd" }}>
                        {surface.theme.agentDisplayName}
                      </span>
                      </div>
                    ) : <span className="font-mono text-[10px] text-white/40">{surface.surfaceId}</span>}
                    <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title={savedMatch(surface) ? "Actualizar panel guardado" : "Guardar panel"}
                      aria-label="Guardar panel"
                      disabled={savingSurfaceId === surface.surfaceId}
                      onClick={() => handleSaveSurface(surface)}
                      className="flex items-center gap-1.5 rounded-md border border-blue-400/30 bg-blue-500/10 px-2.5 py-1 text-[11px] font-medium text-blue-300 transition hover:bg-blue-500/20 disabled:opacity-40"
                    >
                      {savedMatch(surface)
                        ? <Check className="h-3.5 w-3.5 text-emerald-400" />
                        : <Save className="h-3.5 w-3.5" />}
                      {savingSurfaceId === surface.surfaceId
                        ? "Guardando…"
                        : savedMatch(surface) ? "Actualizar" : "Guardar"}
                    </button>
                    <button
                      type="button"
                      title={`Eliminar superficie ${surface.surfaceId}`}
                      aria-label={`Eliminar superficie ${surface.surfaceId}`}
                      disabled={deletingSurfaceId === surface.surfaceId}
                      onClick={() => handleDeleteSurface(surface.surfaceId)}
                      className="rounded-md p-1.5 text-white/25 transition hover:bg-red-500/10 hover:text-red-300 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                    </div>
                  </div>
                  <A2UIRenderer surface={surface} onAction={handleA2UIAction} onLocalDataModel={handleLocalDataModel} />
                </div>
              ))}
            </div>
          )}

        </ScrollArea>
      )}

      {showSaved && (
        <div className="max-h-56 overflow-y-auto border-t border-white/5 bg-white/[0.03] px-6 py-3">
          {savedPanels.length === 0 ? (
            <p className="text-xs text-white/30">{t("panel.youHaveNotSaved")}</p>
          ) : (
            <ul className="space-y-1.5">
              {savedPanels.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 rounded-md border border-white/5 px-3 py-1.5">
                  <div className="min-w-0">
                    <p className="truncate text-xs text-white/70">{p.title}</p>
                    <p className="text-[10px] text-white/30">{new Date(p.updated_at).toLocaleString()}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleRestorePanel(p.id)}
                      className="rounded-md px-2 py-1 text-[11px] text-blue-300 transition hover:bg-blue-500/10"
                    >
                      Abrir
                    </button>
                    <button
                      type="button"
                      title={t("panel.deleteSavedPanel")}
                      aria-label={t("panel.deleteSavedPanel")}
                      onClick={() => handleDeleteSaved(p.id)}
                      className="rounded-md p-1.5 text-white/25 transition hover:bg-red-500/10 hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex items-center justify-between border-t border-white/5 bg-white/[0.02] px-6 py-2.5">
        <div className="flex items-center gap-2">
          <Layers className="h-3 w-3 text-blue-400/50" />
          <span className="hive-mono">
            {surfacesList.length > 0
              ? `${surfacesList.length} superficie${surfacesList.length > 1 ? "s" : ""} A2UI activa${surfacesList.length > 1 ? "s" : ""}`
              : t("panel.interactivePanelNoSurfaces")}
          </span>
        </div>
        <button
          type="button"
          onClick={() => { setShowSaved((v) => !v); void loadSaved(); }}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-white/50 transition hover:bg-white/5 hover:text-white/80"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Guardados{savedPanels.length > 0 ? ` (${savedPanels.length})` : ""}
        </button>
      </div>
    </div>
  );
}
