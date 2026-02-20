-- Users table (synced from Clerk via webhook or on first login)
CREATE TABLE IF NOT EXISTS users (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clerk_id             TEXT UNIQUE NOT NULL,
  email                TEXT NOT NULL,
  stripe_customer_id   TEXT UNIQUE,
  subscription_status  TEXT NOT NULL DEFAULT 'free'
                         CHECK (subscription_status IN ('free','active','grace_period','downgraded','canceled')),
  subscription_tier    TEXT NOT NULL DEFAULT 'free'
                         CHECK (subscription_tier IN ('free','pro')),
  grace_period_ends_at TIMESTAMPTZ,
  created_at           TIMESTAMPTZ DEFAULT NOW(),
  updated_at           TIMESTAMPTZ DEFAULT NOW()
);

-- Messages table (chat history)
CREATE TABLE IF NOT EXISTS messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    TEXT NOT NULL REFERENCES users(clerk_id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content    TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Row Level Security ────────────────────────────────────────────────────────
ALTER TABLE users    ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;

-- Users can only read/update their own row
CREATE POLICY "users_self" ON users
  USING (clerk_id = auth.uid()::text);

-- Messages only accessible to active/grace_period subscribers
CREATE POLICY "messages_active_only" ON messages
  USING (
    user_id = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM users u
      WHERE u.clerk_id = auth.uid()::text
        AND u.subscription_status IN ('active', 'grace_period', 'free')
    )
  );

-- ── pg_cron: enforce grace period downgrade ──────────────────────────────────
-- Requires pg_cron extension enabled in Supabase dashboard.
-- Runs hourly, downgrades users whose grace period has expired.
SELECT cron.schedule(
  'downgrade-expired-grace-periods',
  '0 * * * *',
  $$
    UPDATE users
    SET subscription_status = 'downgraded',
        subscription_tier   = 'free',
        updated_at          = NOW()
    WHERE subscription_status = 'grace_period'
      AND grace_period_ends_at < NOW();
  $$
);

-- ── Trigger: updated_at ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
