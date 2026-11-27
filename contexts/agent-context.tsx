import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { useSensorContext } from '@/contexts/sensor-context';
import { useSmartIrr } from '@/contexts/smartirr-context';
import { useWidgetPreferences } from '@/contexts/widget-preferences-context';
import { useTranslation } from '@/i18n';
import { continueAgentAfterHardwareAction, runAgentTurn } from '@/services/agent/core';
import {
  clearAgentHistory,
  DAILY_TURN_LIMIT,
  DailyUsageState,
  incrementDailyUsage,
  loadAgentHistory,
  loadDailyUsage,
  saveAgentHistory,
} from '@/services/agent/memory';
import { executeConfirmedHardwareAction } from '@/services/agent/tools';
import {
  sendLiveMultimodalTurn,
  speakAssistantText,
  stopAssistantSpeech,
} from '@/services/agent/transports/live-session-transport';
import type {
  AgentActionBridge,
  AgentMessage,
  AgentToolName,
  PendingHardwareAction,
  PendingToolContinuation,
} from '@/services/agent/types';

interface AgentContextValue {
  messages: AgentMessage[];
  pendingAction: PendingHardwareAction | null;
  isHistoryLoading: boolean;
  isProcessing: boolean;
  activeToolName: AgentToolName | null;
  errorMessage: string | null;
  dailyUsage: DailyUsageState;
  isUsageLimitReached: boolean;
  sendChatMessage: (text: string, imageUri?: string) => Promise<void>;
  sendLiveTurn: (params: {
    audioUri?: string;
    imageUri?: string;
    promptText?: string;
    speakReply?: boolean;
    onSpeechStart?: () => void;
    onSpeechEnd?: () => void;
  }) => Promise<void>;
  confirmPendingAction: () => Promise<void>;
  cancelPendingAction: () => Promise<void>;
  clearHistory: () => Promise<void>;
}

const AgentContext = createContext<AgentContextValue | null>(null);

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const { locale, t, strings } = useTranslation();
  const { preferences } = useWidgetPreferences();
  const { metrics, connectionStatus, isMockData } = useSensorContext();
  const {
    telemetry,
    config,
    liveSamples,
    dataSummary,
    syncState,
    hasControllerProtocol,
    lastIrrigationText,
    setMode,
    startManualWatering,
    stopWatering,
    saveConfig,
  } = useSmartIrr();

  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [pendingAction, setPendingAction] = useState<PendingHardwareAction | null>(null);
  const [isHistoryLoading, setIsHistoryLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [activeToolName, setActiveToolName] = useState<AgentToolName | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dailyUsage, setDailyUsage] = useState<DailyUsageState>(() => ({
    date: new Date().toISOString().slice(0, 10),
    count: 0,
  }));

  const messagesRef = useRef<AgentMessage[]>([]);
  const pendingContinuationRef = useRef<PendingToolContinuation | null>(null);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedHistory, loadedUsage] = await Promise.all([
        loadAgentHistory(),
        loadDailyUsage(),
      ]);
      if (!active) return;
      setMessages(loadedHistory);
      setDailyUsage(loadedUsage);
      setIsHistoryLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const bridge = useMemo<AgentActionBridge>(
    () => ({
      locale,
      plantName: preferences.plantName,
      plantSpecies: preferences.plantSpecies,
      connectionStatus,
      isMockData,
      hasControllerProtocol,
      metrics,
      telemetry,
      config,
      liveSamples,
      dataSummary,
      syncState,
      lastIrrigationText,
      setMode,
      startManualWatering,
      stopWatering,
      saveConfig,
    }),
    [
      config,
      connectionStatus,
      dataSummary,
      hasControllerProtocol,
      isMockData,
      lastIrrigationText,
      liveSamples,
      locale,
      metrics,
      preferences.plantName,
      preferences.plantSpecies,
      saveConfig,
      setMode,
      startManualWatering,
      stopWatering,
      syncState,
      telemetry,
    ],
  );

  const appendMessages = useCallback((nextItems: AgentMessage[]) => {
    const updated = [...messagesRef.current, ...nextItems];
    messagesRef.current = updated;
    setMessages(updated);
    void saveAgentHistory(updated);
  }, []);

  const isUsageLimitReached = dailyUsage.count >= DAILY_TURN_LIMIT;

  const sendChatMessage = useCallback(
    async (rawText: string, imageUri?: string) => {
      const trimmed = rawText.trim();
      if ((!trimmed && !imageUri) || isProcessing) return;

      if (dailyUsage.count >= DAILY_TURN_LIMIT) {
        setErrorMessage(
          t('assistant.errors.usageLimitReached', { limit: DAILY_TURN_LIMIT }),
        );
        return;
      }

      setErrorMessage(null);
      setIsProcessing(true);
      setActiveToolName(null);
      pendingContinuationRef.current = null;
      setPendingAction(null);

      const userMsg: AgentMessage = {
        id: `usr-${Date.now()}`,
        role: 'user',
        text: trimmed || strings.assistant.chat.photoAttachedLabel,
        imageUri,
        source: 'chat',
        createdAt: new Date().toISOString(),
      };

      const historyBeforeTurn = messagesRef.current;
      appendMessages([userMsg]);

      try {
        const result = await runAgentTurn(
          {
            text: trimmed,
            imageUri,
            source: 'chat',
            history: historyBeforeTurn,
            bridge,
          },
          (toolName) => setActiveToolName(toolName),
        );

        const nextUsage = await incrementDailyUsage();
        setDailyUsage(nextUsage);

        if (result.pendingAction) {
          setPendingAction(result.pendingAction);
          pendingContinuationRef.current = result.continuation ?? null;
        }

        const assistantMsg: AgentMessage = {
          id: `ast-${Date.now()}`,
          role: 'assistant',
          text: result.assistantText,
          source: 'chat',
          createdAt: new Date().toISOString(),
          toolNames: result.usedTools.length > 0 ? result.usedTools : undefined,
          isError: Boolean(result.errorCode),
        };
        appendMessages([assistantMsg]);

        if (
          result.errorCode &&
          result.errorCode !== 'NO_PROXY' &&
          result.errorCode !== 'OFFLINE'
        ) {
          setErrorMessage(result.assistantText);
        }
      } catch {
        setErrorMessage(strings.assistant.errors.unknown);
      } finally {
        setIsProcessing(false);
        setActiveToolName(null);
      }
    },
    [appendMessages, bridge, dailyUsage.count, isProcessing, strings, t],
  );

  const sendLiveTurn = useCallback(
    async (params: {
      audioUri?: string;
      imageUri?: string;
      promptText?: string;
      speakReply?: boolean;
      onSpeechStart?: () => void;
      onSpeechEnd?: () => void;
    }) => {
      if (isProcessing) return;

      if (dailyUsage.count >= DAILY_TURN_LIMIT) {
        const limitMsg = t('assistant.errors.usageLimitReached', { limit: DAILY_TURN_LIMIT });
        setErrorMessage(limitMsg);
        if (params.speakReply) {
          speakAssistantText(limitMsg, locale, {
            onStart: params.onSpeechStart,
            onDone: params.onSpeechEnd,
          });
        }
        return;
      }

      setErrorMessage(null);
      setIsProcessing(true);
      setActiveToolName(null);
      pendingContinuationRef.current = null;
      setPendingAction(null);

      const userLabel =
        params.promptText?.trim() ||
        (params.audioUri && params.imageUri
          ? strings.assistant.live.voiceAndCameraTurnLabel
          : params.audioUri
            ? strings.assistant.live.voiceTurnLabel
            : strings.assistant.live.cameraTurnLabel);

      const userMsg: AgentMessage = {
        id: `usr-live-${Date.now()}`,
        role: 'user',
        text: userLabel,
        imageUri: params.imageUri,
        source: 'live',
        createdAt: new Date().toISOString(),
      };

      const historyBeforeTurn = messagesRef.current;
      appendMessages([userMsg]);

      try {
        const result = await sendLiveMultimodalTurn({
          audioUri: params.audioUri,
          imageUri: params.imageUri,
          promptText: params.promptText,
          history: historyBeforeTurn,
          bridge,
          onToolActivity: (toolName) => setActiveToolName(toolName),
        });

        const nextUsage = await incrementDailyUsage();
        setDailyUsage(nextUsage);

        if (result.pendingAction) {
          setPendingAction(result.pendingAction);
          pendingContinuationRef.current = result.continuation ?? null;
        }

        const assistantMsg: AgentMessage = {
          id: `ast-live-${Date.now()}`,
          role: 'assistant',
          text: result.assistantText,
          source: 'live',
          createdAt: new Date().toISOString(),
          toolNames: result.usedTools.length > 0 ? result.usedTools : undefined,
          isError: Boolean(result.errorCode),
        };
        appendMessages([assistantMsg]);

        if (params.speakReply) {
          speakAssistantText(result.assistantText, locale, {
            onStart: params.onSpeechStart,
            onDone: params.onSpeechEnd,
          });
        }
      } catch {
        setErrorMessage(strings.assistant.errors.unknown);
      } finally {
        setIsProcessing(false);
        setActiveToolName(null);
      }
    },
    [appendMessages, bridge, dailyUsage.count, isProcessing, locale, strings, t],
  );

  const confirmPendingAction = useCallback(async () => {
    if (!pendingAction || pendingAction.status !== 'pending') return;

    const executing: PendingHardwareAction = { ...pendingAction, status: 'executing' };
    const continuation = pendingContinuationRef.current;
    pendingContinuationRef.current = null;
    setPendingAction(executing);

    const result = await executeConfirmedHardwareAction(executing, bridge);
    const localResultText = result.ok
      ? t('assistant.actions.executedSuccess', { result: result.message })
      : t('assistant.actions.executedFailed', { error: result.message });

    if (!continuation) {
      appendMessages([
        {
          id: `sys-act-${Date.now()}`,
          role: 'assistant',
          text: localResultText,
          source: 'chat',
          createdAt: new Date().toISOString(),
          isError: !result.ok,
        },
      ]);
      setPendingAction(null);
      return;
    }

    setPendingAction(null);
    setIsProcessing(true);
    try {
      const followUp = await continueAgentAfterHardwareAction({
        continuation,
        toolOutput: JSON.stringify({
          status: result.ok ? 'executed' : 'failed',
          result: result.message,
        }),
        bridge,
        onToolActivity: (toolName) => setActiveToolName(toolName),
      });

      if (followUp.pendingAction) {
        setPendingAction(followUp.pendingAction);
        pendingContinuationRef.current = followUp.continuation ?? null;
      }

      appendMessages([
        {
          id: `sys-act-${Date.now()}`,
          role: 'assistant',
          text: followUp.errorCode ? localResultText : followUp.assistantText,
          source: 'chat',
          createdAt: new Date().toISOString(),
          toolNames: followUp.usedTools.length > 0 ? followUp.usedTools : undefined,
          isError: !result.ok,
        },
      ]);
    } catch {
      appendMessages([
        {
          id: `sys-act-${Date.now()}`,
          role: 'assistant',
          text: localResultText,
          source: 'chat',
          createdAt: new Date().toISOString(),
          isError: !result.ok,
        },
      ]);
    } finally {
      setIsProcessing(false);
      setActiveToolName(null);
    }
  }, [appendMessages, bridge, pendingAction, t]);

  const cancelPendingAction = useCallback(async () => {
    if (!pendingAction) return;
    const continuation = pendingContinuationRef.current;
    pendingContinuationRef.current = null;
    setPendingAction(null);

    if (!continuation) {
      appendMessages([
        {
          id: `sys-cancel-${Date.now()}`,
          role: 'assistant',
          text: strings.assistant.actions.cancelledMessage,
          source: 'chat',
          createdAt: new Date().toISOString(),
        },
      ]);
      return;
    }

    setIsProcessing(true);
    try {
      const followUp = await continueAgentAfterHardwareAction({
        continuation,
        toolOutput: 'cancelada por el usuario',
        bridge,
        onToolActivity: (toolName) => setActiveToolName(toolName),
      });

      appendMessages([
        {
          id: `sys-cancel-${Date.now()}`,
          role: 'assistant',
          text: followUp.errorCode
            ? strings.assistant.actions.cancelledMessage
            : followUp.assistantText,
          source: 'chat',
          createdAt: new Date().toISOString(),
          toolNames: followUp.usedTools.length > 0 ? followUp.usedTools : undefined,
        },
      ]);
    } catch {
      appendMessages([
        {
          id: `sys-cancel-${Date.now()}`,
          role: 'assistant',
          text: strings.assistant.actions.cancelledMessage,
          source: 'chat',
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsProcessing(false);
      setActiveToolName(null);
    }
  }, [appendMessages, bridge, pendingAction, strings.assistant.actions.cancelledMessage]);

  const clearHistory = useCallback(async () => {
    await stopAssistantSpeech();
    await clearAgentHistory();
    pendingContinuationRef.current = null;
    messagesRef.current = [];
    setMessages([]);
    setPendingAction(null);
    setErrorMessage(null);
  }, []);

  const value = useMemo<AgentContextValue>(
    () => ({
      messages,
      pendingAction,
      isHistoryLoading,
      isProcessing,
      activeToolName,
      errorMessage,
      dailyUsage,
      isUsageLimitReached,
      sendChatMessage,
      sendLiveTurn,
      confirmPendingAction,
      cancelPendingAction,
      clearHistory,
    }),
    [
      activeToolName,
      cancelPendingAction,
      clearHistory,
      confirmPendingAction,
      dailyUsage,
      errorMessage,
      isHistoryLoading,
      isProcessing,
      isUsageLimitReached,
      messages,
      pendingAction,
      sendChatMessage,
      sendLiveTurn,
    ],
  );

  return <AgentContext.Provider value={value}>{children}</AgentContext.Provider>;
}

export function useAgent() {
  const ctx = useContext(AgentContext);
  if (!ctx) {
    throw new Error('useAgent must be used within an AgentProvider.');
  }
  return ctx;
}
