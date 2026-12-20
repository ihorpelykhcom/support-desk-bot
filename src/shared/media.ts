import type { Api, InlineKeyboard, Keyboard } from 'grammy';
import type { Message } from 'grammy/types';
import type { MediaType } from './types.ts';
import { formatCaptionHtml, safeHtmlChunk, TELEGRAM_CAPTION_LIMIT, TELEGRAM_MESSAGE_LIMIT } from './html.ts';

export interface ExtractedMedia {
  mediaType: MediaType;
  fileId: string | null;
  caption: string;
}

export function extractMediaFromMessage(message: Message | undefined): ExtractedMedia {
  if (!message) return { mediaType: null, fileId: null, caption: '' };
  if ('photo' in message && message.photo?.length) {
    const largest = message.photo[message.photo.length - 1];
    return { mediaType: 'photo', fileId: largest.file_id, caption: message.caption?.trim() || '' };
  }
  if ('document' in message && message.document) {
    return {
      mediaType: 'document',
      fileId: message.document.file_id,
      caption: message.caption?.trim() || message.document.file_name || '',
    };
  }
  if ('voice' in message && message.voice) {
    return { mediaType: 'voice', fileId: message.voice.file_id, caption: message.caption?.trim() || '' };
  }
  if ('video' in message && message.video) {
    return {
      mediaType: 'video',
      fileId: message.video.file_id,
      caption: message.caption?.trim() || message.video.file_name || '',
    };
  }
  return {
    mediaType: null,
    fileId: null,
    caption: 'text' in message ? (message.text?.trim() || '') : '',
  };
}

export interface SendMediaOrTextInput {
  text?: string;
  mediaType?: MediaType;
  fileId?: string | null;
  replyMarkup?: InlineKeyboard | Keyboard;
}

export async function sendMediaOrText(
  api: Api,
  chatId: number | string,
  prefixHtml: string,
  { text = '', mediaType = null, fileId = null, replyMarkup }: SendMediaOrTextInput,
): Promise<void> {
  const caption = formatCaptionHtml(prefixHtml, text, TELEGRAM_CAPTION_LIMIT);
  const baseOptions = { caption, parse_mode: 'HTML' as const, ...(replyMarkup ? { reply_markup: replyMarkup } : {}) };

  if (mediaType === 'photo' && fileId) {
    await api.sendPhoto(chatId, fileId, baseOptions);
    return;
  }
  if (mediaType === 'document' && fileId) {
    await api.sendDocument(chatId, fileId, baseOptions);
    return;
  }
  if (mediaType === 'voice' && fileId) {
    await api.sendVoice(chatId, fileId, baseOptions);
    return;
  }
  if (mediaType === 'video' && fileId) {
    await api.sendVideo(chatId, fileId, baseOptions);
    return;
  }

  const maxBodyLen = Math.max(100, TELEGRAM_MESSAGE_LIMIT - prefixHtml.length - 1);
  const chunks = safeHtmlChunk(text, maxBodyLen);
  if (!chunks.length) {
    await api.sendMessage(chatId, prefixHtml, { parse_mode: 'HTML', reply_markup: replyMarkup });
    return;
  }

  for (let i = 0; i < chunks.length; i += 1) {
    const isLast = i === chunks.length - 1;
    const messageText = i === 0 ? `${prefixHtml}\n${chunks[i]}` : chunks[i];
    await api.sendMessage(chatId, messageText, {
      parse_mode: 'HTML',
      ...(isLast && replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
  }
}

export function isPermanentTelegramError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { error_code?: number; description?: string; message?: string };
  const code = err.error_code;
  if (code === 403) return true;
  const text = `${err.description ?? ''} ${err.message ?? ''}`.toLowerCase();
  return (
    text.includes('bot was blocked')
    || text.includes('user is deactivated')
    || text.includes('chat not found')
  );
}
