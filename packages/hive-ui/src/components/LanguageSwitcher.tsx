import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/i18n/useLanguage";
import { SUPPORTED_LANGUAGES } from "@/i18n";

/** Selector de idioma de la interfaz (español / inglés). */
export function LanguageSwitcher() {
  const { t } = useTranslation("settings");
  const { language, setLanguage } = useLanguage();

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Languages className="h-4 w-4 text-blue-400" />
        <h3 className="text-sm font-semibold">{t("language.title")}</h3>
      </div>
      <p className="text-xs text-muted-foreground">{t("language.description")}</p>
      <div className="flex gap-2" role="radiogroup" aria-label={t("language.title")}>
        {SUPPORTED_LANGUAGES.map((code) => (
          <Button
            key={code}
            type="button"
            role="radio"
            aria-checked={language === code}
            variant={language === code ? "default" : "outline"}
            size="sm"
            onClick={() => void setLanguage(code)}
          >
            {t(`language.names.${code}`)}
          </Button>
        ))}
      </div>
    </div>
  );
}
