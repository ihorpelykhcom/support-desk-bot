import type { Api, Context, InlineKeyboard, Keyboard } from 'grammy';
import type { ParseMode } from 'grammy/types';

function getErrorDescription(error: unknown): string {
  if (error && typeof error === 'object') {
    const err = error as { description?: string; message?: string };
    return err.description || err.message || String(error);
  }
  return String(error);
}

function isMessageNotModifiedError(error: unknown): boolean {
  return getErrorDescription(error).includes('message is not modified');
}

function isMessageNotEditableError(error: unknown): boolean {
  const description = getErrorDescription(error);
  return (
    description.includes("message can't be edited")
    || description.includes('message to edit not found')
    || description.includes('there is no text in the message to edit')
  );
}

export interface ReplyOptions {
  parse_mode?: ParseMode;
  reply_markup?: InlineKeyboard | Keyboard;
}

export async function safeEditOrReply(
  ctx: Context,
  text: string,
  options: ReplyOptions = {},
  { edit = true }: { edit?: boolean } = {},
): Promise<unknown> {
  if (edit && ctx.callbackQuery?.message) {
    try {
      return await ctx.editMessageText(text, options as Parameters<Context['editMessageText']>[1]);
    } catch (error) {
      if (isMessageNotModifiedError(error)) {
        return ctx.callbackQuery.message;
      }
      if (!isMessageNotEditableError(error)) {
        throw error;
      }
    }
  }
  return ctx.reply(text, options);
}

export async function safeAnswerCallback(
  ctx: Context,
  options?: Parameters<Context['answerCallbackQuery']>[0],
): Promise<void> {
  if (!ctx.callbackQuery) return;
  try {
    await ctx.answerCallbackQuery(options);
  } catch {
  }
}

export async function fetchTelegramPhotoAsDataUrl(
  api: Api,
  botToken: string,
  fileId: string,
): Promise<string | null> {
  const file = await api.getFile(fileId);
  if (!file.file_path) return null;
  const response = await fetch(`https://api.telegram.org/file/bot${botToken}/${file.file_path}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return null;
  const buffer = await response.arrayBuffer();
  // Guard against overly large images (> 4 MB)
  if (buffer.byteLength > 4 * 1024 * 1024) return null;
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  const contentType = response.headers.get('content-type') || 'image/jpeg';
  return `data:${contentType};base64,${btoa(binary)}`;
}
