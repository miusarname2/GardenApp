import * as Speech from 'expo-speech';
import type { SupportedLocale } from '@/i18n';
import { readAudioFileAsBase64 } from '../image-utils';
import { runAgentTurn } from '../core';
import type { AgentActionBridge, AgentMessage, AgentToolName, AgentTurnResult } from '../types';

/**
 * Normalizes text for natural TTS output (adapted from `limpiarParaVoz` in Bases/Agrobot-Ai-main).
 */
export function sanitizeForSpeech(text: string): string {
  return String(text)
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/[*#_`~>]/g, '')
    .replace(/(^|\n)\s*[-•]\s+/g, '$1')
    .replace(/\n+/g, '. ')
    .replace(/([.:])\s*\./g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function speakAssistantText(
  text: string,
  locale: SupportedLocale,
  callbacks?: {
    onStart?: () => void;
    onDone?: () => void;
    onError?: () => void;
  },
): void {
  const clean = sanitizeForSpeech(text);
  if (!clean) {
    callbacks?.onDone?.();
    return;
  }

  void Speech.stop();
  callbacks?.onStart?.();

  Speech.speak(clean, {
    language: locale === 'en' ? 'en-US' : 'es-ES',
    rate: 0.98,
    pitch: 1.0,
    onDone: callbacks?.onDone,
    onStopped: callbacks?.onDone,
    onError: callbacks?.onError ?? callbacks?.onDone,
  });
}

export async function stopAssistantSpeech(): Promise<void> {
  try {
    await Speech.stop();
  } catch {
    // Ignore stop errors
  }
}

export async function sendLiveMultimodalTurn(params: {
  audioUri?: string;
  imageUri?: string;
  promptText?: string;
  history: AgentMessage[];
  bridge: AgentActionBridge;
  onToolActivity?: (toolName: AgentToolName) => void;
}): Promise<AgentTurnResult> {
  let audioBase64: string | undefined;
  let audioMimeType: string | undefined;

  if (params.audioUri) {
    const audio = await readAudioFileAsBase64(params.audioUri);
    audioBase64 = audio.base64;
    audioMimeType = audio.mimeType;
  }

  return runAgentTurn(
    {
      text: params.promptText,
      imageUri: params.imageUri,
      audioBase64,
      audioMimeType,
      source: 'live',
      history: params.history,
      bridge: params.bridge,
    },
    params.onToolActivity,
  );
}
