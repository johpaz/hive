import { useState } from "react";
import { Check, ChevronDown, ChevronRight, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";
import type { ConfirmMode, Connector } from "@/stores/connectorsStore";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CONNECTOR_ICONS } from "./connector-icons";

const STATUS_LABEL: Record<Connector["status"], string> = {
  connected: "Conectado",
  needs_auth: "Requiere autorización",
  error: "Error",
  disconnected: "Sin conectar",
};

const CONFIRM_LABEL: Record<ConfirmMode, string> = {
  writes: "Confirmar solo acciones que modifican",
  always: "Confirmar todas las acciones",
  never: "No pedir confirmación",
};

interface Props {
  connector: Connector;
  /** true mientras se conecta o desconecta este conector. */
  busy: boolean;
  /** Otro conector está en curso: este no puede iniciar un flujo a la vez. */
  locked: boolean;
  onConnect: (id: string) => void;
  onCancel: () => void;
  onDisconnect: (id: string) => void;
  onConfirmMode: (id: string, mode: ConfirmMode) => void;
}

export function ConnectorCard({ connector, busy, locked, onConnect, onCancel, onDisconnect, onConfirmMode }: Props) {
  const [showTools, setShowTools] = useState(false);
  const native = connector.kind === "nativo";
  const connected = connector.status === "connected";
  const needsAuth = connector.status === "needs_auth";

  return (
    <div className="hive-card" data-testid={`connector-${connector.id}`}>
      <div className="hive-card-body space-y-3">
        <div className="flex items-start gap-3">
          {/* Fondo claro: los logos de marca (Notion es negro) deben verse también en el tema oscuro. */}
          <div
            aria-hidden
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white p-1.5 text-lg font-black text-neutral-900"
          >
            {CONNECTOR_ICONS[connector.id] ? (
              <img src={CONNECTOR_ICONS[connector.id]} alt="" className="h-full w-full object-contain" data-testid={`icon-${connector.id}`} />
            ) : (
              connector.name.charAt(0)
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-white">{connector.name}</h3>
              <span
                className={
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide " +
                  (connected ? "bg-emerald-500/15 text-emerald-300"
                    : needsAuth || connector.status === "error" ? "bg-amber-500/15 text-amber-300"
                    : "bg-white/5 text-white/40")
                }
              >
                {connected && <Check className="h-3 w-3" />}
                {STATUS_LABEL[connector.status]}
              </span>
            </div>
            <p className="mt-1 text-xs text-white/50">{connector.description}</p>
            {connector.status === "error" && connector.error && (
              <p className="mt-1 text-xs text-amber-300/80">{connector.error}</p>
            )}
          </div>
        </div>

        {connected && !native && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setShowTools((v) => !v)}
              className="flex items-center gap-1 text-xs text-white/60 hover:text-white"
              aria-expanded={showTools}
            >
              {showTools ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              {connector.toolsCount} {connector.toolsCount === 1 ? "herramienta" : "herramientas"}
            </button>
            {showTools && (
              <ul className="max-h-40 space-y-1 overflow-auto rounded-md bg-black/20 p-2 text-xs">
                {connector.tools.map((t) => (
                  <li key={t.name} className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-white/80">{t.name}</span>
                    <span className="shrink-0 text-[10px] text-white/40">{t.readOnly ? "solo lectura" : "modifica"}</span>
                  </li>
                ))}
              </ul>
            )}
            <label className="flex items-center gap-2 text-xs text-white/60">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="sr-only">Confirmación de acciones</span>
              <Select value={connector.confirmMode} onValueChange={(m) => onConfirmMode(connector.id, m as ConfirmMode)}>
                <SelectTrigger aria-label="Confirmación de acciones" className="h-8 w-full border-white/10 bg-white/5 px-2 text-xs text-white">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CONFIRM_LABEL) as ConfirmMode[]).map((m) => (
                    <SelectItem key={m} value={m} className="text-xs">{CONFIRM_LABEL[m]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {native ? (
            connector.available === false ? (
              <span className="text-xs text-white/40">Google no está configurado en este servidor.</span>
            ) : (
              <Link to="/settings/perfil" className="hive-btn hive-btn--ghost">
                {connected ? "Administrar en Perfil" : "Conectar en Perfil"}
                <ExternalLink className="ml-1 h-3.5 w-3.5" />
              </Link>
            )
          ) : busy ? (
            <>
              <span className="inline-flex items-center gap-2 text-xs text-white/60" role="status">
                <Loader2 className="h-4 w-4 animate-spin" />
                {connected ? "Procesando…" : "Esperando la autorización…"}
              </span>
              {!connected && (
                <button type="button" className="hive-btn hive-btn--ghost" onClick={onCancel}>Cancelar</button>
              )}
            </>
          ) : connected ? (
            <button type="button" className="hive-btn hive-btn--ghost" onClick={() => onDisconnect(connector.id)}>
              Desconectar
            </button>
          ) : (
            <button
              type="button"
              className="hive-btn hive-btn--primary"
              disabled={locked}
              onClick={() => onConnect(connector.id)}
            >
              {needsAuth ? "Reconectar" : "Conectar"}
            </button>
          )}
          {connector.homepage && (
            <a href={connector.homepage} target="_blank" rel="noreferrer noopener" className="text-xs text-white/40 hover:text-white/70">
              Más información
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
