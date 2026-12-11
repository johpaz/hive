import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import {
  ArrowUpCircle,
  CheckCircle2,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { apiClient } from "@/lib/api";

interface VersionInfo {
  current: string;
  latest?: string;
  status: "up-to-date" | "update-available" | "checking" | "error";
  error?: string;
  installationType?: "docker" | "binary" | "npm" | "bun";
}

const INSTALLATION_LABELS: Record<string, string> = {
  docker: "Docker",
  npm: "npm",
  bun: "Bun",
};

/**
 * Solo informa: muestra la versión instalada y avisa si hay una nueva.
 * No instala nada; la actualización se hace fuera de la app.
 */
export function UpdateChecker() {
  const { t } = useTranslation("dashboard");
  const { data: versionInfo } = useQuery<VersionInfo>({
    queryKey: ["version-check"],
    queryFn: () => apiClient<VersionInfo>("/api/version"),
    refetchInterval: 300000, // 5 minutos
    retry: 2,
  });

  const getStatusBadge = () => {
    if (!versionInfo) return null;

    switch (versionInfo.status) {
      case "up-to-date":
        return (
          <Badge variant="outline" className="flex items-center gap-1 bg-green-500/10 text-green-400 border-green-500/20">
            <CheckCircle2 className="h-3 w-3" />
            {t("update.upToDate")}
          </Badge>
        );
      case "update-available":
        return (
          <Badge className="flex items-center gap-1 bg-blue-500 text-white border-blue-400 hover:bg-blue-600">
            <ArrowUpCircle className="h-3 w-3" />
            {t("update.available", { version: versionInfo.latest })}
          </Badge>
        );
      case "checking":
        return (
          <Badge variant="outline" className="flex items-center gap-1">
            <Loader2 className="h-3 w-3 animate-spin" />
            {t("update.checking")}
          </Badge>
        );
      case "error":
        return (
          <Badge variant="destructive" className="flex items-center gap-1">
            <AlertTriangle className="h-3 w-3" />
            {t("update.error")}
          </Badge>
        );
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <span className="hive-label mb-1">{t("update.version")}</span>
      <div className="flex items-center gap-2">
        {getStatusBadge()}
        {versionInfo && (
          <span className="text-xs text-white/40 font-mono">
            v{versionInfo.current} · {versionInfo.installationType === "binary" ? t("update.binary") : INSTALLATION_LABELS[versionInfo.installationType ?? ""] ?? t("update.unknown")}
          </span>
        )}
      </div>
    </div>
  );
}
