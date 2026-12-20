-- This bot shares salon-booking-db. Prefix every table with support_ to keep bots isolated.
CREATE TABLE IF NOT EXISTS support_users (
  telegram_id TEXT PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS support_kb_articles (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  keywords TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS support_kb_active ON support_kb_articles(active, category);

CREATE TABLE IF NOT EXISTS support_tickets (
  id INTEGER PRIMARY KEY,
  telegram_id TEXT NOT NULL REFERENCES support_users(telegram_id),
  status TEXT NOT NULL CHECK(status IN ('ai_active','waiting_operator','in_progress','closed')),
  handled_by TEXT NOT NULL DEFAULT 'ai' CHECK(handled_by IN ('ai','operator')),
  assigned_operator_id TEXT,
  category TEXT,
  ai_summary TEXT,
  ai_turns INTEGER NOT NULL DEFAULT 0,
  rating INTEGER CHECK(rating IS NULL OR (rating BETWEEN 1 AND 5)),
  first_operator_reply_at INTEGER,
  last_message_at INTEGER NOT NULL DEFAULT (unixepoch()),
  reminder_sent_at INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  closed_at INTEGER
);
CREATE INDEX IF NOT EXISTS support_tickets_user_status ON support_tickets(telegram_id, status);
CREATE INDEX IF NOT EXISTS support_tickets_status_time ON support_tickets(status, last_message_at);

CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id),
  sender_role TEXT NOT NULL CHECK(sender_role IN ('client','ai','operator','system')),
  sender_id TEXT,
  text TEXT NOT NULL DEFAULT '',
  media_type TEXT,
  file_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS support_messages_ticket ON support_messages(ticket_id, id);

CREATE TABLE IF NOT EXISTS support_operator_sessions (
  operator_telegram_id TEXT PRIMARY KEY,
  active_ticket_id INTEGER REFERENCES support_tickets(id),
  kb_draft_step TEXT,
  kb_draft_category TEXT,
  kb_draft_title TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS support_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

INSERT OR IGNORE INTO support_settings(key, value) VALUES ('support_mode', 'hybrid');
