import { useTranslation } from "react-i18next";
import { useProviders } from "@/hooks/useProviders";
import { useProviderUsage } from "@/hooks/useProviderUsage";
import { ProviderCard } from "./ProviderCard";

interface ProviderListProps {
  /** Abre la guía, montada en la página para no repetirla en cada tarjeta. */
  onOpenGuide?: () => void;
}

export function ProviderList({ onOpenGuide }: ProviderListProps) {
  const { t } = useTranslation("providers");
  const { providers, updateProvider } = useProviders();
  // Un solo fetch de consumo para toda la grilla, en vez de uno por tarjeta.
  const usageByProvider = useProviderUsage();

  const generalProviders = providers.filter(provider => provider.id !== "kitten");
  const activeCount = generalProviders.filter(provider => provider.active).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="hive-title-section">{t("list.title")}</h3>
        <span className="hive-tag hive-tag--provider">{activeCount} activos / {generalProviders.length} total</span>
      </div>

      {/* Mobile-first: 1 col → 2 col (sm) → 3 col (xl) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
        {generalProviders.map((provider) => (
          <ProviderCard
            key={provider.id}
            provider={provider}
            updateProvider={updateProvider}
            usage={usageByProvider?.[provider.id]}
            onOpenGuide={onOpenGuide}
          />
        ))}
        {generalProviders.length === 0 && (
          <div className="hive-empty-state col-span-full">
            {t("list.empty")}
          </div>
        )}
      </div>
    </div>
  );
}
