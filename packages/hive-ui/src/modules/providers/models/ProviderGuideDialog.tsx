import { useMemo, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import type { Model, Provider } from "@/types";
import { getModelPrice, isFree } from "@/lib/model-pricing";

/**
 * Manuales de la pantalla de providers.
 *
 * El contenido explicativo es texto redactado, pero todo dato concreto —qué
 * providers son gratuitos, cuáles están configurados— se deriva de la BD, no de
 * una lista escrita a mano que se desactualiza como pasó con el catálogo NVIDIA.
 */

interface ProviderGuideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  providers: Provider[];
  models: Model[];
  /** Manual a mostrar al abrir. */
  initialGuide?: GuideId;
}

type GuideId = "configurar" | "gratuitos" | "agregar" | "ollama" | "modelscope" | "costos";

// Títulos y descripciones en providers.json → «guide.index».
const GUIDES: { id: GuideId }[] = [
  { id: "configurar" },
  { id: "gratuitos" },
  { id: "agregar" },
  { id: "ollama" },
  { id: "modelscope" },
  { id: "costos" },
];

const P = "text-[12px] leading-relaxed text-white/55";
const H = "text-[11px] font-black uppercase tracking-widest text-white/70 mt-4 mb-1.5 first:mt-0";
const CODE = "font-mono text-[11px] bg-white/5 border border-white/10 rounded px-1 py-0.5 text-white/70";

export function ProviderGuideDialog({ open, onOpenChange, providers, models, initialGuide }: ProviderGuideDialogProps) {
  const { t } = useTranslation("providers");
  const [guide, setGuide] = useState<GuideId>(initialGuide ?? "configurar");
  /** Párrafo con marcas <code>, <b> y <em> definidas en providers.json. */
  const Tr = ({ k }: { k: string }) => (
    <Trans
      t={t}
      i18nKey={`providerGuide.${k}`}
      components={{ code: <span className={CODE} />, b: <b className="text-white/70" />, em: <em /> }}
    />
  );

  /** Providers cuyos modelos de catálogo están todos a precio 0 — salido de la BD. */
  const freeProviders = useMemo(() => {
    const byProvider = new Map<string, Model[]>();
    for (const m of models) {
      const pid = m.providerId || m.provider_id;
      if (!pid) continue;
      if (!byProvider.has(pid)) byProvider.set(pid, []);
      byProvider.get(pid)!.push(m);
    }
    return [...byProvider.entries()]
      .filter(([, list]) => {
        const prices = list.map(getModelPrice).filter((p): p is NonNullable<typeof p> => p !== null);
        return prices.length > 0 && prices.every(isFree);
      })
      .map(([pid]) => providers.find((p) => p.id === pid)?.name || pid)
      .sort();
  }, [models, providers]);

  const configuredCount = providers.filter((p) => p.has_api_key).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-xl border border-white/10 p-0 overflow-hidden w-[calc(100vw-2rem)] max-w-3xl bg-[#09090b]">
        <div className="p-5 border-b border-white/5 bg-white/5 relative overflow-hidden">
          <div className="absolute -top-10 -right-10 h-32 w-32 bg-blue-600/10 rounded-full blur-[80px] pointer-events-none" />
          <DialogTitle className="text-lg font-black text-white uppercase tracking-tighter">{t("providerGuide.title")}</DialogTitle>
          <DialogDescription className="text-xs text-white/40 font-medium mt-0.5">
            {t("providerGuide.summary", { providers: providers.length, configured: configuredCount, models: models.length })}
          </DialogDescription>
        </div>

        <div className="flex flex-col sm:flex-row max-h-[65vh]">
          {/* Índice */}
          <nav className="sm:w-56 shrink-0 border-b sm:border-b-0 sm:border-r border-white/5 p-2 flex sm:flex-col gap-1 overflow-x-auto">
            {GUIDES.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGuide(g.id)}
                className={`text-left rounded-md px-2.5 py-2 transition-colors shrink-0 ${
                  guide === g.id ? 'bg-blue-500/10 border border-blue-500/25' : 'border border-transparent hover:bg-white/5'
                }`}
              >
                <span className={`block text-[11px] font-bold ${guide === g.id ? 'text-blue-300' : 'text-white/70'}`}>
                  {t(`providerGuide.index.${g.id}.title`)}
                </span>
                <span className="block text-[10px] text-white/30 mt-0.5 whitespace-nowrap sm:whitespace-normal">{t(`providerGuide.index.${g.id}.blurb`)}</span>
              </button>
            ))}
          </nav>

          {/* Contenido */}
          <div className="flex-1 p-5 overflow-y-auto hive-scroll">
            {guide === "configurar" && (
              <div>
                <h4 className={H}>{t("providerGuide.c1")}</h4>
                <p className={P}><Tr k="c1p" /></p>
                <h4 className={H}>{t("providerGuide.c2")}</h4>
                <p className={P}><Tr k="c2p" /></p>
                <h4 className={H}>{t("providerGuide.c3")}</h4>
                <p className={P}><Tr k="c3p" /></p>
                <h4 className={H}>{t("providerGuide.c4")}</h4>
                <p className={P}><Tr k="c4p" /></p>
              </div>
            )}

            {guide === "gratuitos" && (
              <div>
                <h4 className={H}>{t("providerGuide.g1")}</h4>
                {freeProviders.length > 0 ? (
                  <>
                    <p className={P}>{t("providerGuide.g1free")}</p>
                    <ul className="mt-2 space-y-1">
                      {freeProviders.map((name) => (
                        <li key={name} className="flex items-center gap-2 text-[12px] text-emerald-400/80">
                          <span className="h-1 w-1 rounded-full bg-emerald-400/60" />{name}
                        </li>
                      ))}
                    </ul>
                    <p className={`${P} mt-3`}>{t("providerGuide.g1note")}</p>
                  </>
                ) : (
                  <p className={P}>{t("providerGuide.g1none")}</p>
                )}
                <h4 className={H}>{t("providerGuide.g2")}</h4>
                <p className={P}><Tr k="g2p" /></p>
              </div>
            )}

            {guide === "agregar" && (
              <div>
                <h4 className={H}>{t("providerGuide.a1")}</h4>
                <p className={P}><Tr k="a1p" /></p>
                <p className={`${P} mt-2`}><Tr k="a1q" /></p>
                <h4 className={H}>{t("providerGuide.a2")}</h4>
                <p className={P}><Tr k="a2p" /></p>
                <ul className={`${P} mt-2 space-y-1.5 list-disc pl-4`}>
                  <li><Tr k="a2l1" /></li>
                  <li><Tr k="a2l2" /></li>
                  <li><Tr k="a2l3" /></li>
                  <li><Tr k="a2l4" /></li>
                  <li><Tr k="a2l5" /></li>
                </ul>
                <p className={`${P} mt-3`}><Tr k="a2n" /></p>
              </div>
            )}

            {guide === "ollama" && (
              <div>
                <h4 className={H}>{t("providerGuide.o1")}</h4>
                <p className={P}><Tr k="o1p" /></p>
                <h4 className={H}>{t("providerGuide.o2")}</h4>
                <p className={P}><Tr k="o2p" /></p>
                <h4 className={H}>{t("providerGuide.o3")}</h4>
                <p className={P}><Tr k="o3p" /></p>
                <h4 className={H}>{t("providerGuide.o4")}</h4>
                <p className={P}><Tr k="o4p" /></p>
              </div>
            )}

            {guide === "modelscope" && (
              <div>
                <h4 className={H}>{t("providerGuide.m1")}</h4>
                <p className={P}><Tr k="m1p" /></p>
                <p className={`${P} mt-2`}><Tr k="m1q" /></p>
                <h4 className={H}>{t("providerGuide.m2")}</h4>
                <p className={P}><Tr k="m2p" /></p>
                <h4 className={H}>{t("providerGuide.m3")}</h4>
                <p className={P}><Tr k="m3p" /></p>
                <h4 className={H}>{t("providerGuide.m4")}</h4>
                <p className={P}><Tr k="m4p" /></p>
              </div>
            )}

            {guide === "costos" && (
              <div>
                <h4 className={H}>{t("providerGuide.k1")}</h4>
                <p className={P}><Tr k="k1p" /></p>
                <h4 className={H}>{t("providerGuide.k2")}</h4>
                <p className={P}><Tr k="k2p" /></p>
                <h4 className={H}>{t("providerGuide.k3")}</h4>
                <p className={P}><Tr k="k3p" /></p>
                <h4 className={H}>{t("providerGuide.k4")}</h4>
                <p className={P}><Tr k="k4p" /></p>
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-white/5 flex justify-end">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-8 px-3.5 rounded-md bg-white/5 border border-white/10 text-white/60 text-[10px] font-black uppercase tracking-widest hover:bg-white/10 transition-colors"
          >
            {t("providerGuide.close")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
