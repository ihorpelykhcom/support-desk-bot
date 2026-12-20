import { InlineKeyboard } from 'grammy';
import type { Bot, Context } from 'grammy';
import { escapeHtml, truncatePlainText } from '../../shared/html.ts';
import { safeAnswerCallback } from '../../shared/telegram.ts';
import type { AppConfig, TicketListFilter } from '../../shared/types.ts';
import { registerCannedAdminHandlers } from './canned-views.ts';
import { registerDeskInputHandlers } from './input-handlers.ts';
import type { DeskService } from './service.ts';
import { registerDeskTicketActions } from './ticket-actions.ts';
import { createDeskViews } from './views.ts';

export interface DeskHandlerDeps {
  deskService: DeskService;
  config: AppConfig;
}

export function registerDeskHandlers(bot: Bot, { deskService, config }: DeskHandlerDeps): void {
  const isAdmin = (ctx: Context): boolean => config.adminIds.has(String(ctx.from?.id));
  const views = createDeskViews(deskService, config);

  bot.command(['admin', 'desk'], async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.reply('Команда доступна лише оператору / адміністратору.');
      return;
    }
    await views.renderOverview(ctx, false);
  });

  bot.command('cancel', async (ctx) => {
    if (!isAdmin(ctx) || !ctx.from) return;
    await deskService.clearSession(ctx.from.id);
    await ctx.reply('Поточну дію скасовано.');
    await views.renderOverview(ctx, false);
  });

  bot.command('find', async (ctx) => {
    if (!isAdmin(ctx)) return;
    const query = ctx.match?.trim() ?? '';
    if (!query) {
      await ctx.reply('Використання: <code>/find &lt;id|@username|текст&gt;</code>', { parse_mode: 'HTML' });
      return;
    }
    const matches = await deskService.searchTickets(query);
    if (!matches.length) {
      await ctx.reply(`Нічого не знайдено за запитом «${escapeHtml(query)}».`, { parse_mode: 'HTML' });
      return;
    }
    const lines = matches.map((t) => {
      const user = t.username ? `@${escapeHtml(t.username)}` : `<code>${escapeHtml(t.telegram_id)}</code>`;
      const summary = t.ai_summary ? ` — <i>${escapeHtml(truncatePlainText(t.ai_summary, 70))}</i>` : '';
      return `<b>#${t.id}</b> [${t.priority}] · ${user}${summary}`;
    });
    const keyboard = new InlineKeyboard();
    matches.forEach((t, i) => {
      keyboard.text(`#${t.id}`, `desk:view:${t.id}:open:0`);
      if ((i + 1) % 4 === 0) keyboard.row();
    });
    await ctx.reply(`🔎 <b>Результати пошуку (${matches.length}):</b>\n\n${lines.join('\n')}`, {
      parse_mode: 'HTML',
      reply_markup: keyboard,
    });
  });

  bot.command('tag', async (ctx) => {
    if (!isAdmin(ctx)) return;
    const raw = ctx.match?.trim() ?? '';
    const spaceIdx = raw.indexOf(' ');
    const ticketId = Number(spaceIdx === -1 ? raw : raw.slice(0, spaceIdx));
    const tags = spaceIdx === -1 ? '' : raw.slice(spaceIdx + 1).trim();
    if (!Number.isInteger(ticketId) || ticketId <= 0) {
      await ctx.reply('Використання: <code>/tag &lt;ticket_id&gt; тег1,тег2</code>', { parse_mode: 'HTML' });
      return;
    }
    const updated = await deskService.setTicketTags(ticketId, tags);
    await ctx.reply(updated ? `🔖 Теги тікета #${ticketId} оновлено.` : `Тікет #${ticketId} не знайдено.`);
  });

  bot.callbackQuery('desk:overview', async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await safeAnswerCallback(ctx);
    await views.renderOverview(ctx, true);
  });

  bot.callbackQuery(/^desk:list:(waiting|open|closed):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await safeAnswerCallback(ctx);
    await views.renderTicketList(ctx, ctx.match[1] as TicketListFilter, Number(ctx.match[2]), true);
  });

  bot.callbackQuery(/^desk:view:(\d+):(waiting|open|closed):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await safeAnswerCallback(ctx);
    await views.renderTicketDetail(ctx, Number(ctx.match[1]), ctx.match[2] as TicketListFilter, Number(ctx.match[3]), true);
  });

  registerDeskTicketActions(bot, { deskService, views, isAdmin });
  registerCannedAdminHandlers(bot, { deskService, isAdmin });
  registerDeskInputHandlers(bot, { deskService, views, isAdmin });
}
