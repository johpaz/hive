import { useTranslation } from "react-i18next";
import { RunsPanel } from "@/modules/runs/RunsPanel";

export function RunsPage() {
  const { t } = useTranslation("runs");
  return (
    <div className="mt-10 space-y-4">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">{t("title")}</h2>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <RunsPanel />
    </div>
  );
}
