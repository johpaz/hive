import { useTranslation } from "react-i18next";
import { useEffect } from "react";
import { swal } from "@/lib/swal";
import { ConnectorCard } from "@/modules/connectors/ConnectorCard";
import { useConnectorsStore, type Connector } from "@/stores/connectorsStore";

// El orden de este objeto es el orden en pantalla: no depende del orden del catálogo.
// Los nombres visibles de cada categoría están en «categories» de connectors.json.
const CATEGORY_ORDER = [
  "productividad", "diseno", "desarrollo", "datos", "reuniones", "soporte", "finanzas", "automatizacion", "google",
];
const ERROR_CODES = ["denied", "invalid_state", "exchange_failed", "expired", "failed"];

function groupByCategory(connectors: Connector[]): Array<[string, Connector[]]> {
  const groups = new Map<string, Connector[]>();
  for (const c of connectors) groups.set(c.category, [...(groups.get(c.category) ?? []), c]);
  const rank = (c: string) => { const i = CATEGORY_ORDER.indexOf(c); return i < 0 ? CATEGORY_ORDER.length : i; };
  return [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b));
}

export function ConnectorsPage() {
  const { t } = useTranslation("connectors");
  const { connectors, isLoading, error, busyId, fetchConnectors, connect, cancelConnect, disconnect, setConfirmMode } =
    useConnectorsStore();

  const errorText = (code: string) => t(`errors.${ERROR_CODES.includes(code) ? code : "failed"}`);

  useEffect(() => {
    void fetchConnectors();
    // En el navegador el callback vuelve aquí con el resultado en la URL.
    const params = new URLSearchParams(window.location.search);
    const err = params.get("connector_error");
    if (err) void swal.fire({ icon: "error", title: t("title"), text: errorText(err) });
    else if (params.get("connector") === "ok") {
      void swal.fire({ icon: "success", title: t("connected.title"), text: t("connected.body"), timer: 2500, showConfirmButton: false });
    }
    if (err || params.get("connector")) {
      params.delete("connector_error");
      params.delete("connector");
      params.delete("id");
      const qs = params.toString();
      window.history.replaceState({}, "", window.location.pathname + (qs ? `?${qs}` : ""));
    }
  }, [fetchConnectors, t]);

  async function handleConnect(id: string) {
    const code = await connect(id);
    if (code) void swal.fire({ icon: "error", title: t("title"), text: errorText(code) });
  }

  async function handleDisconnect(id: string) {
    const c = connectors.find((x) => x.id === id);
    const ok = await swal.fire({
      icon: "warning", title: t("disconnect.title", { name: c?.name ?? t("disconnect.fallbackName") }), showCancelButton: true,
      text: t("disconnect.body"),
      confirmButtonText: t("disconnect.confirm"), cancelButtonText: t("disconnect.cancel"),
    });
    if (ok.isConfirmed) await disconnect(id);
  }

  return (
    <div className="space-y-6 mt-6 sm:mt-10">
      <div>
        <div className="flex items-center gap-3 mb-2">
          <div className="hive-page-header__dot" />
          <span className="hive-page-header__label">{t("eyebrow")}</span>
        </div>
        <h2 className="hive-title-page">{t("title")}<span className="hive-title-page__accent">.</span></h2>
        <p className="mt-2 max-w-2xl text-sm text-white/50">
          {t("subtitle")}
        </p>
      </div>

      {error && <p className="text-sm text-amber-300" role="alert">{error}</p>}
      {isLoading && connectors.length === 0 && <p className="text-sm text-white/40">{t("loading")}</p>}

      {groupByCategory(connectors).map(([category, items]) => (
        <section key={category} aria-label={t(`categories.${category}`, { defaultValue: category })} className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-white/40">
            {t(`categories.${category}`, { defaultValue: category })}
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
