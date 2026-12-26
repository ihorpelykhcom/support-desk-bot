export interface SharedAIMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<{
        type: 'text' | 'image_url';
        text?: string;
        image_url?: { url: string };
      }>;
}

export interface SharedAIChatRequest {
  bot: string;
  userId?: string;
  model?: string;
  messages: SharedAIMessage[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  enableThinking?: boolean;
}

export interface SharedAIChatResponse {
  content: string;
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface BackendAIConfig {
  backendApiUrl?: string;
  internalApiSecret?: string;
}

/**
 * Calls the centralized Go API AI gateway (POST /v1/ai/chat).
 * Returns null if BACKEND_API_URL is not configured so callers can fall back if needed.
 */
export async function callBackendAI(
  cfg: BackendAIConfig,
  req: SharedAIChatRequest,
  timeoutMs = 35_000,
): Promise<SharedAIChatResponse | null> {
  const baseUrl = cfg.backendApiUrl?.trim().replace(/\/+$/, '');
  if (!baseUrl) return null;

  const secret = cfg.internalApiSecret?.trim() ?? '';
  if (!secret) {
    throw new Error('INTERNAL_API_SECRET is required when BACKEND_API_URL is set');
  }

  const response = await fetch(`${baseUrl}/v1/ai/chat`, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'content-type': 'application/json',
      'X-Internal-Secret': secret,
    },
    body: JSON.stringify(req),
  });

  const data = (await response.json().catch(() => ({}))) as Partial<SharedAIChatResponse> & {
    error?: { message?: string };
  };

  if (!response.ok) {
    const detail = data?.error?.message || `HTTP ${response.status}`;
    throw new Error(`Backend AI gateway failed: ${detail}`);
  }

  if (!data.content) {
    throw new Error('Empty response from backend AI gateway');
  }

  return {
    content: data.content,
    model: data.model || '',
    usage: data.usage,
  };
}
