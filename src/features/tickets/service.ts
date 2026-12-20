import type { Api } from 'grammy';
import { isWithinWorkHours, nowSeconds } from '../../shared/time.ts';
import type { AiSupportReply, TelegramUserLike, TicketWithUser } from '../../shared/types.ts';
import { runScheduledTicketJobs } from './scheduled.ts';
import type {
  EscalateByClientResult,
  HandleClientMessageInput,
  HandleClientMessageResult,
  ResolveByClientResult,
  SupportServiceDeps,
} from './service-types.ts';

export type {
  EscalateByClientResult,
  HandleClientMessageInput,
  HandleClientMessageResult,
  ResolveByClientResult,
  SupportServiceDeps,
} from './service-types.ts';

export function createSupportService({
  ticketRepository,
  kbRepository,
  deskRepository,
  aiGateway,
  config,
}: SupportServiceDeps) {
  return {
    listFaq: () => kbRepository.listActive(),
    findFaqArticle: (id: number) => kbRepository.findById(id),
    listUserTickets: (telegramId: number | string) => ticketRepository.listForUser(telegramId),
    rateTicket: (ticketId: number, telegramId: number | string, rating: number) =>
      ticketRepository.rate(ticketId, telegramId, rating),
    getSupportMode: () => ticketRepository.getSupportMode(),

    async handleClientMessage({
      user,
      text = '',
      mediaType = null,
      fileId = null,
      imageDataUrl = null,
      onBeforeAiCall,
    }: HandleClientMessageInput): Promise<HandleClientMessageResult> {
      await ticketRepository.saveUser(user);

      const recentCount = await ticketRepository.countRecentClientMessages(user.id, nowSeconds() - 60);
      if (recentCount >= config.rateLimitPerMinute) {
        return { kind: 'rate_limited' };
      }

      const supportMode = await ticketRepository.getSupportMode();
      let ticket: TicketWithUser | null = await ticketRepository.findOpenForUser(user.id);
      let isNewTicket = false;

      if (!ticket) {
        const initialStatus = supportMode === 'operator_only' ? 'waiting_operator' : 'ai_active';
        const initialHandler = supportMode === 'operator_only' ? 'operator' : 'ai';
        ticket = await ticketRepository.create(user.id, { status: initialStatus, handledBy: initialHandler });
        isNewTicket = true;
      }

      const historyBefore = await ticketRepository.listRecentMessages(ticket.id, 10);
      await ticketRepository.addMessage(ticket.id, {
        senderRole: 'client',
        senderId: user.id,
        text,
        mediaType,
        fileId,
      });

      const withinWorkHours = isWithinWorkHours(config.timeZone, config.workHoursStart, config.workHoursEnd);

      if (ticket.status === 'in_progress' && ticket.assigned_operator_id) {
        return { kind: 'forward_to_operator', ticket, operatorId: ticket.assigned_operator_id };
      }

      if (ticket.status === 'waiting_operator') {
        return { kind: 'waiting_operator', ticket, isNewTicket, withinWorkHours };
      }

      if (!aiGateway.isConfigured()) {
        if (supportMode === 'ai_only') return { kind: 'ai_unavailable', ticket };
        await ticketRepository.escalateToOperator(ticket.id, {
          summary: text.slice(0, 200) || 'Звернення з медіафайлом',
        });
        const updated = (await ticketRepository.findById(ticket.id)) ?? ticket;
        return {
          kind: 'ai_escalated',
          ticket: updated,
          answer: 'ШІ-асистент тимчасово недоступний, тому я одразу передав ваше звернення оператору.',
          summary: updated.ai_summary,
          withinWorkHours,
        };
      }

      const kbArticles = await kbRepository.findRelevant(text, 5);
      if (onBeforeAiCall) {
        await onBeforeAiCall().catch(() => {});
      }
      let aiReply: AiSupportReply;
      try {
        aiReply = await aiGateway.generateSupportReply({
          kbArticles,
          history: historyBefore,
          userText: text,
          imageDataUrl,
        });
      } catch (error) {
        console.error(JSON.stringify({ event: 'ai_reply_failed', ticketId: ticket.id, error: String(error) }));
        if (supportMode === 'ai_only') return { kind: 'ai_unavailable', ticket };
        await ticketRepository.escalateToOperator(ticket.id, {
          summary: text.slice(0, 200) || 'Звернення клієнта (помилка ШІ)',
        });
        const updated = (await ticketRepository.findById(ticket.id)) ?? ticket;
        return {
          kind: 'ai_escalated',
          ticket: updated,
          answer: 'Зараз ШІ-асистент перевантажений. Я вже передав ваше звернення живому оператору.',
          summary: updated.ai_summary,
          withinWorkHours,
        };
      }

      await ticketRepository.recordAiTurn(ticket.id, { category: aiReply.category, summary: aiReply.summary });
      await ticketRepository.addMessage(ticket.id, { senderRole: 'ai', text: aiReply.answer });

      if (aiReply.escalate && supportMode !== 'ai_only') {
        await ticketRepository.escalateToOperator(ticket.id, {
          summary: aiReply.summary || text.slice(0, 200),
          category: aiReply.category,
        });
        const updated = (await ticketRepository.findById(ticket.id)) ?? ticket;
        return {
          kind: 'ai_escalated',
          ticket: updated,
          answer: aiReply.answer,
          summary: updated.ai_summary,
          withinWorkHours,
        };
      }

      return { kind: 'ai_replied', ticket, answer: aiReply.answer, supportMode };
    },

    async escalateByClient(user: TelegramUserLike, ticketId: number | null = null): Promise<EscalateByClientResult> {
      await ticketRepository.saveUser(user);
      const supportMode = await ticketRepository.getSupportMode();
      if (supportMode === 'ai_only') return { ok: false, reason: 'ai_only' };

      let ticket: TicketWithUser | null = ticketId
        ? await ticketRepository.findById(ticketId)
        : await ticketRepository.findOpenForUser(user.id);

      if (ticket && (String(ticket.telegram_id) !== String(user.id) || ticket.status === 'closed')) {
        ticket = null;
      }

      let alreadyWaiting = false;
      if (!ticket) {
        ticket = await ticketRepository.create(user.id, { status: 'waiting_operator', handledBy: 'operator' });
      } else if (ticket.status === 'in_progress') {
        return { ok: true, alreadyAssigned: true, ticket };
      } else if (ticket.status === 'waiting_operator') {
        alreadyWaiting = true;
      } else {
        const history = await ticketRepository.listRecentMessages(ticket.id, 10);
        const summary = ticket.ai_summary || (await aiGateway.summarizeConversation(history));
        await ticketRepository.escalateToOperator(ticket.id, { summary });
        ticket = (await ticketRepository.findById(ticket.id)) ?? ticket;
      }

      const withinWorkHours = isWithinWorkHours(config.timeZone, config.workHoursStart, config.workHoursEnd);
      return { ok: true, alreadyAssigned: false, alreadyWaiting, ticket, withinWorkHours };
    },

    async resolveByClient(ticketId: number, telegramId: number | string): Promise<ResolveByClientResult> {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket || String(ticket.telegram_id) !== String(telegramId) || ticket.status === 'closed') {
        return { ok: false, reason: 'not_found' };
      }
      await ticketRepository.close(ticketId);
      await deskRepository.clearActiveTicketForAll(ticketId);
      return { ok: true, ticket };
    },

    runScheduledJobs: (api: Api) =>
      runScheduledTicketJobs(api, { ticketRepository, deskRepository, config }),
  };
}

export type SupportService = ReturnType<typeof createSupportService>;
