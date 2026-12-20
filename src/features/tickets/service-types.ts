import type {
  AiGateway,
  AppConfig,
  MediaType,
  SupportMode,
  TelegramUserLike,
  TicketWithUser,
} from '../../shared/types.ts';
import type { DeskRepository } from '../desk/repository.ts';
import type { KbRepository } from '../kb/repository.ts';
import type { TicketRepository } from './repository.ts';

export interface SupportServiceDeps {
  ticketRepository: TicketRepository;
  kbRepository: KbRepository;
  deskRepository: DeskRepository;
  aiGateway: AiGateway;
  config: Pick<
    AppConfig,
    'serviceName' | 'timeZone' | 'workHoursStart' | 'workHoursEnd' | 'rateLimitPerMinute' | 'autoCloseHours'
  >;
}

export interface HandleClientMessageInput {
  user: TelegramUserLike;
  text?: string;
  mediaType?: MediaType;
  fileId?: string | null;
  imageDataUrl?: string | null;
  onBeforeAiCall?: () => Promise<void>;
}

export type HandleClientMessageResult =
  | { kind: 'rate_limited' }
  | { kind: 'forward_to_operator'; ticket: TicketWithUser; operatorId: string }
  | { kind: 'waiting_operator'; ticket: TicketWithUser; isNewTicket: boolean; withinWorkHours: boolean }
  | { kind: 'ai_unavailable'; ticket: TicketWithUser }
  | { kind: 'ai_escalated'; ticket: TicketWithUser; answer: string; summary: string | null; withinWorkHours: boolean }
  | { kind: 'ai_replied'; ticket: TicketWithUser; answer: string; supportMode: SupportMode };

export type EscalateByClientResult =
  | { ok: false; reason: 'ai_only' }
  | { ok: true; alreadyAssigned: true; alreadyWaiting?: false; ticket: TicketWithUser }
  | { ok: true; alreadyAssigned: false; alreadyWaiting: boolean; ticket: TicketWithUser; withinWorkHours: boolean };

export type ResolveByClientResult =
  | { ok: false; reason: 'not_found' }
  | { ok: true; ticket: TicketWithUser };
