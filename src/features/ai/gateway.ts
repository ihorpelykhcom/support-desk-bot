import { callBackendAI } from '../../shared/ai-client.ts';
import type {
  AiGateway,
  AiSupportReply,
  AppConfig,
  GenerateSupportReplyInput,
  MessageRow,
} from '../../shared/types.ts';

const AI_TIMEOUT_MS = 25_000;

type ChatMessageContent =
  | string
  | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>;

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: ChatMessageContent;
}

export function parseAiJsonResponse(rawContent: unknown): AiSupportReply {
  const cleaned = String(rawContent ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  const jsonMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = jsonMatch ? jsonMatch[1].trim() : cleaned;

  try {
    const parsed = JSON.parse(candidate) as {
      answer?: unknown;
      escalate?: unknown;
      category?: unknown;
      summary?: unknown;
    };
    if (parsed && typeof parsed.answer === 'string' && parsed.answer.trim()) {
      return {
        answer: parsed.answer.trim(),
        escalate: Boolean(parsed.escalate),
        category: typeof parsed.category === 'string' ? parsed.category.trim().slice(0, 60) : null,
        summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 240) : null,
      };
    }
  } catch {
  }

  return {
    answer: cleaned || 'Вибачте, не вдалося сформувати відповідь. Спробуйте перефразувати питання або покличте оператора.',
    escalate: false,
    category: null,
    summary: null,
  };
}

export function createNvidiaAiGateway(config: AppConfig): AiGateway {
  async function chatCompletion(
    messages: ChatMessage[],
    { maxTokens = 900, temperature = 0.3 }: { maxTokens?: number; temperature?: number } = {},
  ): Promise<string> {
    if (!config.backendApiUrl && !config.nvidiaApiKey) {
      throw new Error('BACKEND_API_URL or NVIDIA_API_KEY is required');
    }

    const backendResp = await callBackendAI(
      config,
      {
        bot: 'support-desk-bot',
        model: config.aiModel,
        messages,
        temperature,
        topP: 0.9,
        maxTokens,
        enableThinking: false,
      },
      AI_TIMEOUT_MS,
    );
    if (backendResp) {
      return backendResp.content;
    }

    const response = await fetch(`${config.aiBaseUrl}/chat/completions`, {
      method: 'POST',
      signal: AbortSignal.timeout(AI_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${config.nvidiaApiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: config.aiModel,
        messages,
        temperature,
        top_p: 0.9,
        max_tokens: maxTokens,
        stream: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
      detail?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    if (!response.ok) {
      const detail = data?.error?.message || data?.detail || `HTTP ${response.status}`;
      throw new Error(`NVIDIA AI request failed: ${detail}`);
    }

    const content = data?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('NVIDIA AI returned an empty response');
    }
    return content;
  }

  return {
    isConfigured: () => Boolean(config.backendApiUrl || config.nvidiaApiKey),

    async generateSupportReply({ kbArticles, history, userText, imageDataUrl }: GenerateSupportReplyInput): Promise<AiSupportReply> {
      const kbContext = kbArticles.length
        ? kbArticles.map((a) => `[${a.category}] ${a.title}\n${a.content}`).join('\n\n')
        : 'База знань порожня.';

      const systemPrompt = [
        `Ти — ШІ-асистент служби підтримки сервісу «${config.serviceName}».`,
        'Відповідай ввічливо, лаконічно і по суті українською мовою (або мовою клієнта).',
        'Спирайся СТРОГО на наведену нижче Базу знань. Не вигадуй ціни, умови чи функції, яких немає в Базі знань.',
        'Якщо клієнт просить повернення коштів, відновлення 2FA, скаржиться на акаунт, або відповіді немає в Базі знань — встанови "escalate": true і коротко поясни, що передаєш звернення живому оператору.',
        'Якщо клієнт надіслав скріншот/фото — уважно прочитай текст/помилку на зображенні й допоможи згідно з Базою знань.',
        'Поверни ТІЛЬКИ валідний JSON без зайвого тексту у форматі:',
        '{"answer":"...","escalate":false,"category":"Назва категорії","summary":"Коротке резюме проблеми в 1 речення"}',
        '',
        '=== БАЗА ЗНАНЬ ===',
        kbContext,
      ].join('\n');

      const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt }];
      for (const msg of history.slice(-8)) {
        if (!msg.text) continue;
        messages.push({
          role: msg.sender_role === 'client' ? 'user' : 'assistant',
          content: msg.text,
        });
      }

      if (imageDataUrl) {
        messages.push({
          role: 'user',
          content: [
            { type: 'text', text: userText || 'Поясни, що на цьому скріншоті, і допоможи вирішити проблему.' },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        });
      } else {
        messages.push({ role: 'user', content: userText });
      }

      const raw = await chatCompletion(messages, { maxTokens: 900, temperature: 0.25 });
      return parseAiJsonResponse(raw);
    },

    async summarizeConversation(
      history: Array<Pick<MessageRow, 'sender_role' | 'text' | 'media_type'>>,
    ): Promise<string | null> {
      if (!config.nvidiaApiKey || !history.length) return null;
      const transcript = history
        .slice(-10)
        .map((m) => `${m.sender_role}: ${m.text || `[${m.media_type || 'медіа'}]`}`)
        .join('\n');

      try {
        const raw = await chatCompletion([
          {
            role: 'system',
            content: 'Склади дуже коротке резюме звернення клієнта для оператора підтримки (1–2 речення українською, без форматування).',
          },
          { role: 'user', content: transcript },
        ], { maxTokens: 160, temperature: 0.2 });

        return String(raw).replace(/<think>[\s\S]*?<\/think>/gi, '').trim().slice(0, 280);
      } catch {
        return null;
      }
    },
  };
}
