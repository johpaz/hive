import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { apiClient } from "@/lib/api";
import { useChannels, useVoice, useModels, useProviders } from "@/stores/useGlobalConfigStore";
import type { ConnectedChannel } from "@/types";
import { Settings, AlertCircle, Loader2, CheckCircle2, Eye, EyeOff, QrCode, RefreshCw, X, Plus } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import QRCode from "qrcode";

const CHANNEL_SETTINGS = [
    "voice_enabled", "tts_enabled", "stt_provider", "tts_provider", "tts_voice_id", "step_delivery_mode",
] as const;

const modelProviderId = (model: { provider_id?: string; providerId?: string }) =>
    model.provider_id || model.providerId || "";
const isSttModel = (model: { model_type?: string; supports_stt?: boolean }) =>
    model.supports_stt ?? model.model_type === "stt";

// ─── Types ───────────────────────────────────────────────────────────────────
type Step = "type" | "credentials" | "reconnect" | "qr" | "connecting" | "success" | "settings";

interface ChannelConfigDialogProps {
    channel: ConnectedChannel | null;
    isOpen: boolean;
    onClose: () => void;
    onSave: (id: string, data: Partial<ConnectedChannel>) => Promise<void>;
}

// ─── QR Canvas ───────────────────────────────────────────────────────────────
function QRCanvas({ data }: { data: string }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        if (!data || !canvasRef.current) return;
        QRCode.toCanvas(canvasRef.current, data, {
            width: 220,
            margin: 2,
            color: { dark: "#000000", light: "#ffffff" },
        }).catch(console.error);
    }, [data]);

    return (
        <div className="flex flex-col items-center gap-3">
            <div className="rounded-xl overflow-hidden border-4 border-white shadow-lg">
                <canvas ref={canvasRef} />
            </div>
            <p className="text-xs text-white/40 text-center">
                Abre WhatsApp → Ajustes → Dispositivos vinculados → Vincular dispositivo
            </p>
        </div>
    );
}

// ─── Main dialog ──────────────────────────────────────────────────────────────
export function ChannelConfigDialog({ channel, isOpen, onClose, onSave }: ChannelConfigDialogProps) {
    const navigate = useNavigate();
    const { createChannel, reconnectChannel, fetchChannels } = useChannels();
    const { configuredVoiceProviders, fetchConfiguredVoiceProviders } = useVoice();
    const { models, fetchModels } = useModels();
    const { providers, fetchProviders } = useProviders();
    const [loadingCatalog, setLoadingCatalog] = useState(true);

    const availableVoiceModels = useMemo(() => {
        const active = new Set(providers.filter(p => p.active && p.enabled).map(p => p.id));
        return models.filter(model => {
            const provider = modelProviderId(model);
            return model.active && model.enabled && !model.unlisted &&
                active.has(provider) && configuredVoiceProviders[provider] === true;
        });
    }, [models, providers, configuredVoiceProviders]);
    const sttModels = availableVoiceModels.filter(isSttModel);
    const ttsModels = availableVoiceModels.filter(model => model.model_type === "tts");
    const groupModels = (list: typeof availableVoiceModels) => providers.map(provider => ({
        provider,
        models: list.filter(model => modelProviderId(model) === provider.id),
    })).filter(group => group.models.length);
    const sttGroups = groupModels(sttModels);
    const ttsGroups = groupModels(ttsModels);

    // ── new channel wizard state ──────────────────────────────────────────
    const [step, setStep] = useState<Step>(channel ? "settings" : "type");
    const [selectedType, setSelectedType] = useState<string>("telegram");
    const [botToken, setBotToken] = useState("");
    const [appId, setAppId] = useState(""); // discord only
    const [signingSecret, setSigningSecret] = useState(""); // slack only
    const [showSigningSecret, setShowSigningSecret] = useState(false);
    const [showToken, setShowToken] = useState(false);
    const [createdChannelId, setCreatedChannelId] = useState<string | null>(null);
    const [qrData, setQrData] = useState<string | null>(null);
    const [qrExpired, setQrExpired] = useState(false);
    const [connectError, setConnectError] = useState<string | null>(null);
    const [isConnecting, setIsConnecting] = useState(false);
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── edit channel state ────────────────────────────────────────────────
  const [formData, setFormData] = useState<Partial<ConnectedChannel>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [voiceOptions, setVoiceOptions] = useState<{
      modelId: string;
      voices: Array<{ id: string; name: string }>;
      failed?: boolean;
  } | null>(null);
  const selectedTTSModel = ttsModels.find(model => model.id === formData.tts_provider);
  const selectedTTSModelId = selectedTTSModel?.id;
  const selectedTTSProvider = selectedTTSModel ? modelProviderId(selectedTTSModel) : "";
  const matchingVoices = voiceOptions?.modelId === selectedTTSModelId ? voiceOptions : null;
  const voices = matchingVoices?.voices ?? [];
  const loadingVoices = !!selectedTTSModelId && !matchingVoices;
  const unavailableSTT = !!formData.stt_provider && !sttModels.some(model => model.id === formData.stt_provider);
  const unavailableTTS = !!formData.tts_provider && !selectedTTSModel;
  const [showChangeToken, setShowChangeToken] = useState(false);
  const [newToken, setNewToken] = useState("");
  const [showNewToken, setShowNewToken] = useState(false);

  // ── WhatsApp message reception config ────────────────────────────────
  const [waSelfMessagesOnly, setWaSelfMessagesOnly] = useState(true);
  const [waAcceptGroups, setWaAcceptGroups] = useState(false);
  const [waDmPolicy, setWaDmPolicy] = useState<"open" | "allowlist" | "pairing">("open");
  const [waAllowFrom, setWaAllowFrom] = useState<string[]>([]);
  const [waNewAllowFrom, setWaNewAllowFrom] = useState("");
  const [waReconnectMaxAttempts, setWaReconnectMaxAttempts] = useState(5);
  const [waReconnectBaseDelayMs, setWaReconnectBaseDelayMs] = useState(1000);
  const [waConfigLoaded, setWaConfigLoaded] = useState(false);
  const [waPhone, setWaPhone] = useState<string | null>(null);

    // ── helpers ───────────────────────────────────────────────────────────
    const openVoiceSettings = () => {
        onClose();
        navigate("/providers?tab=voice");
    };

    const isDisconnected = channel && channel.status !== "connected";
    const isUnconfigured = channel && channel.isConfigured === false;

    // ── reset on open/close ───────────────────────────────────────────────
    useEffect(() => {
        if (isOpen) {
            if (channel) {
                // Disconnected channels go to reconnect mode; connected go to settings
                setStep(isDisconnected ? "reconnect" : "settings");
                setSelectedType(channel.type);
                setBotToken("");
                setAppId("");
                setSigningSecret("");
                setCreatedChannelId(channel.id);
                setQrData(null);
                setQrExpired(false);
                setConnectError(null);
                setFormData(channel);
                setShowChangeToken(false);
                setNewToken("");
                setShowNewToken(false);
            } else {
                setStep("type");
                setSelectedType("telegram");
                setBotToken("");
                setAppId("");
                setSigningSecret("");
                setCreatedChannelId(null);
                setQrData(null);
                setQrExpired(false);
                setConnectError(null);
            }
        } else {
            stopPoll();
        }
    }, [isOpen, channel]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingCatalog(true);
    void Promise.all([fetchProviders(), fetchModels(), fetchConfiguredVoiceProviders()]).finally(() => {
      if (!cancelled) setLoadingCatalog(false);
    });
    const timer = setInterval(() => void fetchConfiguredVoiceProviders(), 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isOpen, fetchProviders, fetchModels, fetchConfiguredVoiceProviders]);

  useEffect(() => {
    if (!isOpen || !channel || channel.type !== "whatsapp") {
      setWaConfigLoaded(false);
      return;
    }
    let cancelled = false;
    apiClient<{
      selfMessagesOnly?: boolean;
      acceptGroups?: boolean;
      dmPolicy?: "open" | "allowlist" | "pairing";
      allowFrom?: string[];
      reconnectMaxAttempts?: number;
      reconnectBaseDelayMs?: number;
      phoneNumber?: string;
    }>(`/api/channels/whatsapp/${channel.id}/details`, { showError: false })
      .then(data => {
        if (cancelled) return;
        setWaSelfMessagesOnly(data.selfMessagesOnly ?? true);
        setWaAcceptGroups(data.acceptGroups ?? false);
        setWaDmPolicy(data.dmPolicy ?? "open");
        setWaAllowFrom(data.allowFrom ?? []);
        setWaReconnectMaxAttempts(data.reconnectMaxAttempts ?? 5);
        setWaReconnectBaseDelayMs(data.reconnectBaseDelayMs ?? 1000);
        setWaPhone(data.phoneNumber ?? null);
        setWaConfigLoaded(true);
      })
      .catch(() => setWaConfigLoaded(false));
    return () => { cancelled = true; };
  }, [isOpen, channel?.id, channel?.type]);

    useEffect(() => {
        if (!isOpen || !formData.tts_enabled || !selectedTTSModelId || !selectedTTSProvider) return;
        let cancelled = false;
        const modelId = selectedTTSModelId;
        const endpoint = `/api/voice/${encodeURIComponent(selectedTTSProvider)}/voices?model=${encodeURIComponent(modelId)}`;
        apiClient<{ voices: Array<{ id: string; name: string }>; error?: string }>(endpoint, { showError: false })
            .then(data => {
                if (!cancelled) setVoiceOptions({ modelId, voices: data.voices, failed: !!data.error });
            })
            .catch(() => {
                if (!cancelled) setVoiceOptions({ modelId, voices: [], failed: true });
            });
        return () => { cancelled = true; };
    }, [isOpen, formData.tts_enabled, selectedTTSModelId, selectedTTSProvider]);

    // ─── polling helpers ─────────────────────────────────────────────────
    const stopPoll = useCallback(() => {
        if (pollRef.current) {
            clearInterval(pollRef.current);
            pollRef.current = null;
        }
    }, []);

    const pollStatus = useCallback((type: string, id: string) => {
        stopPoll();
        pollRef.current = setInterval(async () => {
            try {
                const data = await apiClient<{ status: string; qrCode?: string }>(
                    `/api/channels/${type}/${id}/status`,
                    { showError: false }
                );

                if (data.status === "qr" && data.qrCode) {
                    setQrData(data.qrCode);
                    setQrExpired(false);
                    setStep("qr");
                } else if (data.status === "connected") {
                    stopPoll();
                    await fetchChannels();
                    setStep("success");
                } else if (data.status === "error") {
                    stopPoll();
                    setConnectError("Error de conexión. Intenta de nuevo.");
                    setStep("credentials");
                } else if (data.status === "disconnected" || data.status === "not_found") {
                    // QR expired — Baileys will auto-reconnect and emit a new QR
                    setQrExpired(true);
                }
            } catch {
                // network error during poll — keep polling
            }
        }, 2000);
    }, [stopPoll, fetchChannels]);

    // ─── handlers ────────────────────────────────────────────────────────
    const handleReconnect = async () => {
        if (!channel) return;
        setIsConnecting(true);
        setConnectError(null);

        try {
            const config: Record<string, unknown> = {};
            if (selectedType === "telegram" && botToken.trim()) config.botToken = botToken;
            if (selectedType === "discord") {
                if (botToken.trim()) config.botToken = botToken;
                if (appId.trim()) config.applicationId = appId;
            }

            await reconnectChannel(channel.id, Object.keys(config).length > 0 ? config : undefined);
            setStep("connecting");
            pollStatus(selectedType, channel.id);
        } catch (err) {
            setConnectError((err as Error).message || "Error al reconectar");
        } finally {
            setIsConnecting(false);
        }
    };

    const handleConnect = async () => {
        setIsConnecting(true);
        setConnectError(null);

        try {
            const config: Record<string, unknown> = {};
            if (selectedType === "telegram") config.botToken = botToken;
            if (selectedType === "discord") { config.botToken = botToken; config.applicationId = appId; }
            if (selectedType === "slack") { config.botToken = botToken; config.signingSecret = signingSecret; }

            const { id } = await createChannel(selectedType, config);
            setCreatedChannelId(id);

            if (selectedType === "whatsapp") {
                setStep("connecting");
                pollStatus("whatsapp", id);
            } else {
                // telegram / discord / webchat → poll briefly then show success
                setStep("connecting");
                pollStatus(selectedType, id);
            }
        } catch (err) {
            setConnectError((err as Error).message || "Error al conectar");
        } finally {
            setIsConnecting(false);
        }
    };

  // Reception toggles apply immediately: they used to wait for "Guardar Cambios",
  // so closing the dialog silently discarded them.
  const [waDisconnecting, setWaDisconnecting] = useState(false);
  const [waConfirmDisconnect, setWaConfirmDisconnect] = useState(false);
  const [waError, setWaError] = useState<string | null>(null);

  const persistWaToggle = async (
    patch: { selfMessagesOnly?: boolean; acceptGroups?: boolean },
    revert: () => void,
  ) => {
    if (!channel) return;
    setWaError(null);
    try {
      await apiClient(`/api/channels/whatsapp/${channel.id}/config`, { method: "PUT", body: patch });
      await fetchChannels();
    } catch (err) {
      revert();
      setWaError((err as Error).message || "No se pudo guardar el cambio");
    }
  };

  const handleWaSelfOnly = (value: boolean) => {
    const prev = waSelfMessagesOnly;
    setWaSelfMessagesOnly(value);
    void persistWaToggle({ selfMessagesOnly: value }, () => setWaSelfMessagesOnly(prev));
  };

  const handleWaAcceptGroups = (value: boolean) => {
    const prev = waAcceptGroups;
    setWaAcceptGroups(value);
    void persistWaToggle({ acceptGroups: value }, () => setWaAcceptGroups(prev));
  };

  const handleWaDisconnect = async () => {
    if (!channel) return;
    setWaDisconnecting(true);
    setWaError(null);
    try {
      await apiClient(`/api/channels/whatsapp/${channel.id}/disconnect`, {
        method: "POST",
        body: { clearSession: true },
      });
      await fetchChannels();
      onClose();
    } catch (err) {
      setWaError((err as Error).message || "No se pudo desvincular el número");
    } finally {
      setWaDisconnecting(false);
      setWaConfirmDisconnect(false);
    }
  };

  // Generic disconnect for Telegram / Discord / Slack (WhatsApp has its own above).
  const [chDisconnecting, setChDisconnecting] = useState(false);
  const [chConfirmDisconnect, setChConfirmDisconnect] = useState(false);
  const [chClearCredentials, setChClearCredentials] = useState(false);
  const [chError, setChError] = useState<string | null>(null);

  const handleChannelDisconnect = async () => {
    if (!channel) return;
    setChDisconnecting(true);
    setChError(null);
    try {
      await apiClient(`/api/channels/${channel.id}/disconnect`, {
        method: "POST",
        body: { clearCredentials: chClearCredentials },
      });
      await fetchChannels();
      onClose();
    } catch (err) {
      setChError((err as Error).message || "No se pudo desconectar el canal");
    } finally {
      setChDisconnecting(false);
      setChConfirmDisconnect(false);
      setChClearCredentials(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!channel?.id) return;
    setIsSaving(true);
    try {
      // If a new token was entered, reconnect with it first
      if (newToken.trim().length > 10 && (channel.type === "telegram" || channel.type === "discord")) {
        const config: Record<string, unknown> = { botToken: newToken.trim() };
        await reconnectChannel(channel.id, config);
      }
      const changed = CHANNEL_SETTINGS.filter(key => formData[key] !== channel[key]);
      if (changed.length > 0) {
        await onSave(channel.id, Object.fromEntries(changed.map(key => [key, formData[key]])));
      }

      // Save WhatsApp message reception config
      if (channel.type === "whatsapp") {
        await apiClient(`/api/channels/whatsapp/${channel.id}/config`, {
          method: "PUT",
          body: {
            selfMessagesOnly: waSelfMessagesOnly,
            acceptGroups: waAcceptGroups,
            dmPolicy: waDmPolicy,
            allowFrom: waAllowFrom,
            reconnectMaxAttempts: waReconnectMaxAttempts,
            reconnectBaseDelayMs: waReconnectBaseDelayMs,
          },
        });
      }

      onClose();
    } catch (error) {
      console.error("Save failed", error);
    } finally {
      setIsSaving(false);
    }
  };

    const handleClose = () => {
        stopPoll();
        onClose();
    };

    const canConnect =
        selectedType === "whatsapp" ||
        selectedType === "webchat" ||
        (selectedType === "telegram" && botToken.trim().length > 10) ||
        (selectedType === "discord" && botToken.trim().length > 10 && appId.trim().length > 0) ||
        (selectedType === "slack" && botToken.trim().length > 10 && signingSecret.trim().length > 10);

    // ─── render steps ─────────────────────────────────────────────────────
    const renderNewChannelContent = () => {
        if (step === "reconnect") {
            const needsCreds = isUnconfigured && (selectedType === "telegram" || selectedType === "discord");
            return (
                <div className="space-y-4 py-2">
                    {connectError && (
                        <Alert variant="destructive" className="bg-red-500/10 border-red-500/30">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{connectError}</AlertDescription>
                        </Alert>
                    )}

                    <div className={`p-4 rounded-xl ${isUnconfigured ? "bg-blue-500/10 border border-blue-500/20" : "bg-amber-500/10 border border-amber-500/20"}`}>
                        <p className={`text-xs font-semibold uppercase tracking-widest mb-1 ${isUnconfigured ? "text-blue-300" : "text-amber-300"}`}>
                            {isUnconfigured ? "Canal no configurado" : "Canal desconectado"}
                        </p>
                        <p className={`text-xs ${isUnconfigured ? "text-blue-200/70" : "text-amber-200/70"}`}>
                            {isUnconfigured
                                ? selectedType === "whatsapp"
                                    ? "Haz clic en Conectar para generar el código QR."
                                    : selectedType === "webchat"
                                        ? "Haz clic en Conectar para activar el canal web."
                                        : "Ingresa las credenciales para activar este canal."
                                : selectedType === "whatsapp"
                                    ? "Haz clic en Reconectar para generar un nuevo código QR."
                                    : selectedType === "webchat"
                                        ? "Haz clic en Reconectar para activar el canal."
                                        : "Puedes reconectar con las credenciales existentes o ingresar un nuevo token."}
                        </p>
                    </div>

                    {(selectedType === "telegram" || selectedType === "discord") && (
                        <div className="space-y-3">
                            <p className="text-[10px] text-white/30 uppercase tracking-widest">
                                {isUnconfigured ? "Credenciales" : "Actualizar credenciales (opcional)"}
                            </p>
                            <div className="space-y-1.5">
                                <Label className="text-xs text-white/50">Bot Token</Label>
                                <div className="relative">
                                    <Input
                                        type={showToken ? "text" : "password"}
                                        value={botToken}
                                        onChange={e => setBotToken(e.target.value)}
                                        placeholder={isUnconfigured
                                            ? (selectedType === "telegram" ? "123456789:AAF..." : "MTA5NDY...")
                                            : "Dejar vacío para usar el token actual"}
                                        className="bg-white/5 border-white/10 pr-10 font-mono text-sm"
                                    />
                                    <button type="button" onClick={() => setShowToken(v => !v)}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70">
                                        {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                            </div>
                            {selectedType === "discord" && (
                                <div className="space-y-1.5">
                                    <Label className="text-xs text-white/50">Application ID</Label>
                                    <Input value={appId} onChange={e => setAppId(e.target.value)}
                                        placeholder={isUnconfigured ? "123456789012345678" : "Dejar vacío para usar el actual"}
                                        className="bg-white/5 border-white/10 font-mono text-sm" />
                                </div>
                            )}
                        </div>
                    )}
                </div>
            );
        }

        if (step === "type") {
            return (
                <div className="space-y-4 py-2">
                    <p className="text-sm text-white/50">Selecciona el tipo de canal a conectar:</p>
                    <div className="grid grid-cols-2 gap-3">
                        {[
                            { id: "telegram", label: "Telegram", icon: "✈️" },
                            { id: "whatsapp", label: "WhatsApp", icon: "💬" },
                            { id: "discord", label: "Discord", icon: "🎮" },
                            { id: "slack", label: "Slack", icon: "💼" },
                            { id: "webchat", label: "WebChat", icon: "🌐" },
                        ].map(t => (
                            <button
                                key={t.id}
                                onClick={() => setSelectedType(t.id)}
                                className={`p-4 rounded-xl border text-left transition-all duration-200 ${selectedType === t.id
                                    ? "border-blue-500 bg-blue-500/10 text-white"
                                    : "border-white/10 bg-white/5 text-white/50 hover:border-white/20 hover:text-white/70"
                                }`}
                            >
                                <div className="text-2xl mb-1">{t.icon}</div>
                                <div className="text-sm font-semibold">{t.label}</div>
                            </button>
                        ))}
                    </div>
                </div>
            );
        }

        if (step === "credentials") {
            return (
                <div className="space-y-4 py-2">
                    {connectError && (
                        <Alert variant="destructive" className="bg-red-500/10 border-red-500/30">
                            <AlertCircle className="h-4 w-4" />
                            <AlertDescription>{connectError}</AlertDescription>
                        </Alert>
                    )}

                    {selectedType === "whatsapp" && (
                        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-sm text-emerald-300">
                            WhatsApp no requiere token. Haz clic en "Conectar" y escanea el código QR con tu teléfono.
                        </div>
                    )}

                    {selectedType === "webchat" && (
                        <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/20 text-sm text-blue-300">
                            WebChat no requiere configuración. Haz clic en "Conectar" para activarlo.
                        </div>
                    )}

                    {(selectedType === "telegram" || selectedType === "discord" || selectedType === "slack") && (
                        <div className="space-y-3">
                            <div className="space-y-1.5">
                                <Label className="text-xs text-white/50 uppercase tracking-widest">Bot Token</Label>
                                <div className="relative">
                                    <Input
                                        type={showToken ? "text" : "password"}
                                        value={botToken}
                                        onChange={e => setBotToken(e.target.value)}
                                        placeholder={
                                            selectedType === "telegram" ? "123456789:AAF..." :
                                            selectedType === "slack" ? "xoxb-..." :
                                            "MTA5NDY..."
                                        }
                                        className="bg-white/5 border-white/10 pr-10 font-mono text-sm"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowToken(v => !v)}
                                        className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70"
                                    >
                                        {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                            </div>

                            {selectedType === "discord" && (
                                <div className="space-y-1.5">
                                    <Label className="text-xs text-white/50 uppercase tracking-widest">Application ID</Label>
                                    <Input
                                        value={appId}
                                        onChange={e => setAppId(e.target.value)}
                                        placeholder="123456789012345678"
                                        className="bg-white/5 border-white/10 font-mono text-sm"
                                    />
                                </div>
                            )}

                            {selectedType === "slack" && (
                                <>
                                    <div className="space-y-1.5">
                                        <Label className="text-xs text-white/50 uppercase tracking-widest">Signing Secret</Label>
                                        <div className="relative">
                                            <Input
                                                type={showSigningSecret ? "text" : "password"}
                                                value={signingSecret}
                                                onChange={e => setSigningSecret(e.target.value)}
                                                placeholder="a1b2c3d4e5f6..."
                                                className="bg-white/5 border-white/10 pr-10 font-mono text-sm"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowSigningSecret(v => !v)}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70"
                                            >
                                                {showSigningSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                            </button>
                                        </div>
                                    </div>
                                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200/80">
                                        Slack requiere una URL pública para webhooks. Usa ngrok, cloudflared o Tailscale y configura la Request URL en tu Slack App: <span className="font-mono">https://tu-url/slack/events</span>
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </div>
            );
        }

        if (step === "connecting") {
            return (
                <div className="flex flex-col items-center gap-4 py-8">
                    <div className="relative">
                        <div className="h-16 w-16 rounded-full border-2 border-white/10 flex items-center justify-center">
                            <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
                        </div>
                    </div>
                    <p className="text-sm text-white/60 text-center">
                        {selectedType === "whatsapp"
                            ? "Iniciando WhatsApp... Generando código QR"
                            : "Conectando canal..."}
                    </p>
                    <p className="text-xs text-white/30">Esto puede tardar unos segundos</p>
                </div>
            );
        }

        if (step === "qr") {
            return (
                <div className="flex flex-col items-center gap-4 py-4">
                    <div className="relative">
                        {qrData ? (
                            <QRCanvas data={qrData} />
                        ) : (
                            <div className="flex flex-col items-center gap-3 py-6">
                                <QrCode className="h-16 w-16 text-white/20" />
                                <p className="text-xs text-white/40">Generando QR...</p>
                            </div>
                        )}
                        {qrExpired && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center rounded-xl bg-zinc-950/80 backdrop-blur-sm gap-2">
                                <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
                                <p className="text-xs text-amber-300 font-medium">QR expirado, renovando...</p>
                            </div>
                        )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-white/30">
                        {qrExpired ? (
                            <>
                                <div className="h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse" />
                                Renovando código QR...
                            </>
                        ) : (
                            <>
                                <div className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                Esperando escaneo...
                            </>
                        )}
                    </div>
                    <p className="text-[11px] text-white/30 text-center">
                        Abre WhatsApp → Ajustes → Dispositivos vinculados → Vincular dispositivo
                    </p>
                </div>
            );
        }

        if (step === "success") {
            return (
                <div className="flex flex-col items-center gap-4 py-8">
                    <div className="h-16 w-16 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
                        <CheckCircle2 className="h-8 w-8 text-emerald-400" />
                    </div>
                    <div className="text-center">
                        <p className="text-sm font-semibold text-white">Canal conectado</p>
                        <p className="text-xs text-white/40 mt-1">
                            {selectedType.charAt(0).toUpperCase() + selectedType.slice(1)} está activo y listo para recibir mensajes.
                        </p>
                    </div>
                </div>
            );
        }

        return null;
    };

    const renderSettingsContent = () => (
        <div className="grid gap-4 py-4">
    {/* Generic disconnect (Telegram / Discord / Slack) */}
      {channel && (channel.type === "telegram" || channel.type === "discord" || channel.type === "slack") && (
        <div className="space-y-2 pb-2 border-b border-white/10">
          <Label className="text-xs text-white/50 uppercase tracking-widest">Conexión</Label>
          {chConfirmDisconnect ? (
            <div className="space-y-2">
              <p className="text-[11px] text-white/50">
                El canal dejará de responder y no volverá a iniciar con Hive hasta que lo reconectes.
              </p>
              <label className="flex items-center gap-2 text-[11px] text-white/60">
                <Switch checked={chClearCredentials} onCheckedChange={setChClearCredentials} className="scale-75" />
                Borrar también el token guardado
              </label>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => { setChConfirmDisconnect(false); setChClearCredentials(false); }} disabled={chDisconnecting}>
                  Cancelar
                </Button>
                <Button variant="destructive" size="sm" onClick={handleChannelDisconnect} disabled={chDisconnecting}>
                  {chDisconnecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Desconectar"}
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="outline" size="sm" className="text-red-400 border-red-500/30 hover:bg-red-500/10"
              onClick={() => setChConfirmDisconnect(true)}>
              Desconectar canal
            </Button>
          )}
          {chError && <p className="text-[11px] text-red-400 pt-1">{chError}</p>}
        </div>
      )}

    {/* WhatsApp-specific settings */}
      {channel?.type === "whatsapp" && (
        <>
          <div className="space-y-2 pb-2 border-b border-white/10">
            <div className="flex items-center justify-between">
              <Label className="text-xs text-white/50 uppercase tracking-widest">Número Vinculado</Label>
            </div>
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10">
              <span className="font-mono text-sm text-white/70">
                {waPhone ? `+${waPhone}` : "No conectado"}
              </span>
              <span className="text-[10px] text-white/40 ml-auto">
                {channel.status === "connected" ? "✓" : "sin conexión"}
              </span>
            </div>
            {(waPhone || channel.status === "connected") && (
              waConfirmDisconnect ? (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-white/50 flex-1">
                    Se cerrará la sesión y tendrás que escanear un QR para volver a vincular.
                  </span>
                  <Button variant="outline" size="sm" onClick={() => setWaConfirmDisconnect(false)} disabled={waDisconnecting}>
                    Cancelar
                  </Button>
                  <Button variant="destructive" size="sm" onClick={handleWaDisconnect} disabled={waDisconnecting}>
                    {waDisconnecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Desvincular"}
                  </Button>
                </div>
              ) : (
                <Button variant="outline" size="sm" className="mt-1 text-red-400 border-red-500/30 hover:bg-red-500/10"
                  onClick={() => setWaConfirmDisconnect(true)}>
                  Desconectar número de WhatsApp
                </Button>
              )
            )}
            {waError && <p className="text-[11px] text-red-400 pt-1">{waError}</p>}
          </div>

          {/* RECEPCIÓN DE MENSAJES */}
          <div className="space-y-3 pb-2 border-b border-white/10">
            <p className="text-xs font-bold uppercase tracking-widest text-green-400">Recepción de Mensajes</p>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs text-white/60">Solo mensajes propios</Label>
                <p className="text-[10px] text-white/30">Solo se procesan los mensajes enviados por la propia cuenta</p>
              </div>
              <Switch
                checked={waSelfMessagesOnly}
                onCheckedChange={handleWaSelfOnly}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs text-white/60">Aceptar mensajes de grupo</Label>
                <p className="text-[10px] text-white/30">Procesar mensajes provenientes de conversaciones grupales</p>
              </div>
              <Switch
                checked={waAcceptGroups}
                onCheckedChange={handleWaAcceptGroups}
              />
            </div>

            {!waSelfMessagesOnly && (
              <div className="space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
                <Label className="text-xs text-white/60 uppercase tracking-widest">Política de DM (WhatsApp)</Label>
                <Select value={waDmPolicy} onValueChange={(v: "open" | "allowlist" | "pairing") => setWaDmPolicy(v)}>
                  <SelectTrigger className="bg-white/5 border-white/10">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="open">
                      <div className="flex flex-col"><span>Abierto</span><span className="text-[10px] text-white/30">Cualquiera puede iniciar chat</span></div>
                    </SelectItem>
                    <SelectItem value="allowlist">
                      <div className="flex flex-col"><span>Lista permitida</span><span className="text-[10px] text-white/30">Solo números autorizados</span></div>
                    </SelectItem>
                    <SelectItem value="pairing">
                      <div className="flex flex-col"><span>Emparejamiento</span><span className="text-[10px] text-white/30">Requiere vinculación manual</span></div>
                    </SelectItem>
                  </SelectContent>
                </Select>

                {(waDmPolicy === "allowlist" || waDmPolicy === "pairing") && (
                  <div className="space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
                    <Label className="text-xs text-white/60 uppercase tracking-widest">Números permitidos</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        value={waNewAllowFrom}
                        onChange={e => setWaNewAllowFrom(e.target.value)}
                        placeholder="Ej. +521234567890"
                        className="bg-white/5 border-white/10 font-mono text-sm"
                        onKeyDown={e => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const trimmed = waNewAllowFrom.trim();
                            if (trimmed && !waAllowFrom.includes(trimmed)) {
                              setWaAllowFrom(prev => [...prev, trimmed]);
                              setWaNewAllowFrom("");
                            }
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={!waNewAllowFrom.trim()}
                        onClick={() => {
                          const trimmed = waNewAllowFrom.trim();
                          if (trimmed && !waAllowFrom.includes(trimmed)) {
                            setWaAllowFrom(prev => [...prev, trimmed]);
                            setWaNewAllowFrom("");
                          }
                        }}
                        className="h-9 w-9 p-0 shrink-0 hover:bg-blue-500/10"
                      >
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                    {waAllowFrom.length > 0 ? (
                      <div className="space-y-1.5">
                        {waAllowFrom.map(entry => (
                          <div key={entry} className="flex items-center justify-between h-9 px-3 rounded-lg bg-white/5 border border-white/10">
                            <span className="text-sm font-mono font-medium">{entry}</span>
                            <button
                              type="button"
                              onClick={() => setWaAllowFrom(prev => prev.filter(e => e !== entry))}
                              className="text-white/30 hover:text-red-400 transition-colors"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[10px] text-white/30 italic">No hay números en la lista permitida</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RECONEXIÓN */}
          <div className="space-y-3 pb-2 border-b border-white/10">
            <p className="text-xs font-bold uppercase tracking-widest text-amber-400">Reconexión</p>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right text-xs">Intentos máx.</Label>
              <Input
                type="number"
                min={0}
                value={waReconnectMaxAttempts}
                onChange={e => setWaReconnectMaxAttempts(parseInt(e.target.value, 10) || 0)}
                className="col-span-3 bg-white/5 border-white/10 text-sm"
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label className="text-right text-xs">Retardo base (ms)</Label>
              <Input
                type="number"
                min={0}
                value={waReconnectBaseDelayMs}
                onChange={e => setWaReconnectBaseDelayMs(parseInt(e.target.value, 10) || 0)}
                className="col-span-3 bg-white/5 border-white/10 text-sm"
              />
            </div>
            <p className="text-[10px] text-white/30">Backoff exponencial usando el retardo base configurado.</p>
          </div>
        </>
      )}

            {/* Token section for Telegram / Discord */}
            {(channel?.type === "telegram" || channel?.type === "discord") && (
                <div className="space-y-2 pb-2 border-b border-white/10">
                    <div className="flex items-center justify-between">
                        <Label className="text-xs text-white/50 uppercase tracking-widest">Bot Token</Label>
                        {!showChangeToken && (
                            <button
                                type="button"
                                onClick={() => setShowChangeToken(true)}
                                className="text-[11px] text-blue-400 hover:text-blue-300 transition-colors"
                            >
                                Cambiar token
                            </button>
                        )}
                    </div>
                    {!showChangeToken ? (
                        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10">
                            <span className="font-mono text-sm text-white/30 tracking-widest select-none">
                                ••••••••••••••••••••••••
                            </span>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <div className="relative">
                                <Input
                                    type={showNewToken ? "text" : "password"}
                                    value={newToken}
                                    onChange={e => setNewToken(e.target.value)}
                                    placeholder={channel?.type === "telegram" ? "123456789:AAF..." : "MTA5NDY..."}
                                    className="bg-white/5 border-white/10 pr-10 font-mono text-sm"
                                    autoFocus
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowNewToken(v => !v)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white/70"
                                >
                                    {showNewToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </button>
                            </div>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    onClick={() => { setShowChangeToken(false); setNewToken(""); setShowNewToken(false); }}
                                    className="text-[11px] text-white/40 hover:text-white/60 transition-colors"
                                >
                                    Cancelar
                                </button>
                                {newToken.trim().length > 0 && (
                                    <span className="text-[11px] text-amber-400/70">
                                        Se aplicará al guardar
                                    </span>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            )}

            <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right text-xs">Voz (STT)</Label>
                <div className="flex items-center gap-2 col-span-3">
                    <Switch
                        checked={!!formData.voice_enabled}
                        onCheckedChange={(v) => setFormData(prev => ({ ...prev, voice_enabled: v }))}
                    />
                    <span className="text-xs text-muted-foreground">Procesar notas de voz</span>
                </div>
            </div>

            <div className="grid grid-cols-4 items-center gap-4">
                <Label className="text-right text-xs">TTS</Label>
                <div className="flex items-center gap-2 col-span-3">
                    <Switch
                        checked={!!formData.tts_enabled}
                        onCheckedChange={(v) => setFormData(prev => ({ ...prev, tts_enabled: v }))}
                    />
                    <span className="text-xs text-muted-foreground">Responder por voz</span>
                </div>
            </div>

            {formData.voice_enabled && (
                <div className="grid grid-cols-4 items-center gap-4">
                    <Label className="text-right text-xs">Modelo STT</Label>
                    <Select disabled={loadingCatalog || sttModels.length === 0} value={unavailableSTT ? "" : formData.stt_provider || ""} onValueChange={v => setFormData(p => ({ ...p, stt_provider: v }))}>
                        <SelectTrigger className="col-span-3">
                            <SelectValue placeholder={loadingCatalog ? "Cargando modelos…" : unavailableSTT ? "Modelo actual no disponible" : "Selecciona modelo STT"} />
                        </SelectTrigger>
                        <SelectContent>
                            {sttGroups.map(group => (
                                <SelectGroup key={group.provider.id}>
                                    <SelectLabel className="sticky top-0 z-10 bg-popover">{group.provider.name}</SelectLabel>
                                    {group.models.map(model => (
                                        <SelectItem key={model.id} value={model.id} title={model.wire_id ?? model.id}>{model.name}</SelectItem>
                                    ))}
                                </SelectGroup>
                            ))}
                        </SelectContent>
                    </Select>
                    {!loadingCatalog && sttModels.length === 0 && (
                        <button type="button" onClick={openVoiceSettings} className="col-start-2 col-span-3 text-left text-xs text-muted-foreground underline">
                            No hay modelos STT disponibles. Ir a Providers → Voz
                        </button>
                    )}
                </div>
            )}

            {formData.tts_enabled && (
                <>
                    <div className="grid grid-cols-4 items-center gap-4">
                        <Label className="text-right text-xs">Modelo TTS</Label>
                        <Select
                            disabled={loadingCatalog || ttsModels.length === 0}
                            value={unavailableTTS ? "" : formData.tts_provider || ""}
                            onValueChange={value => {
                                setVoiceOptions(null);
                                setFormData(data => ({ ...data, tts_provider: value, tts_voice_id: "" }));
                            }}
                        >
                            <SelectTrigger className="col-span-3">
                                <SelectValue placeholder={loadingCatalog ? "Cargando modelos…" : unavailableTTS ? "Modelo actual no disponible" : "Selecciona modelo TTS"} />
                            </SelectTrigger>
                            <SelectContent>
                                {ttsGroups.map(group => (
                                    <SelectGroup key={group.provider.id}>
                                        <SelectLabel className="sticky top-0 z-10 bg-popover">{group.provider.name}</SelectLabel>
                                        {group.models.map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                                    </SelectGroup>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    {selectedTTSModel && (
                        <div className="grid grid-cols-4 items-center gap-4">
                            <Label className="text-right text-xs">Voz</Label>
                            <Select
                                value={voices.some(voice => voice.id === formData.tts_voice_id) ? formData.tts_voice_id : ""}
                                onValueChange={v => setFormData(p => ({ ...p, tts_voice_id: v }))}
                                disabled={loadingVoices || voices.length === 0}
                            >
                                <SelectTrigger className="col-span-3">
                                    <SelectValue placeholder={loadingVoices ? "Cargando voces…" : matchingVoices?.failed ? "No se pudieron cargar las voces" : voices.length ? "Selecciona una voz" : "Sin voces disponibles"} />
                                </SelectTrigger>
                                <SelectContent>
                                    {voices.map(v => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </div>
                    )}

                    {!loadingCatalog && ttsModels.length === 0 && (
                        <button type="button" onClick={openVoiceSettings} className="text-left text-xs text-muted-foreground underline">
                            No hay modelos TTS disponibles. Ir a Providers → Voz
                        </button>
                    )}
                </>
            )}

            {formData.type !== "webchat" && (
                <div className="grid grid-cols-4 items-start gap-4">
                    <Label className="text-right text-xs pt-2">Narración</Label>
                    <div className="col-span-3 space-y-1">
                        <Select
                            /* Legacy rows stored "new_messages"/"milestones"; the default is now "off". */
                            value={formData.step_delivery_mode === "off" || formData.step_delivery_mode === "all"
                                ? formData.step_delivery_mode
                                : "off"}
                            onValueChange={v => setFormData(p => ({ ...p, step_delivery_mode: v }))}
                        >
                            <SelectTrigger>
                                <SelectValue placeholder="Modo de narración" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="off">Sin narración</SelectItem>
                                <SelectItem value="milestones">Solo hitos</SelectItem>
                                <SelectItem value="all">Todo el detalle</SelectItem>
                            </SelectContent>
                        </Select>
                        <p className="text-[10px] text-white/30">
                            Cuántos mensajes de avance envía el agente mientras trabaja. "Todo el detalle" narra cada herramienta y puede generar decenas de mensajes por consulta.
                        </p>
                    </div>
                </div>
            )}


        </div>
    );

    // ─── footer buttons by step ───────────────────────────────────────────
    const canReconnect =
        selectedType === "whatsapp" ||
        selectedType === "webchat" ||
        !isUnconfigured ||
        (selectedType === "telegram" && botToken.trim().length > 10) ||
        (selectedType === "discord" && botToken.trim().length > 10 && appId.trim().length > 0);

    const renderFooter = () => {
        if (channel && step === "settings") {
            return (
                <>
                    <Button variant="outline" onClick={handleClose} disabled={isSaving}>Cancelar</Button>
                    <Button onClick={handleSaveSettings} disabled={isSaving}>
                        {isSaving ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />Guardando...</> : "Guardar Cambios"}
                    </Button>
                </>
            );
        }

        if (step === "reconnect") {
            return (
                <>
                    <Button variant="outline" onClick={handleClose}>Cancelar</Button>
                    <Button onClick={handleReconnect} disabled={isConnecting || !canReconnect}>
                        {isConnecting
                            ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />Conectando...</>
                            : isUnconfigured ? "Conectar" : "Reconectar"}
                    </Button>
                </>
            );
        }

        if (step === "type") {
            return (
                <>
                    <Button variant="outline" onClick={handleClose}>Cancelar</Button>
                    <Button onClick={() => setStep("credentials")}>Siguiente →</Button>
                </>
            );
        }

        if (step === "credentials") {
            return (
                <>
                    <Button variant="outline" onClick={() => setStep("type")}>← Atrás</Button>
                    <Button onClick={handleConnect} disabled={isConnecting || !canConnect}>
                        {isConnecting
                            ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />Conectando...</>
                            : "Conectar"}
                    </Button>
                </>
            );
        }

        if (step === "connecting") {
            return <Button variant="outline" onClick={handleClose}>Cancelar</Button>;
        }

        if (step === "qr") {
            return (
                <>
                    <Button variant="outline" size="sm" onClick={() => {
                        if (createdChannelId) pollStatus(selectedType, createdChannelId);
                    }}>
                        <RefreshCw className="h-3.5 w-3.5 mr-2" />
                        Actualizar QR
                    </Button>
                    <Button variant="outline" onClick={handleClose}>Cancelar</Button>
                </>
            );
        }

        if (step === "success") {
            return <Button onClick={handleClose}>Cerrar</Button>;
        }

        return null;
    };

    // ─── title by step ────────────────────────────────────────────────────
    const getTitle = () => {
        const titles: Record<Step, string> = {
            type: "Nuevo Canal",
            credentials: `Conectar ${selectedType.charAt(0).toUpperCase() + selectedType.slice(1)}`,
            reconnect: isUnconfigured
                ? `Configurar ${selectedType.charAt(0).toUpperCase() + selectedType.slice(1)}`
                : `Reconectar ${selectedType.charAt(0).toUpperCase() + selectedType.slice(1)}`,
            connecting: "Conectando...",
            qr: "Escanea el código QR",
            success: "¡Canal conectado!",
            settings: `Configurar ${channel?.type ?? "canal"}`,
        };
        return titles[step] ?? "Nuevo Canal";
    };

    if (!isOpen) return null;

    const footer = renderFooter();

    return (
        <div
            className="fixed inset-0 z-9999 bg-black/80 flex items-center justify-center p-4"
            onClick={handleClose}
        >
            {/*
              El ancho lo fija `max-w-[480px]`, con corchetes: `max-w-480px` (sin ellos)
              no es una clase de Tailwind y no generaba ninguna regla, así que la tarjeta
              quedaba en `w-full` + `mx-4` = 100% del viewport + 32px y se salía de la
              ventana por los dos lados. El padding va ahora en el overlay.

              La altura se limita al viewport y sólo scrollea el contenido: cabecera y
              botones quedan siempre visibles, que era el otro problema — con formularios
              largos (WhatsApp, QR) "Guardar Cambios" caía fuera de la pantalla.
            */}
            <div
                className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-[480px] flex-col hive-card border-white/10"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Close button */}
                <button
                    onClick={handleClose}
                    className="absolute right-4 top-4 z-20 text-white/40 hover:text-white transition-colors"
                >
                    <X className="h-4 w-4" />
                </button>

                {/* Header with glow */}
                <div className="shrink-0 p-6 border-b border-white/5 bg-white/5 relative overflow-hidden">
                    <div className="hive-glow-blob hive-glow-blob--blue -top-10 -right-10 h-32 w-32 opacity-20" />
                    <h2 className="text-xl font-black text-white uppercase tracking-tighter relative z-10 flex items-center gap-2">
                        <Settings className="h-4 w-4 text-blue-400" />
                        {getTitle()}
                    </h2>
                    <p className="text-xs text-white/40 font-medium mt-1 relative z-10">
                        {step === "settings"
                            ? "Ajusta el comportamiento y las opciones de voz del canal."
                            : step === "qr"
                                ? "Abre WhatsApp en tu teléfono y escanea el código para vincular el dispositivo."
                                : step === "reconnect"
                                    ? isUnconfigured
                                        ? "Ingresa las credenciales para activar este canal."
                                        : "Reconecta el canal con las credenciales existentes o actualízalas."
                                    : "Conecta un nuevo canal de comunicación a Hive."}
                    </p>
                </div>

                {/* Content */}
                <div className="min-h-0 flex-1 overflow-y-auto p-6">
                    {channel && step === "settings" ? renderSettingsContent() : renderNewChannelContent()}
                </div>

                {/* Footer */}
                {footer && (
                    <div className="shrink-0 border-t border-white/5 p-6 pt-4 flex gap-2">
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );
}
