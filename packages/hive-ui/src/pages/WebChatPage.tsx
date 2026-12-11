import { useTranslation } from "react-i18next";
import { useEffect, useCallback, useRef, useState } from "react";
import { useChatStore } from "@/stores/chatStore";
import { useConversationsStore } from "@/stores/conversationsStore";
import { useWebSocketStore } from "@/stores/useWebSocketStore";
import { useWebSocket } from "@/hooks/useWebSocket";
import { useUserStore } from "@/stores/userStore";
import { useGlobalConfigStore } from "@/stores/useGlobalConfigStore";
import { useChatStreaming } from "@/hooks/useChatStreaming";
import { useNarration } from "@/hooks/useNarration";
import { ChatHistory } from "@/modules/chat/ChatHistory";
import { ConversationList } from "@/modules/chat/ConversationList";
import { ChatInput, type ChatAttachment } from "@/modules/chat/ChatInput";
import { apiClient } from "@/lib/api";
import { getApiBaseUrl } from "@/lib/gateway-url";
import { generateId } from "@/lib/utils";
import { Bot, Volume2, VolumeX, AlertCircle, RefreshCw } from "lucide-react";

const WEBCHAT_HISTORY_LIMIT = 40;

export function WebChatPage() {
  const { t } = useTranslation("chat");
  const agentId = "main";
  const { messages, addMessage, setMessages, clearMessages, isLoading, currentSteps, streamingMessageId, connectionWarning, setConnectionWarning } = useChatStore();
  const { status, send, subscribe } = useWebSocket();
  const { currentUser, fetchUser } = useUserStore();
  const agents = useGlobalConfigStore((s) => s.agents);
  const fetchAgents = useGlobalConfigStore((s) => s.fetchAgents);
  // sessionId identifica el socket (y al usuario); threadId, la conversación
  // abierta. Antes eran lo mismo y por eso sólo existía una conversación posible.
  const sessionId = currentUser?.id || "default";
  const {
    activeId: threadId,
    conversations,
    isLoading: isLoadingConversations,
    fetchConversations,
    createConversation,
  } = useConversationsStore();
  const { handleStreamingChunk, handleReasoningChunk, handleAudioMessage, handleProgress, handleProcess, handleTyping, resetStreamingRef } = useChatStreaming(agentId, threadId ?? sessionId);
  const narration = useNarration();

  const isConnected = status === "connected";
  const isConnecting = status === "connecting";

  const coordinator = agents.find((a) => a.role === "coordinator" && a.enabled);
  const agentName = coordinator?.name ?? "Coordinador";

  useEffect(() => {
    if (!currentUser) fetchUser();
    if (agents.length === 0) fetchAgents();
    fetchConversations();
  }, []);

  // Primera visita (o después de borrar la última): siempre tiene que haber una
  // conversación abierta donde escribir.
  useEffect(() => {
    if (!isLoadingConversations && conversations.length === 0 && !threadId) {
      createConversation();
    }
  }, [isLoadingConversations, conversations.length, threadId, createConversation]);

  // Cada reconexión del socket vuelve a leer el historial: lo que el gateway
  // respondió mientras no había socket sólo existe en la base de datos.
  const [reconnects, setReconnects] = useState(0);
  const wasConnected = useRef(isConnected);
  useEffect(() => {
    if (isConnected && !wasConnected.current) setReconnects((n) => n + 1);
    wasConnected.current = isConnected;
  }, [isConnected]);

  // El historial se recarga al cambiar de conversación. clearMessages() primero:
  // el store persiste los últimos mensajes en localStorage y sin limpiarlo se vería
  // por un instante la conversación anterior dentro de la nueva. En una
  // reconexión de la misma conversación no se limpia, para no parpadear.
  const loadedThread = useRef<string | null>(null);
  useEffect(() => {
    if (!threadId) return;
    let cancelled = false;

    const fetchHistory = async () => {
      if (loadedThread.current !== threadId) clearMessages();
      loadedThread.current = threadId;
      try {
        const response = await apiClient<{ messages: any[] }>(
          `/api/chat/history?threadId=${encodeURIComponent(threadId)}&limit=${WEBCHAT_HISTORY_LIMIT}`
        );
        if (cancelled) return;
        if (response.messages) {
          const formattedMessages = response.messages
            .filter((m: any) => m.role === "user" || m.role === "assistant")
            .map((m: any) => ({
              id: m.id,
              conversationId: m.thread_id,
              type: (m.role === "user" ? "user" : "agent") as any,
              content: m.content,
              agentId,
              timestamp: m.created_at,
              ...(m.image && { image: { url: `${getApiBaseUrl()}${m.image}`, mimeType: m.imageMimeType } }),
            }));
          setMessages(formattedMessages);
          // Si la última palabra es del agente, el turno terminó aunque su
          // respuesta no haya llegado por el socket: sin esto la burbuja se
          // quedaba en "pensando" para siempre.
          if (formattedMessages.at(-1)?.type === "agent") {
            const chat = useChatStore.getState();
            chat.setLoading(false);
            chat.setStreamingMessageId(null);
            chat.clearSteps();
            resetStreamingRef();
          }
        }
      } catch (error) {
        console.error("Failed to fetch chat history:", error);
      }
    };
    fetchHistory();

    return () => { cancelled = true; };
  }, [threadId, agentId, setMessages, clearMessages, reconnects, resetStreamingRef]);

  // El gateway manda `type: "error"` cuando el turno no se puede procesar —el
  // caso típico es una nota de voz con el canal sin STT configurado o con la
  // transcripción fallando—. Nadie escuchaba ese evento: la burbuja se quedaba
  // en "Pensando" para siempre y el motivo sólo existía en los logs.
  const handleGatewayError = useCallback(
    (payload: { error?: string }) => {
      useChatStore.getState().setLoading(false);
      addMessage({
        id: generateId(),
        conversationId: threadId ?? sessionId,
        type: "error" as const,
        content: payload?.error || t("page.theGatewayCouldNot"),
        timestamp: new Date().toISOString(),
      });
    },
    [addMessage, sessionId, threadId]
  );

  useEffect(() => {
    const unsubMsg = subscribe("message", handleStreamingChunk);
    const unsubResp = subscribe("response", handleStreamingChunk);
    const unsubReasoning = subscribe("reasoning", handleReasoningChunk);
    const unsubAudio = subscribe("audio", handleAudioMessage);
    const unsubProgress = subscribe("progress", handleProgress);
    const unsubProcess = subscribe("process", handleProcess);
    const unsubTyping = subscribe("typing", handleTyping);
    const unsubError = subscribe("error", handleGatewayError);
    return () => {
      unsubMsg();
      unsubResp();
      unsubReasoning();
      unsubAudio();
      unsubProgress();
      unsubProcess();
      unsubTyping();
      unsubError();
    };
  }, [subscribe, handleStreamingChunk, handleReasoningChunk, handleAudioMessage, handleProgress, handleProcess, handleTyping, handleGatewayError]);

  useEffect(() => {
    if (isConnected) {
      setConnectionWarning(null);
    } else if (!isConnecting) {
      setConnectionWarning("Conexion perdida. Reconectando...");
    }
  }, [isConnected, isConnecting, setConnectionWarning]);

  const handleSendMessage = useCallback(
    (content: string, options?: { audio?: string, audioMimeType?: string, attachments?: ChatAttachment[] }) => {
      const messageId = generateId();
      narration.stop();

      const audioBase64 = options?.audio;
      const audioMimeType = options?.audioMimeType || "audio/webm";
      const attachments = options?.attachments;

      // Prepare local message for store
      const newMessage: any = {
        id: messageId,
        conversationId: threadId ?? sessionId,
        type: "user" as const,
        content,
        agentId,
        timestamp: new Date().toISOString(),
      };

      if (audioBase64) {
        newMessage.audio = { base64: audioBase64, mimeType: audioMimeType };
      }

      if (attachments && attachments.length > 0) {
        // For local storage, we can store multiple, but for the gateway we'll pick the first image and first document
        // matching the backend's current single-item structure.
        const firstImage = attachments.find(a => a.type === "image");
        const firstDoc = attachments.find(a => a.type === "document");

        if (firstImage) newMessage.image = { base64: firstImage.base64, mimeType: firstImage.mimeType, caption: firstImage.fileName };
        // La tarjeta solo muestra nombre y tipo: el contenido viaja en el payload, no se guarda en el mensaje local.
        if (firstDoc) newMessage.document = { mimeType: firstDoc.mimeType, fileName: firstDoc.fileName };
      }

      addMessage(newMessage);

      useChatStore.getState().setLoading(true);
      resetStreamingRef();

      if (isConnected) {
        if (audioBase64) {
          send({ type: "audio", audio: audioBase64, mimeType: audioMimeType, sessionId, threadId, timestamp: new Date().toISOString() });
        } else {
          // threadId dice en qué conversación escribir; sin él, el gateway usa la
          // más reciente del usuario.
          const payload: any = { type: "message", content, sessionId, threadId, timestamp: new Date().toISOString() };
          if (attachments && attachments.length > 0) {
            const firstImage = attachments.find(a => a.type === "image");
            const firstDoc = attachments.find(a => a.type === "document");
            if (firstImage) payload.image = { base64: firstImage.base64, mimeType: firstImage.mimeType, caption: firstImage.fileName };
            if (firstDoc) payload.document = { base64: firstDoc.base64, mimeType: firstDoc.mimeType, fileName: firstDoc.fileName };
          }
          send(payload);
        }
      } else {
        addMessage({
          id: generateId(),
          conversationId: threadId ?? sessionId,
          type: "error" as const,
          content: t("gatewayUnreachable"),
          timestamp: new Date().toISOString(),
        });
        useChatStore.getState().setLoading(false);
      }
    },
    [isConnected, sessionId, threadId, agentId, addMessage, send, narration, resetStreamingRef]
  );

  const handleNarrateMessage = useCallback(
    (text: string) => {
      if (narration.isSpeaking) {
        narration.stop();
      } else {
        narration.narrate(text);
      }
    },
    [narration]
  );

  return (
    <div className="flex-1 flex w-full min-h-0 bg-transparent overflow-hidden">
      <ConversationList />

      <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
      {/* ── Minimal Header ────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-4 py-3 shrink-0 z-10 bg-transparent border-b border-white/5">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-white font-manrope tracking-tight">{agentName}</span>
          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/5 border border-white/10">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isConnected ? "bg-emerald-500" : isConnecting ? "bg-amber-500 animate-pulse" : "bg-slate-400"
              }`}
            />
            <span className="text-[10px] font-medium text-white/50 uppercase tracking-wider">
              {isConnected ? t("status.connected") : isConnecting ? t("status.connecting") : t("status.disconnected")}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={narration.toggle}
          className={`h-8 w-8 rounded-full flex items-center justify-center transition-all ${
            narration.isEnabled
              ? "bg-blue-500/20 text-blue-400 hover:bg-blue-500/30"
              : "text-white/40 hover:text-white/70 hover:bg-white/5"
          }`}
          title={narration.isEnabled ? t("narration.disable") : t("narration.enable")}
          aria-label={narration.isEnabled ? t("narration.disable") : t("narration.enable")}
        >
          {narration.isEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </button>
      </div>
      {/* ── Connection Warning ────────────────────────────────────────── */}
      {connectionWarning && !isConnected && (
        <div className="flex items-center gap-2 px-4 py-2 bg-rose-50 border-b border-rose-100 shrink-0">
          <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0" />
          <span className="text-xs text-rose-600 flex-1 font-medium">{connectionWarning}</span>
          <button
            type="button"
            onClick={() => {
              const { connect } = useWebSocketStore.getState();
              if (currentUser?.id) connect(currentUser.id);
            }}
            className="flex items-center gap-1 text-[10px] font-bold text-rose-600 hover:text-rose-800 transition-colors uppercase tracking-wider"
          >
            <RefreshCw className="h-3 w-3" />
            {t("retry")}
          </button>
        </div>
      )}

      {/* ── Narration Active Indicator ─────────────────────────────────── */}
      {narration.isSpeaking && (
        <div className="flex items-center gap-2 px-4 py-2 bg-blue-500/10 border-b border-blue-500/20 shrink-0">
          <div className="flex gap-0.5">
            <span className="h-1.5 w-0.5 bg-blue-400 rounded-full animate-pulse" style={{ animationDelay: "0ms" }} />
            <span className="h-1.5 w-0.5 bg-blue-400 rounded-full animate-pulse" style={{ animationDelay: "150ms" }} />
            <span className="h-1.5 w-0.5 bg-blue-400 rounded-full animate-pulse" style={{ animationDelay: "300ms" }} />
          </div>
          <span className="text-[10px] text-blue-400 font-medium font-manrope">Narrando{narration.currentText ? `: ${narration.currentText}...` : "..."}</span>
          <button type="button" onClick={narration.stop} className="text-[10px] text-blue-500 hover:text-blue-300 ml-auto font-bold uppercase tracking-wider">
            {t("stop")}
          </button>
        </div>
      )}

      {/* ── Messages ────────────────────────────────────────────────── */}
      <ChatHistory
        messages={messages}
        isLoading={isLoading}
        currentSteps={currentSteps}
        streamingMessageId={streamingMessageId}
        userName={currentUser?.name ?? "Usuario"}
        agentName={agentName}
        onSuggestionClick={handleSendMessage}
        onNarrateMessage={narration.isEnabled ? handleNarrateMessage : undefined}
      />

      {/* ── Input ─────────────────────────────────────────────────────── */}
      <ChatInput
        onSendMessage={handleSendMessage}
        onStop={() => {
          if (isConnected) send({ type: "stop", sessionId, threadId });
        }}
        disabled={!isConnected && !isConnecting}
        isStreaming={isLoading}
      />
      </div>
    </div>
  );
}
