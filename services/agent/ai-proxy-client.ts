import type { AgentToolName } from './types';

export type AiProxyRole = 'user' | 'assistant' | 'tool';

export interface AiProxyToolCall {
  id: string;
  name: AgentToolName;
  arguments: Record<string, unknown>;
}

export interface AiProxyMessage {
  role: AiProxyRole;
  content?: string;
  tool_calls?: AiProxyToolCall[];
  tool_call_id?: string;
  name?: AgentToolName;
}

export interface AiProxyToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface AiProxyImagePayload {
  mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
  data_base64: string;
}

export interface AiProxyChatRequest {
  language: 'es' | 'en';
  system: string;
  messages: AiProxyMessage[];
  tools: AiProxyToolDefinition[];
  image?: AiProxyImagePayload;
}

export interface AiProxyChatResponse {
  text: string | null;
  tool_calls: AiProxyToolCall[];
  finish_reason: 'stop' | 'tool_calls' | 'length' | 'blocked';
}

export type AiProxyErrorCode =
  | 'NO_PROXY'
  | 'UNAUTHORIZED'
  | 'RATE_LIMIT'
  | 'PAYLOAD_TOO_LARGE'
  | 'BAD_REQUEST'
  | 'BLOCKED'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'OFFLINE';

const CHAT_TIMEOUT_MS = 15_000;
const HEALTH_TIMEOUT_MS = 8_000;

export function getAiProxyBaseUrl(): string | null {
  const raw = process.env.EXPO_PUBLIC_AI_PROXY_URL?.trim();
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) return null;
  return raw.replace(/\/+$/, '');
}

export function getAiProxyToken(): string | null {
  const raw = process.env.EXPO_PUBLIC_AI_PROXY_TOKEN?.trim();
  return raw || null;
}

export function isAiProxyConfigured(): boolean {
  return Boolean(getAiProxyBaseUrl());
}

export class AiProxyError extends Error {
  code: AiProxyErrorCode;
  status?: number;

  constructor(code: AiProxyErrorCode, message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function buildAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const token = getAiProxyToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function mapHttpError(status: number, errorCode?: string, message?: string): AiProxyError {
  if (status === 401 || errorCode === 'unauthorized') {
    return new AiProxyError('UNAUTHORIZED', message || 'Unauthorized', status);
  }
  if (status === 429 || status === 503 || errorCode === 'rate_limited') {
    return new AiProxyError('RATE_LIMIT', message || 'Rate limited', status);
  }
  if (status === 413 || errorCode === 'payload_too_large') {
    return new AiProxyError('PAYLOAD_TOO_LARGE', message || 'Payload too large', status);
  }
  if (status === 504 || errorCode === 'timeout') {
    return new AiProxyError('TIMEOUT', message || 'Upstream timeout', status);
  }
  if (status === 400 || errorCode === 'bad_request') {
    return new AiProxyError('BAD_REQUEST', message || 'Bad request', status);
  }
  return new AiProxyError('UPSTREAM_ERROR', message || `HTTP ${status}`, status);
}

export async function checkAiProxyHealth(signal?: AbortSignal): Promise<boolean> {
  const baseUrl = getAiProxyBaseUrl();
  if (!baseUrl) return false;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);

  try {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const data = (await response.json().catch(() => null)) as { status?: string } | null;
    return data?.status === 'ok';
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function postChatCompletion(
  payload: AiProxyChatRequest,
  signal?: AbortSignal,
): Promise<AiProxyChatResponse> {
  const baseUrl = getAiProxyBaseUrl();
  if (!baseUrl) {
    throw new AiProxyError('NO_PROXY', 'AI proxy is not configured');
  }

  const controller = new AbortController();
  let didTimeout = false;
  const timeout = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, CHAT_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort);

  try {
    const response = await fetch(`${baseUrl}/v1/chat`, {
      method: 'POST',
      headers: buildAuthHeaders(),
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => null)) as
      | (Partial<AiProxyChatResponse> & { error?: { code?: string; message?: string } })
      | null;

    if (!response.ok) {
      throw mapHttpError(response.status, data?.error?.code, data?.error?.message);
    }

    const toolCalls: AiProxyToolCall[] = Array.isArray(data?.tool_calls)
      ? data.tool_calls
          .filter(
            (tc): tc is AiProxyToolCall =>
              Boolean(tc && typeof tc.id === 'string' && typeof tc.name === 'string'),
          )
          .map((tc) => ({
            id: tc.id,
            name: tc.name,
            arguments:
              tc.arguments && typeof tc.arguments === 'object' ? tc.arguments : {},
          }))
      : [];

    const finishReason = data?.finish_reason ?? 'stop';

    if (finishReason === 'blocked') {
      throw new AiProxyError('BLOCKED', 'Response blocked by safety policy');
    }

    return {
      text: typeof data?.text === 'string' ? data.text : null,
      tool_calls: toolCalls,
      finish_reason: finishReason,
    };
  } catch (err) {
    if (err instanceof AiProxyError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AiProxyError(
        didTimeout ? 'TIMEOUT' : 'OFFLINE',
        didTimeout ? 'Request timed out' : 'Request aborted',
      );
    }
    throw new AiProxyError(
      'OFFLINE',
      err instanceof Error ? err.message : 'Network request failed',
    );
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}
