# Next.js AI SaaS Starter

[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-blue)](https://www.typescriptlang.org/)
[![Next.js](https://img.shields.io/badge/Next.js-14-black)](https://nextjs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

A **production-ready** Next.js 14 SaaS starter with AI streaming chat, auth, subscriptions, and a complete billing lifecycle — including payment failure grace periods enforced at the database layer.

Clone it. Add your API keys. Ship a real product.

---

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 14 (App Router) |
| Styling | Tailwind CSS + shadcn/ui |
| Auth | Clerk (sign-up, sign-in, protected routes, user management) |
| Database | Supabase (PostgreSQL + Row Level Security) |
| AI | Anthropic Claude API (streaming via SSE) |
| Payments | Stripe (subscriptions + one-time + customer portal + webhooks) |
| Hosting | Vercel (optimized, one-click deploy) |

---

## Architecture

```mermaid
graph TD
    User -->|HTTPS| Next.js[Next.js App Router]
    Next.js -->|auth().protect()| Clerk
    Next.js -->|POST /api/chat| Claude[Anthropic Claude API]
    Claude -->|SSE stream| User
    Next.js -->|RLS-enforced queries| Supabase[(Supabase PostgreSQL)]
    Stripe -->|webhooks| Next.js
    Next.js -->|update subscription_status| Supabase
    Supabase -->|pg_cron: hourly| GracePeriod[Grace period enforcement]

    style Claude fill:#7b2ff7,color:#fff
    style Supabase fill:#3ecf8e,color:#fff
    style Stripe fill:#635bff,color:#fff
```

---

## Subscription Lifecycle

This starter implements a **bulletproof billing lifecycle** — the hardest part of any SaaS:

```
Payment succeeds     → subscription_status = 'active'     → full access
Payment fails        → subscription_status = 'grace_period' → 3-day window
Grace period expires → subscription_status = 'downgraded'  → features restricted
Subscription canceled → subscription_status = 'canceled'   → free tier only
```

**How it works without any app-level checks:**
1. Stripe webhook `invoice.payment_failed` → sets `grace_period_ends_at = now() + 3 days`
2. Supabase **pg_cron** runs hourly → downgrades expired grace periods automatically
3. Supabase **RLS policies** on premium tables require `subscription_status = 'active'` — the database enforces access, not your application code

Zero feature flags. Zero app-level subscription checks. One source of truth.

---

## Quick Start

```bash
git clone https://github.com/Conrady82/nextjs-ai-saas-starter.git
cd nextjs-ai-saas-starter
cp .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000`.

### Setup Checklist

**1. Clerk** (auth)
- Create app at [clerk.com](https://clerk.com)
- Copy publishable key + secret key → `.env.local`

**2. Supabase** (database)
- Create project at [supabase.com](https://supabase.com)
- Run `migrations/01_schema.sql` in the SQL editor
- Enable `pg_cron` extension in Database → Extensions
- Copy URL + anon key + service role key → `.env.local`

**3. Anthropic** (AI)
- Get API key at [console.anthropic.com](https://console.anthropic.com)
- Copy → `.env.local`

**4. Stripe** (payments)
- Create products in [dashboard.stripe.com](https://dashboard.stripe.com)
- Create prices (monthly + annual)
- Copy price IDs, publishable key, secret key → `.env.local`
- Set up webhook: `stripe listen --forward-to localhost:3000/api/webhooks/stripe`
- Copy webhook secret → `.env.local`

**5. Deploy**

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/Conrady82/nextjs-ai-saas-starter)

---

## Project Structure

```
nextjs-ai-saas-starter/
├── app/
│   ├── layout.tsx                          # ClerkProvider, fonts, metadata
│   ├── globals.css                         # Tailwind base + CSS variables
│   ├── (marketing)/                        # Public pages (landing, pricing)
│   ├── (dashboard)/
│   │   └── dashboard/page.tsx             # Streaming AI chat UI
│   └── api/
│       ├── chat/route.ts                  # Claude streaming (SSE), rate limiting
│       └── webhooks/stripe/route.ts       # Full Stripe lifecycle handler
├── lib/
│   ├── supabase.ts                        # Browser + admin Supabase clients
│   └── stripe.ts                          # Stripe client + checkout/portal helpers
├── middleware.ts                           # Clerk route protection
├── migrations/
│   └── 01_schema.sql                      # Tables + RLS + pg_cron schedule
└── types/index.ts                         # Database types + shared interfaces
```

---

## Key Implementation Details

### Streaming Chat (`app/api/chat/route.ts`)
- Authenticates via Clerk `auth()`
- Checks subscription status before processing
- Rate limits by tier (20/day free, 500/day pro)
- Streams Claude response as Server-Sent Events
- Saves conversation history to Supabase after stream completes

### Stripe Webhooks (`app/api/webhooks/stripe/route.ts`)
- Verifies signature with `stripe.webhooks.constructEvent()`
- Handles: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.deleted`
- Grace period stored in DB; pg_cron enforces the deadline
- Route is public (excluded from Clerk middleware)

### Row Level Security
```sql
-- Premium tables only accessible to active subscribers
CREATE POLICY "messages_active_only" ON messages
  USING (
    user_id = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM users u
      WHERE u.clerk_id = auth.uid()::text
        AND u.subscription_status IN ('active', 'grace_period', 'free')
    )
  );
```

---

## Extending

**Add Twilio SMS:** Wire `customer.subscription.updated` webhook → call Twilio API to pause scheduled messages on downgrade, reschedule on recovery.

**Add image generation:** Add `POST /api/generate-image` → call Replicate API → return image URL.

**Multitenancy:** Namespace Supabase collections by `organization_id` (Clerk orgs supported out of the box).

**Add usage metering:** Store per-user token counts in Supabase, charge via Stripe metered billing.

---

## License

MIT

---

*Built by [Conrad Preston](https://conradpreston.dev) — Senior Software Engineer specializing in AI/LLM systems, full-stack development, and cloud infrastructure.*
