import {
  AiProxyError,
  getAiProxyBaseUrl,
  postChatCompletion,
  type AiProxyChatRequest,
  type AiProxyChatResponse,
} from '../ai-proxy-client';

export const getConfiguredProxyUrl = getAiProxyBaseUrl;

export type ProxyErrorCode =
  | 'NO_PROXY'
  | 'UNAUTHORIZED'
  | 'RATE_LIMIT'
  | 'PAYLOAD_TOO_LARGE'
  | 'BLOCKED'
  | 'OFFLINE'
  | 'UNKNOWN';

export class ProxyTransportError extends Error {
  code: ProxyErrorCode;
  status?: number;

  constructor(message: string, code: ProxyErrorCode, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function mapAiProxyError(err: AiProxyError): ProxyTransportError {
  switch (err.code) {
    case 'NO_PROXY':
      return new ProxyTransportError(err.message, 'NO_PROXY', err.status);
    case 'UNAUTHORIZED':
      return new ProxyTransportError(err.message, 'UNAUTHORIZED', err.status);
    case 'RATE_LIMIT':
      return new ProxyTransportError(err.message, 'RATE_LIMIT', err.status);
    case 'PAYLOAD_TOO_LARGE':
      return new ProxyTransportError(err.message, 'PAYLOAD_TOO_LARGE', err.status);
    case 'BLOCKED':
      return new ProxyTransportError(err.message, 'BLOCKED', err.status);
    case 'TIMEOUT':
    case 'UPSTREAM_ERROR':
    case 'OFFLINE':
      return new ProxyTransportError(err.message, 'OFFLINE', err.status);
    default:
      return new ProxyTransportError(err.message, 'UNKNOWN', err.status);
  }
}

export async function callAssistantProxy(
  request: AiProxyChatRequest,
  signal?: AbortSignal,
): Promise<AiProxyChatResponse> {
  try {
    return await postChatCompletion(request, signal);
  } catch (err) {
    if (err instanceof AiProxyError) {
      throw mapAiProxyError(err);
    }
    throw new ProxyTransportError(
      err instanceof Error ? err.message : 'Network request failed',
      'OFFLINE',
    );
  }
}
