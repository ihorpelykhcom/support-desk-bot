import type { Api, InlineKeyboard } from 'grammy';
import type { ParseMode } from 'grammy/types';
import type { WaitUntilFn } from './types.ts';

export interface NotifyAdminsOptions {
  waitUntil?: WaitUntilFn;
  parseMode?: ParseMode;
  replyMarkup?: InlineKeyboard;
}

export function notifyAdmins(
  api: Api,
  adminIds: Iterable<string>,
  text: string,
  { waitUntil, parseMode, replyMarkup }: NotifyAdminsOptions = {},
): Promise<void> {
  const ids = [...adminIds];
  if (!ids.length) return Promise.resolve();

  const options: { parse_mode?: ParseMode; reply_markup?: InlineKeyboard } = {};
  if (parseMode) options.parse_mode = parseMode;
  if (replyMarkup) options.reply_markup = replyMarkup;

  const task = Promise.allSettled(
    ids.map((adminId) => api.sendMessage(adminId, text, options)),
  ).then((outcomes) => {
    outcomes.forEach((outcome, index) => {
      if (outcome.status === 'rejected') {
        console.error(JSON.stringify({
          event: 'admin_notification_failed',
          adminId: ids[index],
          error: String(outcome.reason),
        }));
      }
    });
  });

  if (typeof waitUntil === 'function') {
    waitUntil(task);
    return Promise.resolve();
  }
  return task;
}
