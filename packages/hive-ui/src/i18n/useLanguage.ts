import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import i18n, { LANGUAGE_STORAGE_KEY, normalizeLanguage, storedLanguage, type Language } from "@/i18n";
import { useUserStore } from "@/stores/userStore";

/** Idioma activo y la función para cambiarlo (se guarda aquí y en el perfil). */
export function useLanguage() {
  const { i18n: instance } = useTranslation();
  const saveUser = useUserStore((s) => s.saveUser);
  const language: Language = normalizeLanguage(instance.language) ?? "es";

  const setLanguage = useCallback(
    async (next: Language) => {
      try {
        localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
      } catch {
        /* sin almacenamiento: el cambio vale para esta sesión */
      }
      await i18n.changeLanguage(next);
      // El perfil lo leen el backend y los agentes para responder en ese idioma.
      try {
        await saveUser({ language: next });
      } catch {
        /* sin perfil todavía (asistente inicial): se guarda al terminarlo */
      }
    },
    [saveUser],
  );

  return { language, setLanguage };
}

/**
 * Si el usuario nunca eligió idioma en esta máquina, adopta el de su perfil.
 * Una elección explícita (localStorage) siempre gana.
 */
export function useSyncLanguageWithProfile() {
  const profileLanguage = useUserStore((s) => s.currentUser?.language);
  useEffect(() => {
    if (storedLanguage()) return;
    const fromProfile = normalizeLanguage(profileLanguage);
    if (fromProfile && fromProfile !== normalizeLanguage(i18n.language)) {
      void i18n.changeLanguage(fromProfile);
    }
  }, [profileLanguage]);
}
