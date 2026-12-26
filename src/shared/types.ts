import type { D1Database } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  BACKEND_API_URL?: string;
  INTERNAL_API_SECRET?: string;
  NVIDIA_API_KEY?: string;
  AI_BASE_URL?: string;
  AI_MODEL?: string;
  SERVICE_NAME?: string;
  SERVICE_DESCRIPTION?: string;
  ADMIN_IDS?: string;
  TIME_ZONE?: string;
  WORK_HOURS_START?: string;
  WORK_HOURS_END?: string;
  RATE_LIMIT_PER_MINUTE?: string;
  AUTO_CLOSE_HOURS?: string;
}

export interface AppConfig {
  readonly botToken: string;
  readonly webhookSecret: string;
  readonly backendApiUrl: string;
  readonly internalApiSecret: string;
  readonly nvidiaApiKey: string;
  readonly aiBaseUrl: string;
  readonly aiModel: string;
  readonly serviceName: string;
  readonly serviceDescription: string;
  readonly adminIds: ReadonlySet<string>;
  readonly timeZone: string;
  readonly workHoursStart: number;
  readonly workHoursEnd: number;
  readonly rateLimitPerMinute: number;
  readonly autoCloseHours: number;
  readonly db: D1Database;
}

export type WaitUntilFn = (promise: Promise<unknown>) => void;

export type SupportMode = 'hybrid' | 'ai_only' | 'operator_only';
export type TicketStatus = 'ai_active' | 'waiting_operator' | 'in_progress' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'urgent';
export type HandledBy = 'ai' | 'operator';
export type SenderRole = 'client' | 'ai' | 'operator' | 'system';
export type MediaType = 'photo' | 'document' | 'voice' | 'video' | null;
export type TicketListFilter = 'waiting' | 'open' | 'closed';

export interface TelegramUserLike {
  id: number | string;
  username?: string;
  first_name?: string;
}

export interface KbArticle {
  id: number;
  category: string;
  title: string;
  keywords: string;
  content: string;
  active?: number;
}

export interface TicketRow {
  id: number;
  telegram_id: string;
  status: TicketStatus;
  priority: TicketPriority;
  tags: string;
  handled_by: HandledBy;
  assigned_operator_id: string | null;
  category: string | null;
  ai_summary: string | null;
  ai_turns: number;
  rating: number | null;
  first_operator_reply_at: number | null;
  last_message_at: number;
  reminder_sent_at: number | null;
  created_at: number;
  closed_at: number | null;
}

export interface TicketWithUser extends TicketRow {
  username?: string | null;
  first_name?: string | null;
}

export interface UserTicketSummary {
  id: number;
  status: TicketStatus;
  handled_by: HandledBy;
  category: string | null;
  ai_summary: string | null;
  rating: number | null;
  created_at: number;
  closed_at: number | null;
}

export interface MessageRow {
  id: number;
  sender_role: SenderRole;
  sender_id: string | null;
  text: string;
  media_type: MediaType;
  file_id: string | null;
  created_at: number;
}

export interface InternalNoteRow {
  id: number;
  ticket_id: number;
  operator_id: string;
  text: string;
  created_at: number;
}

export interface CannedReplyRow {
  id: number;
  code: string | null;
  label: string;
  text: string;
  active: number;
}

export interface OperatorSessionRow {
  operator_telegram_id: string;
  active_ticket_id: number | null;
  kb_draft_step: 'category' | 'title' | 'content' | null;
  kb_draft_category: string | null;
  kb_draft_title: string | null;
  kb_draft_content: string | null;
  note_ticket_id: number | null;
  canned_draft_step: 'label' | 'text' | null;
  canned_draft_label: string | null;
  updated_at: number;
}

export interface DeskTicketListItem {
  id: number;
  telegram_id: string;
  username: string | null;
  first_name: string | null;
  status: TicketStatus;
  priority: TicketPriority;
  tags: string;
  handled_by: HandledBy;
  category: string | null;
  ai_summary: string | null;
  rating: number | null;
  last_message_at: number;
  client_messages?: string[];
}

export interface OperatorCsatRow {
  operatorId: string;
  avgRating: number;
  ratingCount: number;
}

export interface DeskAnalytics {
  totalTickets: number;
  waitingOperator: number;
  overdueWaiting: number;
  inProgress: number;
  aiActive: number;
  closedTotal: number;
  aiDeflectionRate: number | null;
  avgRating: number | null;
  ratingCount: number;
  avgFrtMinutes: number | null;
  activeKbArticles: number;
  operatorCsat: OperatorCsatRow[];
}

export interface AiSupportReply {
  answer: string;
  escalate: boolean;
  category: string | null;
  summary: string | null;
}

export interface GenerateSupportReplyInput {
  kbArticles: Array<Pick<KbArticle, 'category' | 'title' | 'content'>>;
  history: Array<Pick<MessageRow, 'sender_role' | 'text' | 'media_type'>>;
  userText: string;
  imageDataUrl?: string | null;
}

export interface AiGateway {
  isConfigured(): boolean;
  generateSupportReply(input: GenerateSupportReplyInput): Promise<AiSupportReply>;
  summarizeConversation(history: Array<Pick<MessageRow, 'sender_role' | 'text' | 'media_type'>>): Promise<string | null>;
}

export interface TicketIdAndUser {
  id: number;
  telegram_id: string;
}
