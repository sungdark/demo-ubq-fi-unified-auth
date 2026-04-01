-- Unified Authentication Migration
-- Adds unified_identities table for cross-platform identity linking

-- Create unified_identities table
CREATE TABLE IF NOT EXISTS unified_identities (
  id TEXT PRIMARY KEY,
  primary_user_id TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('github', 'google', 'telegram')),
  provider_user_id TEXT NOT NULL,
  provider_email TEXT,
  provider_name TEXT,
  provider_avatar TEXT,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(provider, provider_user_id)
);

-- Indexes for fast lookups
CREATE INDEX IF NOT EXISTS idx_unified_identities_primary_user 
  ON unified_identities(primary_user_id);
CREATE INDEX IF NOT EXISTS idx_unified_identities_provider 
  ON unified_identities(provider, provider_user_id);

-- Enable RLS
ALTER TABLE unified_identities ENABLE ROW LEVEL SECURITY;

-- Policy: Users can view their own linked identities
CREATE POLICY "Users can view own identities" ON unified_identities
  FOR SELECT USING (
    primary_user_id IN (
      SELECT id FROM auth.users WHERE id = auth.uid()
    )
  );

-- Policy: Service role can manage identities (for internal operations)
CREATE POLICY "Service role can manage identities" ON unified_identities
  FOR ALL USING (auth.role() = 'service_role');

-- Grant access to authenticated users
GRANT SELECT, INSERT, UPDATE ON unified_identities TO authenticated;
