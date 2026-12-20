import { InlineKeyboard } from 'grammy';
import type { Bot, Context } from 'grammy';
import { escapeHtml, truncatePlainText } from '../../shared/html.ts';
import { safeAnswerCallback, safeEditOrReply } from '../../shared/telegram.ts';
import type { DeskService } from './service.ts';

export async function renderCannedAdmin(ctx: Context, deskService: DeskService, edit = true): Promise<void> {
  const templates = await deskService.listAllCanned();
  const lines = templates.map(
    (t) => `${t.active ? '🟢' : '⚪️'} #${t.id} <b>${escapeHtml(t.label)}</b>\n<i>${escapeHtml(truncatePlainText(t.text, 90))}</i>`,
  );
  const text = [
    '⚡ <b>Швидкі шаблони відповідей</b>',
    '<i>Плейсхолдери:</i> <code>{name}</code>, <code>{ticket_id}</code>',
    '',
    lines.length ? lines.join('\n\n') : 'Шаблонів ще немає.',
  ].join('\n');

  const keyboard = new InlineKeyboard();
  for (const t of templates) {
    keyboard
      .text(`${t.active ? '🟢' : '⚪️'} ${truncatePlainText(t.label, 30)}`, `desk:canned_toggle:${t.id}`)
      .text('🗑', `desk:canned_del:${t.id}`)
      .row();
  }
  keyboard.text('➕ Додати шаблон', 'desk:canned_add').text('← Панель', 'desk:overview');

  await safeEditOrReply(ctx, text, { parse_mode: 'HTML', reply_markup: keyboard }, { edit });
}

export function registerCannedAdminHandlers(
  bot: Bot,
  { deskService, isAdmin }: { deskService: DeskService; isAdmin: (ctx: Context) => boolean },
): void {
  bot.callbackQuery('desk:canned_admin', async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await safeAnswerCallback(ctx);
    await renderCannedAdmin(ctx, deskService, true);
  });

  bot.callbackQuery(/^desk:canned_toggle:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await deskService.toggleCanned(Number(ctx.match[1]));
    await safeAnswerCallback(ctx, { text: 'Статус шаблону оновлено.' });
    await renderCannedAdmin(ctx, deskService, true);
  });

  bot.callbackQuery(/^desk:canned_del:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await deskService.deleteCanned(Number(ctx.match[1]));
    await safeAnswerCallback(ctx, { text: 'Шаблон видалено.' });
    await renderCannedAdmin(ctx, deskService, true);
  });

  bot.callbackQuery('desk:canned_add', async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await deskService.saveCannedDraft(ctx.from.id, 'label', null);
    await safeAnswerCallback(ctx);
    await safeEditOrReply(
      ctx,
      '➕ <b>Новий шаблон (крок 1/2)</b>\n\nВведіть коротку назву кнопки (до 60 символів):',
      {
        parse_mode: 'HTML',
        reply_markup: new InlineKeyboard().text('❌ Скасувати', 'desk:leave'),
      },
      { edit: true },
    );
  });
}
