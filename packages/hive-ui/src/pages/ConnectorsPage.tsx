import { useEffect } from "react";
import { swal } from "@/lib/swal";
import { ConnectorCard } from "@/modules/connectors/ConnectorCard";
import { useConnectorsStore, type Connector } from "@/stores/connectorsStore";

// El orden de este objeto es el orden en pantalla: no depende del orden del catálogo.
const CATEGORY_LABEL: Record<string, string> = {
  productividad: "Productividad",
  diseno: "Diseño y contenido",
  desarrollo: "Desarrollo e infraestructura",
  datos: "Datos y marketing",
  reuniones: "Reuniones",
  soporte: "Atención al cliente",
  finanzas: "Pagos y finanzas",
  automatizacion: "Automatización",
  google: "Google",
};
const CATEGORY_ORDER = Object.keys(CATEGORY_LABEL);

const ERRORS: Record<string, string> = {
  denied: "Cancelaste la autorización.",
  invalid_state: "La solicitud caducó. Inténtalo de nuevo.",
  exchange_failed: "El servicio rechazó la autorización. Inténtalo de nuevo.",
  expired: "La solicitud caducó. Inténtalo de nuevo.",
  failed: "No se pudo conectar. Inténtalo de nuevo.",
};

function groupByCategory(connectors: Connector[]): Array<[string, Connector[]]> {
  const groups = new Map<string, Connector[]>();
  for (const c of connectors) groups.set(c.category, [...(groups.get(c.category) ?? []), c]);
  const rank = (c: string) => { const i = CATEGORY_ORDER.indexOf(c); return i < 0 ? CATEGORY_ORDER.length : i; };
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b));
}

export function ConnectorsPage() {
  const { connectors, isLoading, error, busyId, fetchConnectors, connect, cancelConnect, disconnect, setConfirmMode } =
    useConnectorsStore();

  useEffect(() => {
    void fetchConnectors();
    // En el navegador el callback vuelve aquí con el resultado en la URL.
    const params = new URLSearchParams(window.location.search);
    const err = params.get("connector_error");
    if (err) void swal.fire({ icon: "error", title: "Conectores", text: ERRORS[err] ?? ERRORS.failed });
    else if (params.get("connector") === "ok") {
      void swal.fire({ icon: "success", title: "Conector conectado", text: "Ya está disponible para tus agentes.", timer: 2500, showConfirmButton: false });
    }
    if (err || params.get("connector")) {
      params.delete("connector_error");
      params.delete("connector");
      params.delete("id");
      const qs = params.toString();
      window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
  }, [fetchConnectors]);

  async function handleConnect(id: string) {
    const code = await connect(id);
    if (code) void swal.fire({ icon: "error", title: "Conectores", text: ERRORS[code] ?? ERRORS.failed });
  }

  async function handleDisconnect(id: string) {
    const c = connectors.find((x) => x.id === id);
    const ok = await swal.fire({
      icon: "warning", title: `¿Desconectar ${c?.name ?? "el conector"}?`, showCancelButton: true,
      text: "Tus agentes dejarán de usar este servicio y se borrará la autorización guardada.",
      confirmButtonText: "Desconectar", cancelButtonText: "Cancelar",
    });
    if (ok.isConfirmed) await disconnect(id);
  }

  return (
    <div className="space-y-6 mt-6 sm:mt-10">
      <div>
        <div className="flex items-center gap-3 mb-2">
          <div className="hive-page-header__dot" />
          <span className="hive-page-header__label">INTEGRACIONES</span>
        </div>
        <h2 className="hive-title-page">Conectores<span className="hive-title-page__accent">.</span></h2>
        <p className="mt-2 max-w-2xl text-sm text-white/50">
          Conecta tus servicios para que Bee pueda consultarlos y trabajar con ellos. Las acciones que
          modifican algo piden tu confirmación antes de ejecutarse.
        </p>
      </div>

      {error && <p className="text-sm text-amber-300" role="alert">{error}</p>}
      {isLoading && connectors.length === 0 && <p className="text-sm text-white/40">Cargando conectores…</p>}

      {groupByCategory(connectors).map(([category, items]) => (
        <section key={category} aria-label={CATEGORY_LABEL[category] ?? category} className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white/40">
            {CATEGORY_LABEL[category] ?? category}
          </h3>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.map((c) => (
              <ConnectorCard
                key={c.id}
                connector={c}
                busy={busyId === c.id}
                locked={busyId !== null}
                onConnect={handleConnect}
                onCancel={cancelConnect}
                onDisconnect={handleDisconnect}
                onConfirmMode={setConfirmMode}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
