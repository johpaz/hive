import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle2, XCircle, Sparkles, Loader2 } from "lucide-react";
import { SetupLogo, SetupEyebrow, SetupBrandBar } from "@/modules/setup/SetupBrand";
import { SETUP_BRAND } from "@/modules/setup/brand";
import { useLoaderStore } from "@/stores/useLoaderStore";
import { useHiveAgentsModelLoad } from "@/hooks/useHiveAgentsModelLoad";
import { cn } from "@/lib/utils";
import { apiClient } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/gateway-url";
import { Trans, useTranslation } from "react-i18next";
import i18n, { normalizeLanguage } from "@/i18n";
import { useLanguage } from "@/i18n/useLanguage";


const PROVIDER_LOGOS: Record<string, string> = {
  gemini: "🔵", anthropic: "🟠", openai: "🟢", groq: "🔴",
  ollama: "🟣", openrouter: "🟡", deepseek: "🔷", mistral: "🔸", kimi: "🌙",
};

const PROVIDER_API_LINKS: Record<string, string> = {
  gemini: "https://aistudio.google.com/app/apikey",
  anthropic: "https://console.anthropic.com/keys",
  openai: "https://platform.openai.com/api-keys",
  groq: "https://console.groq.com/keys",
  openrouter: "https://openrouter.ai/keys",
  deepseek: "https://platform.deepseek.com/api_keys",
  mistral: "https://console.mistral.ai/api-keys",
  kimi: "https://platform.moonshot.cn/console/api-keys",
};

const CHANNELS = [
  { id: "webchat", name: "WebChat", icon: "💬", required: true },
  { id: "telegram", name: "Telegram", icon: "✈️", required: false },
  { id: "discord", name: "Discord", icon: "🎮", required: false },
  { id: "whatsapp", name: "WhatsApp", icon: "📱", required: false },
  { id: "slack", name: "Slack", icon: "💼", required: false },
];


interface WizardData {
  // Step 1
  userName: string;
  userEmail: string;
  userLanguage: string;
  userTimezone: string;
  userOccupation: string;
  userNotes: string;
  // Step 2
  agentName: string;
  agentDescription: string;
  agentTone: string;
  // Step 3
  provider: string;
  apiKey: string;
  model: string;
  apiKeyVerified: boolean;
  // Step 4
  channels: Record<string, { enabled: boolean; config?: Record<string, string> }>;
  // Step 5
  ethicsRules: Record<string, boolean>;
  customRules: Array<{ text: string; category: string }>;
}

const STORAGE_KEY = "hive_setup_wizard_data";

/** 1 usuario · 2 agente · 3 proveedor · 4 canales · 5 ética · 6 resumen */
const TOTAL_STEPS = 6;

function loadWizardData(): WizardData | null {
  try {
    const stored = sessionStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      // Merge with defaults to handle new properties added in updates
      return { ...getDefaultWizardData(), ...parsed };
    }
  } catch (e) {
    console.error("Failed to load wizard data:", e);
  }
  return null;
}

function saveWizardData(data: WizardData): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error("Failed to save wizard data:", e);
  }
}

function clearWizardData(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch (e) {
    console.error("Failed to clear wizard data:", e);
  }
}

function getDefaultWizardData(): WizardData {
  return {
    userName: "",
    userEmail: "",
    userLanguage: normalizeLanguage(i18n.language) ?? "es",
    userTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    userOccupation: "",
    userNotes: "",
    agentName: "Bee",
    agentDescription: "",
    agentTone: "friendly",
    provider: "",
    apiKey: "",
    model: "",
    apiKeyVerified: false,
    channels: {
      webchat: { enabled: true },
      telegram: { enabled: false },
      discord: { enabled: false },
      whatsapp: { enabled: false },
      slack: { enabled: false },
    },
    ethicsRules: {},
    customRules: [],
  };
}

export default function SetupPage() {
  const { t } = useTranslation("setup");
  const { setLanguage } = useLanguage();
  const navigate = useNavigate();
  const [currentStep, setCurrentStep] = useState(1);
  const [wizardData, setWizardData] = useState<WizardData>(() => {
    const loaded = loadWizardData();
    return loaded || getDefaultWizardData();
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const { showLoader, hideLoader } = useLoaderStore();
  const [verificationStatus, setVerificationStatus] = useState<"idle" | "verifying" | "success" | "error">("idle");
  const [stepError, setStepError] = useState<string | null>(null);
  const [providers, setProviders] = useState<{ id: string; name: string; models: { id: string; name: string; context_window?: number }[] }[]>([]);
  const [ollamaModels, setOllamaModels] = useState<{ id: string; name: string }[] | null>(null);
  const [ollamaDetecting, setOllamaDetecting] = useState(false);
  const [hiveagentsLoading, setHiveagentsLoading] = useState(false);
  const [hiveagentsLoadError, setHiveagentsLoadError] = useState<string | null>(null);
  const { load: loadHiveAgentsModel } = useHiveAgentsModelLoad();
  const [ethicsList, setEthicsList] = useState<{ id: string; name: string; description: string | null; content: string; isDefault: boolean; active: boolean }[]>([]);

  useEffect(() => {
    fetch(`${getApiBaseUrl()}/api/setup/providers`)
      .then(res => res.json())
      .then(data => { if (Array.isArray(data)) setProviders(data); })
      .catch(() => { });
    fetch(`${getApiBaseUrl()}/api/setup/ethics`)
      .then(res => res.json())
      .then((data: { id: string; name: string; description: string | null; content: string; isDefault: boolean; active: boolean }[]) => {
        if (Array.isArray(data)) {
          setEthicsList(data);
          // Initialize ethicsRules with all enabled by default if not already set
          setWizardData(prev => {
            if (Object.keys(prev.ethicsRules).length === 0) {
              return { ...prev, ethicsRules: Object.fromEntries(data.map(e => [e.id, true])) };
            }
            return prev;
          });
        }
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    saveWizardData(wizardData);
  }, [wizardData]);

  useEffect(() => {
    // Check if already configured
    fetch(`${getApiBaseUrl()}/api/setup/status`)
      .then(res => res.json())
      .then(data => {
        if (data.configured) {
          navigate("/ui");
        }
      })
      .catch(() => {
        // API might not exist yet, continue
      });
  }, [navigate]);

  const updateData = (updates: Partial<WizardData>) => {
    setStepError(null);
    setWizardData(prev => ({ ...prev, ...updates }));
  };

  const getStepError = (): string | null => {
    switch (currentStep) {
      case 1:
        if (!wizardData.userName.trim()) return "nameRequired";
        if (wizardData.userName.trim().length < 2) return "nameShort";
        if (!wizardData.userEmail.trim()) return "emailRequired";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(wizardData.userEmail.trim())) return "emailInvalid";
        return null;
      case 2:
        if (!wizardData.agentName.trim()) return "agentNameRequired";
        if (wizardData.agentName.trim().length < 2) return "agentNameShort";
        return null;
      case 3:
        if (!wizardData.provider) return "providerRequired";
        if (wizardData.provider !== "ollama" && !wizardData.apiKey) return "apiKeyRequired";
        if (wizardData.provider !== "ollama" && !wizardData.apiKeyVerified) return "apiKeyVerify";
        if (!wizardData.model) return "modelRequired";
        return null;
      default:
        return null;
    }
  };

  const canProceed = (): boolean => getStepError() === null;

  const handleNext = () => {
    const error = getStepError();
    if (error) { setStepError(error); return; }
    setStepError(null);
    if (currentStep < TOTAL_STEPS) setCurrentStep(prev => prev + 1);
  };

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(prev => prev - 1);
    }
  };

  const handleReset = () => {
    if (confirm(t("progress.resetConfirm"))) {
      clearWizardData();
      setWizardData(getDefaultWizardData());
      setCurrentStep(1);
    }
  };

  const verifyApiKey = async () => {
    if (!wizardData.apiKey || !wizardData.provider) return;

    setVerificationStatus("verifying");
    try {
      const result = await apiClient<{ success: boolean }>("/api/setup/verify-provider", {
        method: "POST",
        body: {
          provider: wizardData.provider,
          apiKey: wizardData.apiKey,
        },
        showLoader: t("loader.verifying"),
        showError: false
      });

      if (result.success) {
        setVerificationStatus("success");
        updateData({ apiKeyVerified: true });
      } else {
        setVerificationStatus("error");
        updateData({ apiKeyVerified: false });
      }
    } catch (error) {
      setVerificationStatus("error");
      updateData({ apiKeyVerified: false });
    }
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    try {
      const result = await apiClient<{ success: boolean; authToken?: string; error?: string }>("/api/setup/complete", {
        method: "POST",
        body: wizardData,
        showLoader: t("loader.finishing"),
        showError: true
      });

      if (result.success) {
        const authToken = result.authToken;
        if (authToken) {
          localStorage.setItem("hive-auth-token", authToken);
        }
        setSubmitSuccess(true);
        clearWizardData();
        // Server restarts after setup — poll setup/status until configured: true
        // Navigate with ?token= so App.tsx always overwrites any stale localStorage token
        const waitForRestart = async () => {
          await new Promise(r => setTimeout(r, 1500)); // wait for restart to begin
          showLoader(t("loader.starting", { name: wizardData.agentName }));
          for (let i = 0; i < 40; i++) {
            try {
              const res = await fetch(`${getApiBaseUrl()}/api/setup/status`);
              if (res.ok) {
                const { configured } = await res.json();
                if (configured) {
                  hideLoader();
                  navigate(authToken ? `/?token=${authToken}` : "/");
                  return;
                }
              }
            } catch { /* server still restarting */ }
            await new Promise(r => setTimeout(r, 1000));
          }
          hideLoader();
          navigate(authToken ? `/?token=${authToken}` : "/"); // fallback after 40s
        };
        waitForRestart();
      }
    } catch (error) {
      // Error handled by apiClient
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStep = () => {
    switch (currentStep) {
      case 1: return renderStep1();
      case 2: return renderStep2();
      case 3: return renderStep3();
      case 4: return renderStep4();
      case 5: return renderStepEthics();
      case 6: return renderStepSummary();
      default: return null;
    }
  };

  const renderStep1 = () => (
    <div className="space-y-6">
      <div className="flex flex-col items-center gap-5 text-center">
        <SetupLogo size={112} />
        <div className="space-y-3">
          <SetupEyebrow>{t("brand.eyebrow")}</SetupEyebrow>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {t("brand.welcomeTitle", { name: SETUP_BRAND.name })}
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-muted-foreground">
            {t("brand.welcomeBody")}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("user.title")}</CardTitle>
          <CardDescription>{t("user.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="userName">{t("user.nameLabel")}</Label>
            <Input
              id="userName"
              placeholder={t("user.namePlaceholder")}
              value={wizardData.userName}
              onChange={(e) => updateData({ userName: e.target.value })}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="userEmail">{t("user.emailLabel")}</Label>
            <Input
              id="userEmail"
              type="email"
              autoComplete="email"
              placeholder="tu@correo.com"
              maxLength={254}
              required
              value={wizardData.userEmail}
              onChange={(e) => updateData({ userEmail: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              {t("user.emailHint", { name: SETUP_BRAND.name })}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="userLanguage">{t("user.languageLabel")}</Label>
            <Select
              value={wizardData.userLanguage}
              onValueChange={(value) => {
                updateData({ userLanguage: value });
                // La interfaz cambia al instante cuando se elige español o inglés.
                if (value === "es" || value === "en") void setLanguage(value);
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="es">Español</SelectItem>
                <SelectItem value="en">English</SelectItem>
                <SelectItem value="pt">Português</SelectItem>
                <SelectItem value="fr">Français</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="userTimezone">{t("user.timezoneLabel")}</Label>
            <Input
              id="userTimezone"
              value={wizardData.userTimezone}
              onChange={(e) => updateData({ userTimezone: e.target.value })}
              placeholder="America/Bogota"
            />
            <p className="text-xs text-muted-foreground">
              {t("user.timezoneDetected", { tz: Intl.DateTimeFormat().resolvedOptions().timeZone })}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="userOccupation">{t("user.occupationLabel")} <span className="text-muted-foreground font-normal">{t("optional")}</span></Label>
            <Input
              id="userOccupation"
              value={wizardData.userOccupation}
              onChange={(e) => updateData({ userOccupation: e.target.value })}
              placeholder={t("user.occupationPlaceholder")}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="userNotes">{t("user.notesLabel")} <span className="text-muted-foreground font-normal">{t("optional")}</span></Label>
            <textarea
              id="userNotes"
              className="w-full min-h-[80px] p-3 border rounded-md bg-background resize-none text-sm"
              value={wizardData.userNotes}
              onChange={(e) => updateData({ userNotes: e.target.value })}
              placeholder={t("user.notesPlaceholder")}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );

  const renderStep2 = () => (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl font-bold">{t("agent.title")}</h2>
        <p className="text-muted-foreground">{t("agent.subtitle")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("agent.identity")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="agentName">{t("agent.nameLabel")}</Label>
            <Input
              id="agentName"
              value={wizardData.agentName}
              onChange={(e) => updateData({ agentName: e.target.value })}
              placeholder="Bee"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="agentDescription">{t("agent.descriptionLabel")}</Label>
            <textarea
              id="agentDescription"
              className="w-full min-h-[100px] p-3 border rounded-md bg-background resize-none"
              value={wizardData.agentDescription}
              onChange={(e) => updateData({ agentDescription: e.target.value })}
              placeholder={t("agent.descriptionPlaceholder")}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="agentTone">{t("agent.toneLabel")}</Label>
            <Select
              value={wizardData.agentTone}
              onValueChange={(value) => updateData({ agentTone: value })}
            >
              <SelectTrigger>
                <SelectValue placeholder={t("agent.tonePlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="friendly">{t("agent.tones.friendly")}</SelectItem>
                <SelectItem value="professional">{t("agent.tones.professional")}</SelectItem>
                <SelectItem value="direct">{t("agent.tones.direct")}</SelectItem>
                <SelectItem value="casual">{t("agent.tones.casual")}</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {t("agent.toneHint")}
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );

  const renderStep3 = () => (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl font-bold">{t("provider.title")}</h2>
        <p className="text-muted-foreground">{t("provider.subtitle")}</p>
      </div>

      <div className="grid gap-3">
        {providers.map((provider) => (
          <Card
            key={provider.id}
            className={cn(
              "cursor-pointer transition-all hover:shadow-md",
              wizardData.provider === provider.id && "border-amber-500 ring-2 ring-amber-500"
            )}
            onClick={() => {
              updateData({ provider: provider.id, model: "", apiKeyVerified: false });
              if (provider.id === "ollama") {
                setOllamaModels(null);
              }
            }}
          >
            <CardContent className="flex items-center gap-4 p-4">
              <span className="text-3xl">{PROVIDER_LOGOS[provider.id] ?? "🤖"}</span>
              <div className="flex-1">
                <h3 className="font-semibold">{provider.name}</h3>
                <p className="text-sm text-muted-foreground">{t("provider.modelCount", { count: provider.models.length })}</p>
              </div>
              {wizardData.provider === provider.id && (
                <CheckCircle2 className="w-5 h-5 text-amber-500" />
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {wizardData.provider && (() => {
        const selectedProvider = providers.find(p => p.id === wizardData.provider);
        // Varios catálogos ya marcan cuál es el modelo recomendado en el propio
        // nombre (HiveAgents, por ejemplo). Cuando es así, el orden del scan no
        // decide nada: etiquetar al primero recomendaría el modelo equivocado y
        // duplicaría el sufijo en el que sí lo es.
        const modelsMarkRecommended = (selectedProvider?.models ?? []).some(m => /Recomendado|Recommended/.test(m.name || ""));
        return (
          <Card className="mt-4">
            <CardHeader>
              <CardTitle>{t("provider.configTitle", { name: selectedProvider?.name })}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {wizardData.provider !== "ollama" && (
                <div className="space-y-2">
                  <Label htmlFor="apiKey">API Key</Label>
                  <div className="flex gap-2">
                    <Input
                      id="apiKey"
                      type="password"
                      value={wizardData.apiKey}
                      onChange={(e) => updateData({ apiKey: e.target.value, apiKeyVerified: false })}
                      placeholder="sk-..."
                      className={cn((stepError === "apiKeyRequired" || stepError === "apiKeyVerify") && !wizardData.apiKey && "border-red-500")}
                    />
                    <Button
                      variant="outline"
                      onClick={verifyApiKey}
                      disabled={!wizardData.apiKey || verificationStatus === "verifying"}
                    >
                      {verificationStatus === "verifying" ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : verificationStatus === "success" ? (
                        <CheckCircle2 className="w-4 h-4 text-green-500" />
                      ) : verificationStatus === "error" ? (
                        <XCircle className="w-4 h-4 text-red-500" />
                      ) : (
                        t("provider.verify")
                      )}
                    </Button>
                  </div>
                  {verificationStatus === "success" && (
                    <p className="text-sm text-green-600 flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" /> {t("provider.verified")}
                    </p>
                  )}
                  {verificationStatus === "error" && (
                    <p className="text-sm text-red-600 flex items-center gap-1">
                      <XCircle className="w-4 h-4" /> {t("provider.invalid")}
                    </p>
                  )}
                  {PROVIDER_API_LINKS[wizardData.provider] && (
                    <p className="text-xs text-muted-foreground">
                      {t("provider.noKey")}{" "}
                      <a
                        href={PROVIDER_API_LINKS[wizardData.provider]}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-amber-500 hover:underline"
                      >
                        {t("provider.getHere")}
                      </a>
                    </p>
                  )}
                </div>
              )}

              {wizardData.provider === "ollama" && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={ollamaDetecting}
                      onClick={() => {
                        setOllamaModels(null);
                        setOllamaDetecting(true);
                        updateData({ model: "" });
                        fetch(`${getApiBaseUrl()}/api/setup/ollama-models`)
                          .then(r => r.json())
                          .then(d => { setOllamaModels(d.models ?? []); setOllamaDetecting(false); })
                          .catch(() => { setOllamaModels([]); setOllamaDetecting(false); });
                      }}
                    >
                      {ollamaDetecting
                        ? <><Loader2 className="w-3 h-3 animate-spin mr-1" />{t("provider.detecting")}</>
                        : t("provider.detect")}
                    </Button>
                    {!ollamaDetecting && ollamaModels !== null && (
                      <span className="text-xs text-muted-foreground">
                        {ollamaModels.length > 0
                          ? t("provider.foundCount", { count: ollamaModels.length })
                          : t("provider.noneFound")}
                      </span>
                    )}
                  </div>

                  {ollamaModels && ollamaModels.length > 0 && (
                    <div className="space-y-1">
                      <Label htmlFor="model">{t("provider.modelLabel")}</Label>
                      <Select
                        value={wizardData.model}
                        onValueChange={(value) => updateData({ model: value })}
                      >
                        <SelectTrigger className={cn(!wizardData.model && stepError === "modelRequired" && "border-red-500")}>
                          <SelectValue placeholder={t("provider.modelPlaceholder")} />
                        </SelectTrigger>
                        <SelectContent>
                          {ollamaModels.map((m, i) => (
                            <SelectItem key={m.id} value={m.id}>
                              {m.name}{i === 0 ? ` (${t("provider.recommended")})` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {!ollamaDetecting && ollamaModels !== null && ollamaModels.length === 0 && (
                    <p className="text-xs text-amber-600">
                      <Trans t={t} i18nKey="provider.ollamaHint" components={{ serve: <code />, pull: <code /> }} />
                    </p>
                  )}
                </div>
              )}

              {wizardData.provider !== "ollama" && wizardData.apiKeyVerified && (
                <div className="space-y-2">
                  <Label htmlFor="model">{t("provider.modelLabel")}</Label>
                  <Select
                    value={wizardData.model}
                    disabled={hiveagentsLoading}
                    onValueChange={async (value) => {
                      setHiveagentsLoadError(null);
                      if (wizardData.provider === "hiveagents") {
                        const contextWindow = selectedProvider?.models.find((m) => m.id === value)?.context_window;
                        if (!contextWindow) {
                          setHiveagentsLoadError(t("provider.noContextWindow"));
                          return;
                        }
                        setHiveagentsLoading(true);
                        const loaded = await loadHiveAgentsModel(value, contextWindow);
                        setHiveagentsLoading(false);
                        if (!loaded) {
                          setHiveagentsLoadError(t("provider.loadFailed"));
                          return;
                        }
                      }
                      updateData({ model: value });
                    }}
                  >
                    <SelectTrigger className={cn(!wizardData.model && stepError === "modelRequired" && "border-red-500")}>
                      <SelectValue placeholder={t("provider.modelPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      {(selectedProvider?.models ?? []).map((m, i) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name || m.id}{!modelsMarkRecommended && i === 0 ? ` (${t("provider.recommended")})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {hiveagentsLoading && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" /> {t("provider.loadingModel")}
                    </p>
                  )}
                  {hiveagentsLoadError && (
                    <p className="text-xs text-red-600">{hiveagentsLoadError}</p>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        );
      })()}
    </div>
  );

  const renderStep4 = () => (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl font-bold">{t("channels.title")}</h2>
        <p className="text-muted-foreground">{t("channels.subtitle")}</p>
      </div>

      <div className="grid gap-3">
        {CHANNELS.map((channel) => (
          <Card
            key={channel.id}
            className={cn(
              "transition-all",
              wizardData.channels[channel.id]?.enabled && "border-amber-500"
            )}
          >
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{channel.icon}</span>
                  <div>
                    <h3 className="font-semibold flex items-center gap-2">
                      {channel.name}
                      {channel.required && (
                        <Badge variant="secondary" className="text-xs">{t("channels.required")}</Badge>
                      )}
                    </h3>
                    <p className="text-sm text-muted-foreground">{t(`channels.${channel.id}`)}</p>
                  </div>
                </div>
                <Switch
                  checked={wizardData.channels[channel.id]?.enabled}
                  onCheckedChange={(checked) => {
                    if (channel.required && !checked) return;
                    updateData({
                      channels: {
                        ...wizardData.channels,
                        [channel.id]: { enabled: checked },
                      },
                    });
                  }}
                  disabled={channel.required}
                />
              </div>

              {!channel.required && wizardData.channels[channel.id]?.enabled && (
                <Accordion type="single" collapsible className="mt-4">
                  <AccordionItem value="config">
                    <AccordionTrigger>{t("channels.config")}</AccordionTrigger>
                    <AccordionContent>
                      <div className="space-y-3 pt-2">
                        {channel.id === "telegram" && (
                          <>
                            <div className="space-y-2">
                              <Label htmlFor="telegramToken">{t("channels.botToken")}</Label>
                              <Input
                                id="telegramToken"
                                placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
                                value={wizardData.channels.telegram.config?.botToken || ""}
                                onChange={(e) => updateData({
                                  channels: {
                                    ...wizardData.channels,
                                    telegram: { enabled: true, config: { botToken: e.target.value } },
                                  },
                                })}
                              />
                              <p className="text-xs text-muted-foreground">
                                <a
                                  href="https://t.me/BotFather"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-amber-500 hover:underline"
                                >
                                  {t("channels.botFatherLink")}
                                </a>
                              </p>
                            </div>
                          </>
                        )}
                        {channel.id === "discord" && (
                          <>
                            <div className="space-y-2">
                              <Label htmlFor="discordToken">{t("channels.botToken")}</Label>
                              <Input
                                id="discordToken"
                                placeholder="MTIzNDU2Nzg5MDEyMzQ1Njc4OQ.GJKlMn.OpQrStUvWxYz"
                                value={wizardData.channels.discord.config?.botToken || ""}
                                onChange={(e) => updateData({
                                  channels: {
                                    ...wizardData.channels,
                                    discord: { enabled: true, config: { botToken: e.target.value } },
                                  },
                                })}
                              />
                            </div>
                            <div className="space-y-2">
                              <Label htmlFor="discordClientId">Client ID</Label>
                              <Input
                                id="discordClientId"
                                placeholder="1234567890123456789"
                                value={wizardData.channels.discord.config?.clientId || ""}
                                onChange={(e) => updateData({
                                  channels: {
                                    ...wizardData.channels,
                                    discord: { enabled: true, config: { clientId: e.target.value } },
                                  },
                                })}
                              />
                            </div>
                          </>
                        )}
                        {channel.id === "whatsapp" && (
                          <>
                            <div className="space-y-2">
                              <Label htmlFor="whatsappToken">{t("channels.apiToken")}</Label>
                              <Input
                                id="whatsappToken"
                                placeholder="..."
                                value={wizardData.channels.whatsapp.config?.apiToken || ""}
                                onChange={(e) => updateData({
                                  channels: {
                                    ...wizardData.channels,
                                    whatsapp: { enabled: true, config: { apiToken: e.target.value } },
                                  },
                                })}
                              />
                            </div>
                          </>
                        )}
                        {channel.id === "slack" && (
                          <>
                            <div className="space-y-2">
                              <Label htmlFor="slackToken">Bot Token</Label>
                              <Input
                                id="slackToken"
                                placeholder="xoxb-..."
                                value={wizardData.channels.slack.config?.botToken || ""}
                                onChange={(e) => updateData({
                                  channels: {
                                    ...wizardData.channels,
                                    slack: { enabled: true, config: { botToken: e.target.value } },
                                  },
                                })}
                              />
                            </div>
                            <div className="space-y-2">
                              <Label htmlFor="slackSigningSecret">Signing Secret</Label>
                              <Input
                                id="slackSigningSecret"
                                placeholder="..."
                                value={wizardData.channels.slack.config?.signingSecret || ""}
                                onChange={(e) => updateData({
                                  channels: {
                                    ...wizardData.channels,
                                    slack: { enabled: true, config: { signingSecret: e.target.value } },
                                  },
                                })}
                              />
                            </div>
                          </>
                        )}
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );

  const renderStepEthics = () => (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-2xl font-bold">{t("ethics.title")}</h2>
        <p className="text-muted-foreground">{t("ethics.subtitle")}</p>
      </div>

      <Alert>
        <AlertDescription className="text-sm">
          <Trans t={t} i18nKey="ethics.warning" components={{ never: <strong className="text-red-500" /> }} />
        </AlertDescription>
      </Alert>

      <div className="space-y-3">
        {ethicsList.map((ethics) => {
          const enabled = wizardData.ethicsRules[ethics.id] !== false;
          return (
            <Card key={ethics.id} className={cn(!enabled && "opacity-60")}>
              <CardContent className="p-4">
                <div className="flex items-start gap-3">
                  <Checkbox
                    checked={enabled}
                    onCheckedChange={(checked) => {
                      if (ethics.isDefault && !checked) {
                        if (!confirm(t("ethics.confirmDisableDefault"))) {
                          return;
                        }
                      }
                      updateData({
                        ethicsRules: { ...wizardData.ethicsRules, [ethics.id]: checked as boolean },
                      });
                    }}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="font-medium">{ethics.name}</h3>
                      {ethics.isDefault && <Badge className="text-xs bg-blue-500/10 text-blue-500">{t("ethics.default")}</Badge>}
                    </div>
                    {ethics.description && (
                      <p className="text-sm text-muted-foreground mt-1">{ethics.description}</p>
                    )}
                    <details className="mt-2">
                      <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">{t("ethics.viewContent")}</summary>
                      <pre className="text-xs mt-2 p-2 bg-muted rounded whitespace-pre-wrap font-mono">{ethics.content}</pre>
                    </details>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
        {ethicsList.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-4">{t("ethics.loading")}</p>
        )}
      </div>

      <Button
        variant="outline"
        className="w-full"
        onClick={() => {
          const text = prompt(t("ethics.promptRule"));
          if (text) {
            const answer = prompt(t("ethics.promptCategory"), t("ethics.categories.CONFIRMAR"));
            // El backend guarda siempre los códigos en español; se aceptan ambos idiomas al escribirlos.
            const codes: Record<string, string> = {
              SIEMPRE: "SIEMPRE", ALWAYS: "SIEMPRE",
              NUNCA: "NUNCA", NEVER: "NUNCA",
              CONFIRMAR: "CONFIRMAR", CONFIRM: "CONFIRMAR",
            };
            const category = answer ? codes[answer.trim().toUpperCase()] : undefined;
            if (category) {
              updateData({
                customRules: [...wizardData.customRules, { text, category }],
              });
            }
          }
        }}
      >
        {t("ethics.addCustom")}
      </Button>

      {wizardData.customRules.length > 0 && (
        <div className="space-y-2">
          <Label>{t("ethics.customRules")}</Label>
          {wizardData.customRules.map((rule, index) => (
            <Card key={index}>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium">{rule.text}</p>
                  <Badge className={cn(
                    "text-xs mt-1",
                    rule.category === "NUNCA" && "text-red-500 bg-red-500/10",
                    rule.category === "SIEMPRE" && "text-green-500 bg-green-500/10",
                    rule.category === "CONFIRMAR" && "text-amber-500 bg-amber-500/10"
                  )}>
                    {t(`ethics.categories.${rule.category}`, { defaultValue: rule.category })}
                  </Badge>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    updateData({
                      customRules: wizardData.customRules.filter((_, i) => i !== index),
                    });
                  }}
                >
                  {t("ethics.delete")}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );

  const renderStepSummary = () => (
    <div className="space-y-6">
      <div className="space-y-2 text-center">
        <h2 className="text-2xl font-bold tracking-tight">{t("brand.successTitle")}</h2>
        <p className="text-sm text-muted-foreground">
          {t("summary.subtitle")}
        </p>
      </div>

      {submitSuccess ? (
        <Card className="border-emerald-500/40 bg-emerald-500/[0.06]">
          <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
            <div className="relative">
              <SetupLogo size={104} />
              <span className="absolute -right-1 -top-1 flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 shadow-lg">
                <CheckCircle2 className="h-5 w-5 text-white" />
              </span>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-xl font-bold tracking-tight">
                {t("brand.welcomeTitle", { name: SETUP_BRAND.name })}
              </h3>
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{wizardData.agentName}</span>{" "}
                {t("summary.ready")}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-3">
                <SetupLogo size={40} glow={false} />
                {wizardData.agentName}
              </CardTitle>
              <CardDescription>{wizardData.agentDescription || t("summary.noDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-sm text-muted-foreground">{t("summary.email")}</Label>
                <p className="font-medium">{wizardData.userEmail.trim().toLowerCase()}</p>
              </div>

              <div>
                <Label className="text-sm text-muted-foreground">{t("summary.provider")}</Label>
                <p className="font-medium">
                  {providers.find(p => p.id === wizardData.provider)?.name || wizardData.provider} — {wizardData.model}
                </p>
              </div>

              <div>
                <Label className="text-sm text-muted-foreground">{t("summary.activeChannels")}</Label>
                <div className="flex gap-2 flex-wrap mt-1">
                  {Object.entries(wizardData.channels)
                    .filter(([_, data]) => data.enabled)
                    .map(([id]) => {
                      const channel = CHANNELS.find(c => c.id === id);
                      return (
                        <Badge key={id} variant="secondary">
                          {channel?.icon} {channel?.name}
                        </Badge>
                      );
                    })}
                </div>
              </div>

              <div>
                <Label className="text-sm text-muted-foreground">{t("summary.activeEthics")}</Label>
                <div className="flex gap-2 flex-wrap mt-1">
                  {Object.entries(wizardData.ethicsRules)
                    .filter(([_, enabled]) => enabled)
                    .map(([id]) => {
                      const ethics = ethicsList.find(e => e.id === id);
                      return (
                        <Badge key={id} variant="outline">
                          {ethics?.name ?? id}
                        </Badge>
                      );
                    })}
                </div>
              </div>
            </CardContent>
          </Card>

          <Button
            className="w-full h-14 text-lg bg-amber-500 hover:bg-amber-600"
            onClick={handleSubmit}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                {t("summary.submitting")}
              </>
            ) : (
              <>
                <Sparkles className="w-5 h-5 mr-2" />
                {t("summary.start", { name: wizardData.agentName })}
              </>
            )}
          </Button>
        </>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="container max-w-2xl mx-auto py-8 px-4">
        {/* Marca + progreso */}
        <div className="mb-8 space-y-3">
          <div className="flex items-center justify-between gap-4">
            <SetupBrandBar />
            <span className="shrink-0 rounded-full border border-border/70 bg-card/60 px-2.5 py-1 text-[11px] font-medium tabular-nums text-muted-foreground">
              {t("progress.step", { current: currentStep, total: TOTAL_STEPS })}
            </span>
          </div>
          <div className="flex justify-end text-sm text-muted-foreground">
            <button
              onClick={handleReset}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              {t("progress.reset")}
            </button>
          </div>
          <Progress value={(currentStep / TOTAL_STEPS) * 100} className="h-2" />
        </div>

        {/* Step content */}
        {renderStep()}

        {/* Validation error */}
        {stepError && (
          <Alert variant="destructive" className="mt-6">
            <AlertDescription>{t(`errors.${stepError}`)}</AlertDescription>
          </Alert>
        )}

        {/* Navigation */}
        {!submitSuccess && (
          <div className="flex justify-between mt-6 pt-6 border-t">
            <Button
              variant="outline"
              onClick={handleBack}
              disabled={currentStep === 1}
            >
              {t("progress.back")}
            </Button>
            {currentStep < TOTAL_STEPS ? (
              <Button
                onClick={handleNext}
                className="bg-amber-500 hover:bg-amber-600"
              >
                {t("progress.next")}
              </Button>
            ) : (
              <div /> /* Spacer */
            )}
          </div>
        )}
      </div>
    </div>
  );
}
