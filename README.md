# Support desk bot

Hybrid AI + Human Telegram support bot built with Node.js, grammY, NVIDIA NIM (`nvidia/nemotron-3.5-super-vl-120b-a12b`), Cloudflare Workers, and the shared Cloudflare D1 database (`salon-booking-db`, all tables prefixed `support_`).

## Key features

- **AI First-Line Support (Text + Vision):** Answers client questions strictly from the D1 knowledge base (`support_kb_articles`) and analyzes error screenshots via the NVIDIA Vision-Language model.
- **Smart Handoff to Human Operator:** Automatically escalates refunds, 2FA recovery, or unknown questions to a live operator with an AI-generated summary and work-hours notice.
- **In-Bot Operator Desk (`/desk` / `/admin`):** Ticket queue with filters (`waiting` / `open` / `closed`), one-tap claim & live two-way chat (text, photos, documents), canned replies, return to AI, close ticket with CSAT 1–5 ⭐ rating.
- **Knowledge Base Management:** Toggle articles or add new KB articles directly from the bot.
- **Mode Switcher:** Switch between `hybrid`, `ai_only`, and `operator_only` at runtime.
- **Analytics & Cron Automation:** Tracks AI Deflection Rate, average CSAT, average operator first-response time (FRT), rate limiting, and hourly auto-reminders / auto-close for stale tickets.

## Setup

1. Install dependencies:
   ```sh
   npm install
   ```
2. Apply the `support_*` D1 migration:
   ```sh
   npm run db:migrate:remote
   ```
3. Seed demo knowledge base articles (`seed.example.sql`) via Cloudflare D1 console or Wrangler.
4. Set Worker secrets:
   - `BOT_TOKEN`
   - `WEBHOOK_SECRET`
   - `NVIDIA_API_KEY`
5. Deploy:
   ```sh
   npm run deploy
   ```
6. Register Telegram webhook at `https://<worker>.<subdomain>.workers.dev/webhook` with `secret_token=<WEBHOOK_SECRET>`.
