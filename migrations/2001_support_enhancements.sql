-- Additive enhancements for support-desk-bot: priority/tags, internal notes, canned replies CRUD, KB draft content
ALTER TABLE support_tickets ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','urgent'));
ALTER TABLE support_tickets ADD COLUMN tags TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS support_tickets_priority_status ON support_tickets(priority, status, last_message_at);

CREATE TABLE IF NOT EXISTS support_internal_notes (
  id INTEGER PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id),
  operator_id TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS support_notes_ticket ON support_internal_notes(ticket_id, id);

CREATE TABLE IF NOT EXISTS support_canned_replies (
  id INTEGER PRIMARY KEY,
  code TEXT UNIQUE,
  label TEXT NOT NULL,
  text TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

INSERT OR IGNORE INTO support_canned_replies(code, label, text, active) VALUES
  ('working', '🔍 Перевіряю ваш запит', 'Дякую за очікування, {name}! Я вже перевіряю інформацію по вашому зверненню #{ticket_id} і повернуся з відповіддю за кілька хвилин.', 1),
  ('need_email', '📧 Запитати email / ID замовлення', 'Підкажіть, будь ласка, email вашого акаунту або номер замовлення, щоб я зміг швидко перевірити деталі звернення #{ticket_id}.', 1),
  ('refund_done', '💳 Повернення оформлено', 'Заявку на повернення коштів оформлено! Кошти зарахуються на вашу картку протягом 1–3 робочих днів.', 1),
  ('anything_else', '❓ Чи є ще питання?', 'Питання вирішено ✅ Підкажіть, будь ласка, чи можу я ще чимось допомогти, {name}?', 1);

-- Extend operator session for internal note input, canned reply creation, and pre-filled KB draft content
ALTER TABLE support_operator_sessions ADD COLUMN kb_draft_content TEXT;
ALTER TABLE support_operator_sessions ADD COLUMN note_ticket_id INTEGER;
ALTER TABLE support_operator_sessions ADD COLUMN canned_draft_step TEXT;
ALTER TABLE support_operator_sessions ADD COLUMN canned_draft_label TEXT;
