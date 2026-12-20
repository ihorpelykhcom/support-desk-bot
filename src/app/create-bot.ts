import { Bot } from 'grammy';
import { createNvidiaAiGateway } from '../features/ai/gateway.ts';
import { createCannedRepository } from '../features/desk/canned-repository.ts';
import { registerDeskHandlers } from '../features/desk/handlers.ts';
import { createDeskRepository } from '../features/desk/repository.ts';
import { createDeskService } from '../features/desk/service.ts';
import { createKbRepository } from '../features/kb/repository.ts';
import { registerClientHandlers } from '../features/tickets/handlers.ts';
import { mainMenuKeyboard } from '../features/tickets/keyboards.ts';
import { createTicketRepository } from '../features/tickets/repository.ts';
import { createSupportService } from '../features/tickets/service.ts';
import { safeAnswerCallback } from '../shared/telegram.ts';
import type { AppConfig, WaitUntilFn } from '../shared/types.ts';

export interface CreateBotOptions {
  botInfo?: Bot['botInfo'] | null;
  waitUntil?: WaitUntilFn;
}

export function createBot(config: AppConfig, { botInfo, waitUntil }: CreateBotOptions = {}) {
  const bot = new Bot(config.botToken, botInfo ? { botInfo } : undefined);
  const kbRepository = createKbRepository(config.db);
  const ticketRepository = createTicketRepository(config.db);
  const deskRepository = createDeskRepository(config.db);
  const cannedRepository = createCannedRepository(config.db);
  const aiGateway = createNvidiaAiGateway(config);

  const supportService = createSupportService({
    ticketRepository,
    kbRepository,
    deskRepository,
    aiGateway,
    config,
  });
  const deskService = createDeskService({
    deskRepository,
    ticketRepository,
    kbRepository,
    cannedRepository,
  });

  registerDeskHandlers(bot, { deskService, config });
  registerClientHandlers(bot, { supportService, config, waitUntil });

  bot.catch(async (error) => {
    console.error(JSON.stringify({
      event: 'telegram_update_failed',
      updateId: error.ctx?.update?.update_id,
      error: String(error.error),
    }));
    const ctx = error.ctx;
    if (!ctx) return;
    await safeAnswerCallback(ctx, { text: 'Сталася помилка. Спробуйте ще раз.' });
    try {
      await ctx.reply('Вибачте, сталася тимчасова помилка. Спробуйте ще раз або натисніть /start.', {
        reply_markup: mainMenuKeyboard(),
      });
    } catch {
    }
  });

  return { bot, supportService };
}
