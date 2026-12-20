import type { Api } from 'grammy';
import { isPermanentTelegramError } from '../../shared/media.ts';
import { nowSeconds } from '../../shared/time.ts';
import type { AppConfig } from '../../shared/types.ts';
import type { DeskRepository } from '../desk/repository.ts';
import { csatKeyboard } from './keyboards.ts';
import type { TicketRepository } from './repository.ts';

export interface ScheduledJobsDeps {
  ticketRepository: Pick<
    TicketRepository,
    'listTicketsNeedingReminder' | 'claimReminder' | 'clearReminderSent' | 'listTicketsToAutoClose' | 'close'
  >;
  deskRepository: Pick<DeskRepository, 'clearActiveTicketForAll'>;
  config: Pick<AppConfig, 'autoCloseHours'>;
}

export async function runScheduledTicketJobs(
  api: Api,
  { ticketRepository, deskRepository, config }: ScheduledJobsDeps,
): Promise<void> {
  const now = nowSeconds();
  const closeCutoff = now - config.autoCloseHours * 3600;
  const reminderCutoff = now - Math.floor((config.autoCloseHours * 3600) / 2);

  const needReminder = await ticketRepository.listTicketsNeedingReminder(reminderCutoff, closeCutoff);
  for (const ticket of needReminder) {
    const claimed = await ticketRepository.claimReminder(ticket.id);
    if (!claimed) continue;

    try {
      await api.sendMessage(
        ticket.telegram_id,
        `🔔 Нагадуємо про ваше звернення <b>#${ticket.id}</b>. Якщо питання ще актуальне — напишіть у цей чат, інакше тікет буде закрито автоматично.`,
        { parse_mode: 'HTML' },
      );
    } catch (error) {
      if (!isPermanentTelegramError(error)) {
        await ticketRepository.clearReminderSent(ticket.id).catch(() => {});
      }
      console.error(JSON.stringify({
        event: 'ticket_reminder_failed',
        ticketId: ticket.id,
        permanent: isPermanentTelegramError(error),
        error: String(error),
      }));
    }
  }

  const toClose = await ticketRepository.listTicketsToAutoClose(closeCutoff);
  for (const ticket of toClose) {
    await ticketRepository.close(ticket.id);
    await deskRepository.clearActiveTicketForAll(ticket.id);
    try {
      await api.sendMessage(
        ticket.telegram_id,
        `✅ Звернення <b>#${ticket.id}</b> закрито через відсутність активності. Будемо вдячні за оцінку якості підтримки:`,
        { parse_mode: 'HTML', reply_markup: csatKeyboard(ticket.id) },
      );
    } catch (error) {
      console.error(JSON.stringify({ event: 'ticket_autoclose_notify_failed', ticketId: ticket.id, error: String(error) }));
    }
  }
}
