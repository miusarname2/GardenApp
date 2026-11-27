import type { AgentToolName, LlmFunctionDeclaration } from '../types';

export interface GeminiPart {
  text?: string;
  thought?: boolean;
  inline_data?: {
    mime_type: string;
    data: string;
  };
  functionCall?: {
    name: AgentToolName;
    args?: Record<string, unknown>;
  };
  functionResponse?: {
    name: AgentToolName;
    response: Record<string, unknown>;
  };
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface LlmProxyRequest {
  systemInstruction: {
    parts: { text: string }[];
  };
  contents: GeminiContent[];
  tools: {
    functionDeclarations: LlmFunctionDeclaration[];
  }[];
  generationConfig: {
    temperature: number;
    maxOutputTokens: number;
  };
}

export interface LlmProxyResponse {
  text: string;
  functionCalls: { name: AgentToolName; args: Record<string, unknown> }[];
  rawModelContent: GeminiContent | null;
}

const REQUEST_TIMEOUT_MS = 45000;

export function getConfiguredProxyUrl(): string | null {
  const raw = process.env.EXPO_PUBLIC_AI_PROXY_URL?.trim();
  if (!raw) return null;
  if (!/^https?:\/\//i.test(raw)) return null;
  return raw;
}

export class ProxyTransportError extends Error {
  code: 'NO_PROXY' | 'RATE_LIMIT' | 'BLOCKED' | 'OFFLINE' | 'UNKNOWN';
  status?: number;

  constructor(
    message: string,
    code: ProxyTransportError['code'],
    status?: number,
  ) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export async function callAssistantProxy(
  request: LlmProxyRequest,
  signal?: AbortSignal,
): Promise<LlmProxyResponse> {
  const proxyUrl = getConfiguredProxyUrl();
  if (!proxyUrl) {
    throw new ProxyTransportError('Missing EXPO_PUBLIC_AI_PROXY_URL', 'NO_PROXY');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);

  try {
    const response = await fetch(proxyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const code =
        response.status === 429 || response.status === 503
          ? 'RATE_LIMIT'
          : 'UNKNOWN';
      throw new ProxyTransportError(
        data?.error || `HTTP ${response.status}`,
        code,
        response.status,
      );
    }

    if (data?.promptFeedback?.blockReason) {
      throw new ProxyTransportError(
        String(data.promptFeedback.blockReason),
        'BLOCKED',
      );
    }

    const candidateContent = data?.candidates?.[0]?.content as GeminiContent | undefined;
    const parts = Array.isArray(candidateContent?.parts) ? candidateContent.parts : [];

    const text = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text ?? '')
      .join('')
      .trim();

    const functionCalls = parts
      .filter((p): p is GeminiPart & { functionCall: NonNullable<GeminiPart['functionCall']> } =>
        Boolean(p.functionCall?.name),
      )
      .map((p) => ({
        name: p.functionCall.name,
        args: p.functionCall.args ?? {},
      }));

    return {
      text,
      functionCalls,
      rawModelContent: candidateContent ?? null,
    };
  } catch (err: any) {
    if (err instanceof ProxyTransportError) throw err;
    if (err?.name === 'AbortError') {
      throw new ProxyTransportError('Request aborted or timed out', 'OFFLINE');
    }
    throw new ProxyTransportError(err?.message || 'Network request failed', 'OFFLINE');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
