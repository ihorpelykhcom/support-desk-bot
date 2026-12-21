# Support Desk Bot

24/7 customer support Telegram bot with AI knowledge-base answers, human operator handoff, attachments, SLA warnings, and CSAT on Cloudflare Workers + D1.

## Features

- AI-first support replies grounded in the knowledge base with one-tap escalation to an operator
- Two-way attachments (`photo`, `document`, `voice`, `video`) with safe caption/message chunking
- Internal operator notes, ticket priorities (`low`/`normal`/`urgent`), tags, and `/find` search
- Canned replies CRUD with `{name}` and `{ticket_id}` template placeholders
- Save-to-KB flow from closed tickets and atomic hourly inactivity reminders / auto-close
- SLA overdue highlighting (`> 30 min`), AI deflection rate, and per-operator CSAT analytics

## Tech Stack

- **Runtime:** Cloudflare Workers (`compatibilityDate: 2026-12-06`)
- **Language:** Strict TypeScript (`<= 200` lines per source module)
- **Bot Framework:** [grammY](https://grammy.dev/)
- **Database:** Cloudflare D1 (parameterized SQL)
- **Tests:** Node.js native test runner (`node --test`)
- **CI:** GitHub Actions (`.github/workflows/ci.yml`)
- **Scheduled Trigger:** `0 * * * *`

## Architecture

```text
src/
├── app
│   ├── create-bot.ts
│   └── webhook.ts
├── config
│   └── env.ts
├── features
│   ├── ai
│   │   └── gateway.ts
│   ├── desk
│   │   ├── analytics-repository.ts
│   │   ├── canned-repository.ts
│   │   ├── canned-views.ts
│   │   ├── delivery.ts
│   │   ├── handlers.ts
│   │   ├── input-handlers.ts
│   │   ├── notes-repository.ts
│   │   ├── repository.ts
│   │   ├── service.ts
│   │   ├── ticket-actions.ts
│   │   └── views.ts
│   ├── kb
│   │   └── repository.ts
│   └── tickets
│       ├── faq-handlers.ts
│       ├── handlers.ts
│       ├── keyboards.ts
│       ├── message-processor.ts
│       ├── message-repository.ts
│       ├── repository.ts
│       ├── scheduled.ts
│       ├── service-types.ts
│       ├── service.ts
│       └── settings-repository.ts
├── shared
│   ├── crypto.ts
│   ├── html.ts
│   ├── media.ts
│   ├── menu-labels.ts
│   ├── notifications.ts
│   ├── telegram.ts
│   ├── time.ts
│   └── types.ts
└── index.ts
```

## Environment Variables & Secrets

Copy `.dev.vars.example` to `.dev.vars` for local development. **Never commit `.dev.vars` or real tokens.**

| Name | Type | Description |
|---|---|---|
| `BOT_TOKEN` | Secret | Required secret configured via Cloudflare Dashboard / `cf deploy --secrets-file` |
| `WEBHOOK_SECRET` | Secret | Required secret configured via Cloudflare Dashboard / `cf deploy --secrets-file` |
| `NVIDIA_API_KEY` | Secret | Required secret configured via Cloudflare Dashboard / `cf deploy --secrets-file` |
| `BOT_ID` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `PUBLIC_URL` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `AI_BASE_URL` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `AI_MODEL` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `SERVICE_NAME` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `SERVICE_DESCRIPTION` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `ADMIN_IDS` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `TIME_ZONE` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `WORK_HOURS_START` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `WORK_HOURS_END` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `RATE_LIMIT_PER_MINUTE` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |
| `AUTO_CLOSE_HOURS` | Var | Environment variable (set in `cloudflare.config.ts` or Cloudflare Dashboard) |

## Quick Start

**Prerequisites:** Node.js >= 22.18 and a Cloudflare account.

```bash
npm install
cp .dev.vars.example .dev.vars
# Fill in your secrets in .dev.vars
npm run typecheck
npm test
npm run dev
```

## Database Migrations

Migrations are stored in `migrations/`:

- `migrations/2000_support_desk.sql`
- `migrations/2001_support_enhancements.sql`

Replace `YOUR_D1_DATABASE_ID` in `cloudflare.config.ts` and `package.json` (or configure the `DB` binding in the Cloudflare Dashboard), then run:

```bash
npm run db:migrate:local
npm run db:migrate:remote
```

## Deployment & Webhook

Deploy via Cloudflare Workers (Dashboard GitHub integration or CLI):

```bash
npx cf deploy --secrets-file .dev.vars
```

Register your Telegram webhook using **your own** deployed Worker URL:

```bash
curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://<YOUR_WORKER_DOMAIN>/webhook","secret_token":"<WEBHOOK_SECRET>"}'
```

Health check endpoint:

```text
GET https://<YOUR_WORKER_DOMAIN>/health
```

Returns `200 OK` with `{"ok": true, "botId": "...", "db": "ok", "timestamp": "..."}` (or `503` if D1 is unreachable).

## Testing

Unit tests (`tests/support.test.ts`):

```bash
npm test
```

## License

[MIT](./LICENSE)
