import { translate, type SupportedLocale } from '@/i18n';
import {
  isAiProxyConfigured,
  type AiProxyMessage,
  type AiProxyToolDefinition,
} from './ai-proxy-client';
import { ImageTooLargeError, prepareImageForAgent } from './image-utils';
import { buildBoundedContextHistory } from './memory';
import { buildAgentSystemPrompt } from './system-prompt';
import {
  AGENT_TOOL_DECLARATIONS,
  executeReadTool,
  isHardwareTool,
  validateAndPrepareHardwareAction,
} from './tools';
import { callAssistantProxy, ProxyTransportError } from './transports/llm-proxy-transport';
import type {
  AgentActionBridge,
  AgentToolName,
  AgentTurnInput,
  AgentTurnResult,
  HardwareToolName,
  LlmFunctionDeclaration,
  PendingHardwareAction,
  PendingToolContinuation,
} from './types';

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

function toJsonSchemaTools(declarations: LlmFunctionDeclaration[]): AiProxyToolDefinition[] {
  return declarations.map((decl) => {
    const properties: Record<string, Record<string, unknown>> = {};
    for (const [key, prop] of Object.entries(decl.parameters.properties)) {
      properties[key] = {
        type: prop.type.toLowerCase(),
        description: prop.description,
        ...(prop.enum ? { enum: prop.enum } : {}),
      };
    }

    return {
      name: decl.name,
      description: decl.description,
      parameters: {
        type: 'object',
        properties,
        ...(decl.parameters.required ? { required: decl.parameters.required } : {}),
      },
    };
  });
}

const PROXY_TOOL_DEFINITIONS = toJsonSchemaTools(AGENT_TOOL_DECLARATIONS);

function mapProxyErrorToTurnResult(
  err: unknown,
  locale: SupportedLocale,
  usedTools: AgentToolName[],
  hasAttachedImage: boolean,
): AgentTurnResult {
  if (err instanceof ImageTooLargeError) {
    return {
      assistantText: translate(locale, 'assistant.errors.imageTooLarge'),
      usedTools,
      errorCode: 'PAYLOAD_TOO_LARGE',
    };
  }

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
    if (err.code === 'PAYLOAD_TOO_LARGE') {
      return {
        assistantText: translate(
          locale,
          hasAttachedImage ? 'assistant.errors.imageTooLarge' : 'assistant.errors.networkError',
        ),
        usedTools,
        errorCode: 'PAYLOAD_TOO_LARGE',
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
      assistantText: translate(locale, 'assistant.errors.proxyNotConfigured'),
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

async function executeProxyToolLoop(params: {
  locale: SupportedLocale;
  systemPrompt: string;
  conversation: AiProxyMessage[];
  usedTools: AgentToolName[];
  bridge: AgentActionBridge;
  image?: { mime_type: 'image/jpeg'; data_base64: string };
  signal?: AbortSignal;
  onToolActivity?: (toolName: AgentToolName) => void;
}): Promise<AgentTurnResult> {
  const { locale, systemPrompt, conversation, usedTools, bridge, image, signal, onToolActivity } =
    params;

  let lastText = '';

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const response = await callAssistantProxy(
      {
        language: locale,
        system: systemPrompt,
        messages: conversation,
        tools: PROXY_TOOL_DEFINITIONS,
        ...(round === 0 && image ? { image } : {}),
      },
      signal,
    );

    if (response.text) {
      lastText = response.text;
    }

    conversation.push({
      role: 'assistant',
      ...(response.text ? { content: response.text } : {}),
      ...(response.tool_calls.length > 0 ? { tool_calls: response.tool_calls } : {}),
    });

    if (response.tool_calls.length === 0) {
      return {
        assistantText:
          cleanAssistantReply(lastText) || translate(locale, 'assistant.errors.emptyResponse'),
        usedTools,
      };
    }

    let pendingAction: PendingHardwareAction | undefined;
    let pendingCallId: string | undefined;
    let pendingToolName: HardwareToolName | undefined;

    for (const call of response.tool_calls) {
      usedTools.push(call.name);
      onToolActivity?.(call.name);

      if (isHardwareTool(call.name)) {
        if (pendingAction) {
          conversation.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.name,
            content: JSON.stringify({
              status: 'deferred',
              message: 'Only one hardware confirmation can run at a time.',
            }),
          });
          continue;
        }

        const validation = validateAndPrepareHardwareAction(call.name, call.arguments, bridge);
        if (validation.ok) {
          pendingAction = validation.action;
          pendingCallId = call.id;
          pendingToolName = call.name;
        } else {
          conversation.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.name,
            content: JSON.stringify({
              status: 'rejected',
              error: validation.errorMessage,
            }),
          });
        }
      } else {
        const toolData = executeReadTool(call.name, call.arguments, bridge);
        conversation.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content: JSON.stringify(toolData),
        });
      }
    }

    if (pendingAction && pendingCallId && pendingToolName) {
      const continuation: PendingToolContinuation = {
        conversation: conversation.map((item) => ({ ...item })),
        pendingCallId,
        pendingToolName,
        usedTools: [...usedTools],
        locale,
      };

      return {
        assistantText:
          cleanAssistantReply(lastText) || pendingAction.summary,
        usedTools,
        pendingAction,
        continuation,
      };
    }
  }

  return {
    assistantText:
      cleanAssistantReply(lastText) || translate(locale, 'assistant.errors.emptyResponse'),
    usedTools,
  };
}

export async function runAgentTurn(
  input: AgentTurnInput,
  onToolActivity?: (toolName: AgentToolName) => void,
): Promise<AgentTurnResult> {
  const { bridge, history, text, imageUri, audioBase64, signal } = input;
  const locale = bridge.locale;

  if (!isAiProxyConfigured()) {
    return {
      assistantText: translate(locale, 'assistant.errors.proxyNotConfigured'),
      usedTools: [],
      errorCode: 'NO_PROXY',
    };
  }

  const trimmedText = text?.trim() || '';
  const userContent =
    trimmedText ||
    (audioBase64
      ? translate(locale, 'assistant.live.audioTurnInstruction')
      : imageUri
        ? translate(locale, 'assistant.chat.defaultImagePrompt')
        : '');

  if (!userContent && !imageUri) {
    return {
      assistantText: translate(locale, 'assistant.errors.emptyTurn'),
      usedTools: [],
      errorCode: 'UNKNOWN',
    };
  }

  const boundedHistory = buildBoundedContextHistory(history);
  const conversation: AiProxyMessage[] = boundedHistory.map((msg) => ({
    role: msg.role === 'user' ? 'user' : 'assistant',
    content: msg.text,
  }));
  conversation.push({
    role: 'user',
    content: userContent,
  });

  const usedTools: AgentToolName[] = [];

  try {
    const preparedImage = imageUri ? await prepareImageForAgent(imageUri) : undefined;

    return await executeProxyToolLoop({
      locale,
      systemPrompt: buildAgentSystemPrompt(locale),
      conversation,
      usedTools,
      bridge,
      image: preparedImage
        ? { mime_type: preparedImage.mimeType, data_base64: preparedImage.base64 }
        : undefined,
      signal,
      onToolActivity,
    });
  } catch (err) {
    return mapProxyErrorToTurnResult(err, locale, usedTools, Boolean(imageUri));
  }
}

export async function continueAgentAfterHardwareAction(params: {
  continuation: PendingToolContinuation;
  toolOutput: string;
  bridge: AgentActionBridge;
  signal?: AbortSignal;
  onToolActivity?: (toolName: AgentToolName) => void;
}): Promise<AgentTurnResult> {
  const { continuation, toolOutput, bridge, signal, onToolActivity } = params;
  const locale = bridge.locale;
  const usedTools = [...continuation.usedTools];

  if (!isAiProxyConfigured()) {
    return {
      assistantText: translate(locale, 'assistant.errors.proxyNotConfigured'),
      usedTools,
      errorCode: 'NO_PROXY',
    };
  }

  const conversation: AiProxyMessage[] = [
    ...continuation.conversation,
    {
      role: 'tool',
      tool_call_id: continuation.pendingCallId,
      name: continuation.pendingToolName,
      content: toolOutput,
    },
  ];

  try {
    return await executeProxyToolLoop({
      locale,
      systemPrompt: buildAgentSystemPrompt(locale),
      conversation,
      usedTools,
      bridge,
      signal,
      onToolActivity,
    });
  } catch (err) {
    return mapProxyErrorToTurnResult(err, locale, usedTools, false);
  }
}
