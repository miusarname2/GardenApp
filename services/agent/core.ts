import { translate } from '@/i18n';
import { prepareImageForAgent } from './image-utils';
import { buildBoundedContextHistory } from './memory';
import { buildAgentSystemPrompt } from './system-prompt';
import {
  AGENT_TOOL_DECLARATIONS,
  executeReadTool,
  isHardwareTool,
  validateAndPrepareHardwareAction,
} from './tools';
import type {
  AgentToolName,
  AgentTurnInput,
  AgentTurnResult,
  PendingHardwareAction,
} from './types';
import {
  callAssistantProxy,
  GeminiContent,
  GeminiPart,
  getConfiguredProxyUrl,
  ProxyTransportError,
} from './transports/llm-proxy-transport';

const MAX_TOOL_ROUNDS = 4;

/**
 * Strips markdown formatting & decorative emojis (adapted from Bases/Agrobot-Ai-main `limpiar`)
 * so replies render cleanly in chat bubbles and read smoothly via TTS.
 */
export function cleanAssistantReply(text: string): string {
  return text
    .replace(/```[a-z]*|```/gi, '')
    .replace(/\*\*|__|\*/g, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function runAgentTurn(
  input: AgentTurnInput,
  onToolActivity?: (toolName: AgentToolName) => void,
): Promise<AgentTurnResult> {
  const { bridge, history, text, imageUri, audioBase64, audioMimeType, signal } = input;
  const locale = bridge.locale;

  if (!getConfiguredProxyUrl()) {
    return {
      assistantText: translate(locale, 'assistant.errors.proxyNotConfigured'),
      usedTools: [],
      errorCode: 'NO_PROXY',
    };
  }

  const systemInstruction = {
    parts: [{ text: buildAgentSystemPrompt(locale) }],
  };

  const boundedHistory = buildBoundedContextHistory(history);
  const contents: GeminiContent[] = boundedHistory.map((msg) => ({
    role: msg.role === 'user' ? 'user' : 'model',
    parts: [{ text: msg.text }],
  }));

  const currentParts: GeminiPart[] = [];
  if (text && text.trim().length > 0) {
    currentParts.push({ text: text.trim() });
  } else if (audioBase64) {
    currentParts.push({
      text: translate(locale, 'assistant.live.audioTurnInstruction'),
    });
  } else if (imageUri) {
    currentParts.push({
      text: translate(locale, 'assistant.chat.defaultImagePrompt'),
    });
  }

  if (imageUri) {
    const prepared = await prepareImageForAgent(imageUri);
    currentParts.push({
      inline_data: {
        mime_type: prepared.mimeType,
        data: prepared.base64,
      },
    });
  }

  if (audioBase64 && audioMimeType) {
    currentParts.push({
      inline_data: {
        mime_type: audioMimeType,
        data: audioBase64,
      },
    });
  }

  if (currentParts.length === 0) {
    return {
      assistantText: translate(locale, 'assistant.errors.emptyTurn'),
      usedTools: [],
      errorCode: 'UNKNOWN',
    };
  }

  contents.push({ role: 'user', parts: currentParts });

  const usedTools: AgentToolName[] = [];
  let pendingAction: PendingHardwareAction | undefined;

  try {
    let lastText = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const response = await callAssistantProxy(
        {
          systemInstruction,
          contents,
          tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }],
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: 1024,
          },
        },
        signal,
      );

      if (response.text) {
        lastText = response.text;
      }

      if (response.functionCalls.length === 0) {
        return {
          assistantText:
            cleanAssistantReply(lastText) || translate(locale, 'assistant.errors.emptyResponse'),
          usedTools,
          pendingAction,
        };
      }

      if (response.rawModelContent) {
        contents.push(response.rawModelContent);
      }

      const functionResponseParts: GeminiPart[] = [];

      for (const call of response.functionCalls) {
        usedTools.push(call.name);
        onToolActivity?.(call.name);

        if (isHardwareTool(call.name)) {
          const validation = validateAndPrepareHardwareAction(call.name, call.args, bridge);
          if (validation.ok) {
            pendingAction = validation.action;
            functionResponseParts.push({
              functionResponse: {
                name: call.name,
                response: {
                  status: 'awaiting_user_confirmation',
                  summary: validation.action.summary,
                  note: 'Do not claim the action ran yet. Ask the user to tap Confirm on screen.',
                },
              },
            });
          } else {
            functionResponseParts.push({
              functionResponse: {
                name: call.name,
                response: {
                  status: 'rejected',
                  error: validation.errorMessage,
                },
              },
            });
          }
        } else {
          const toolData = executeReadTool(call.name, call.args, bridge);
          functionResponseParts.push({
            functionResponse: {
              name: call.name,
              response: toolData,
            },
          });
        }
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });
    }

    return {
      assistantText:
        cleanAssistantReply(lastText) || translate(locale, 'assistant.errors.emptyResponse'),
      usedTools,
      pendingAction,
    };
  } catch (err) {
    if (err instanceof ProxyTransportError) {
      if (err.code === 'NO_PROXY') {
        return {
          assistantText: translate(locale, 'assistant.errors.proxyNotConfigured'),
          usedTools,
          errorCode: 'NO_PROXY',
        };
      }
      if (err.code === 'RATE_LIMIT') {
        return {
          assistantText: translate(locale, 'assistant.errors.rateLimited'),
          usedTools,
          errorCode: 'RATE_LIMIT',
        };
      }
      if (err.code === 'BLOCKED') {
        return {
          assistantText: translate(locale, 'assistant.errors.blocked'),
          usedTools,
          errorCode: 'BLOCKED',
        };
      }
      return {
        assistantText: translate(locale, 'assistant.errors.networkError'),
        usedTools,
        errorCode: 'OFFLINE',
      };
    }

    return {
      assistantText: translate(locale, 'assistant.errors.unknown'),
      usedTools,
      errorCode: 'UNKNOWN',
    };
  }
}
