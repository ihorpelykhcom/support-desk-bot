import type {
  InternalNoteRow,
  MediaType,
  MessageRow,
  SupportMode,
  TicketListFilter,
  TicketPriority,
  TicketWithUser,
} from '../../shared/types.ts';
import type { CreateKbArticleInput, KbRepository } from '../kb/repository.ts';
import type { TicketRepository } from '../tickets/repository.ts';
import type { CannedRepository, CreateCannedReplyInput } from './canned-repository.ts';
import type { DeskRepository, SaveKbDraftInput } from './repository.ts';

export const PRIORITY_CYCLE: Readonly<Record<TicketPriority, TicketPriority>> = {
  low: 'normal',
  normal: 'urgent',
  urgent: 'low',
};

export interface DeskServiceDeps {
  deskRepository: DeskRepository;
  ticketRepository: TicketRepository;
  kbRepository: KbRepository;
  cannedRepository: CannedRepository;
}

export interface OperatorReplyInput {
  text?: string;
  mediaType?: MediaType;
  fileId?: string | null;
}

export type ClaimTicketResult =
  | { ok: false; reason: 'not_found' }
  | { ok: true; ticket: TicketWithUser; newlyAssigned: boolean };

export type OperatorActionResult =
  | { ok: false; reason: 'not_found' | 'closed' }
  | { ok: true; ticket: TicketWithUser };

export function createDeskService({ deskRepository, ticketRepository, kbRepository, cannedRepository }: DeskServiceDeps) {
  return {
    getSession: (operatorId: number | string) => deskRepository.getSession(operatorId),
    clearSession: (operatorId: number | string) => deskRepository.clearSession(operatorId),
    setNoteDraft: (operatorId: number | string, ticketId: number) => deskRepository.setNoteDraft(operatorId, ticketId),
    saveCannedDraft: (operatorId: number | string, step: 'label' | 'text', label?: string | null) =>
      deskRepository.saveCannedDraft(operatorId, step, label ?? null),
    saveKbDraft: (operatorId: number | string, draft: SaveKbDraftInput) => deskRepository.saveKbDraft(operatorId, draft),
    listTicketsPage: (filter: TicketListFilter, page: number, pageSize: number) =>
      deskRepository.listTicketsPage(filter, page, pageSize),
    searchTickets: (query: string) => deskRepository.searchTickets(query, 10),
    addInternalNote: (ticketId: number, operatorId: number | string, text: string) =>
      deskRepository.addInternalNote(ticketId, operatorId, text),
    getAnalytics: () => deskRepository.getAnalytics(),
    getSupportMode: () => ticketRepository.getSupportMode(),
    setSupportMode: (mode: SupportMode) => ticketRepository.setSupportMode(mode),
    setTicketTags: (ticketId: number, tags: string) => ticketRepository.setTags(ticketId, tags),
    listAllKb: () => kbRepository.listAll(),
    toggleKbArticle: (id: number) => kbRepository.toggleActive(id),
    createKbArticle: (article: CreateKbArticleInput) => kbRepository.create(article),
    listActiveCanned: () => cannedRepository.listActive(),
    listAllCanned: () => cannedRepository.listAll(),
    findCannedById: (id: number) => cannedRepository.findById(id),
    createCanned: (input: CreateCannedReplyInput) => cannedRepository.create(input),
    toggleCanned: (id: number) => cannedRepository.toggleActive(id),
    deleteCanned: (id: number) => cannedRepository.remove(id),

    async cyclePriority(ticketId: number): Promise<TicketPriority | null> {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket) return null;
      const next = PRIORITY_CYCLE[ticket.priority] ?? 'normal';
      await ticketRepository.setPriority(ticketId, next);
      return next;
    },

    async getTicketDetails(
      ticketId: number,
    ): Promise<{ ticket: TicketWithUser; messages: MessageRow[]; notes: InternalNoteRow[] } | null> {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket) return null;
      const [messages, notes] = await Promise.all([
        ticketRepository.listRecentMessages(ticketId, 20),
        deskRepository.listInternalNotes(ticketId, 10),
      ]);
      return { ticket, messages, notes };
    },

    async startKbDraftFromTicket(operatorId: number | string, ticketId: number): Promise<boolean> {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket) return false;
      const messages = await ticketRepository.listRecentMessages(ticketId, 20);
      const lastAnswer = [...messages]
        .reverse()
        .find((m) => (m.sender_role === 'operator' || m.sender_role === 'ai') && m.text.trim().length > 0);
      if (!lastAnswer) return false;
      await deskRepository.saveKbDraft(operatorId, {
        step: 'category',
        category: ticket.category ?? null,
        title: ticket.ai_summary ? ticket.ai_summary.slice(0, 140) : null,
        content: lastAnswer.text.slice(0, 3000),
      });
      return true;
    },

    async claimTicket(operatorId: number | string, ticketId: number): Promise<ClaimTicketResult> {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket || ticket.status === 'closed') return { ok: false, reason: 'not_found' };
      const wasWaiting = ticket.status !== 'in_progress' || String(ticket.assigned_operator_id) !== String(operatorId);
      await ticketRepository.assignOperator(ticketId, operatorId);
      await deskRepository.setActiveTicket(operatorId, ticketId);
      const updated = (await ticketRepository.findById(ticketId)) ?? ticket;
      return { ok: true, ticket: updated, newlyAssigned: wasWaiting };
    },

    async sendOperatorReply(
      operatorId: number | string,
      ticketId: number,
      { text = '', mediaType = null, fileId = null }: OperatorReplyInput,
    ): Promise<OperatorActionResult> {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket || ticket.status === 'closed') {
        await deskRepository.clearSession(operatorId);
        return { ok: false, reason: 'closed' };
      }
      await ticketRepository.addMessage(ticketId, {
        senderRole: 'operator',
        senderId: operatorId,
        text,
        mediaType,
        fileId,
      });
      await ticketRepository.markFirstOperatorReply(ticketId);
      return { ok: true, ticket };
    },

    async returnToAi(_operatorId: number | string, ticketId: number): Promise<OperatorActionResult> {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket || ticket.status === 'closed') return { ok: false, reason: 'not_found' };
      await ticketRepository.returnToAi(ticketId);
      await deskRepository.clearActiveTicketForAll(ticketId);
      return { ok: true, ticket };
    },

    async closeTicket(ticketId: number): Promise<OperatorActionResult> {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket || ticket.status === 'closed') return { ok: false, reason: 'not_found' };
      await ticketRepository.close(ticketId);
      await deskRepository.clearActiveTicketForAll(ticketId);
      return { ok: true, ticket };
    },
  };
}

export type DeskService = ReturnType<typeof createDeskService>;
