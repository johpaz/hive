import i18n from "@/i18n";
import { create } from "zustand";
import { apiClient } from "../lib/api";
import {
  ConnectorFlowCancelled, ConnectorFlowError, connectConnectorFlow,
} from "../lib/connectors-external";

export type ConnectorStatus = "disconnected" | "connected" | "needs_auth" | "error";
export type ConfirmMode = "always" | "writes" | "never";

export interface ConnectorTool {
  name: string;
  description: string;
  readOnly: boolean;
}

export interface Connector {
  id: string;
  name: string;
  description: string;
  category: string;
  kind: "mcp-oauth" | "nativo";
  status: ConnectorStatus;
  error?: string;
  toolsCount: number;
  tools: ConnectorTool[];
  confirmMode: ConfirmMode;
  homepage?: string;
  googleService?: string;
  available?: boolean;
}

interface ConnectorsState {
  connectors: Connector[];
  isLoading: boolean;
  error: string | null;
  /** Conector con una operación en curso (conectar o desconectar). */
  busyId: string | null;
  controller: AbortController | null;

  fetchConnectors: () => Promise<void>;
  /** Devuelve un código de error legible, o null si salió bien o el usuario canceló. */
  connect: (id: string) => Promise<string | null>;
  cancelConnect: () => void;
  disconnect: (id: string) => Promise<void>;
  setConfirmMode: (id: string, mode: ConfirmMode) => Promise<void>;
}

export const useConnectorsStore = create<ConnectorsState>((set, get) => ({
  connectors: [],
  isLoading: false,
  error: null,
  busyId: null,
  controller: null,

  fetchConnectors: async () => {
    set({ isLoading: true, error: null });
    try {
      const { connectors } = await apiClient<{ connectors: Connector[] }>("/api/connectors", { showError: false });
      set({ connectors, isLoading: false });
    } catch (err) {
      set({ isLoading: false, error: (err as Error).message || i18n.t("msgs:connectors.couldNotLoadThe") });
    }
  },

  connect: async (id) => {
    const controller = new AbortController();
    set({ busyId: id, controller });
    try {
      await connectConnectorFlow(id, controller.signal);
      await get().fetchConnectors();
      return null;
    } catch (err) {
      if (err instanceof ConnectorFlowCancelled) return null;
      await get().fetchConnectors();
      return err instanceof ConnectorFlowError ? err.code : "failed";
    } finally {
      set({ busyId: null, controller: null });
    }
  },

  cancelConnect: () => get().controller?.abort(),

  disconnect: async (id) => {
    set({ busyId: id });
    try {
      await apiClient(`/api/connectors/${encodeURIComponent(id)}/disconnect`, { method: "POST" });
      await get().fetchConnectors();
    } finally {
      set({ busyId: null });
    }
  },

  setConfirmMode: async (id, mode) => {
    // Optimista: el selector responde al instante y se revierte si el gateway lo rechaza.
    const previous = get().connectors;
    set({ connectors: previous.map((c) => (c.id === id ? { ...c, confirmMode: mode } : c)) });
    try {
      await apiClient(`/api/connectors/${encodeURIComponent(id)}/confirm`, {
        method: "PUT", body: { mode }, showError: false,
      });
    } catch {
      set({ connectors: previous });
    }
  },
}));
