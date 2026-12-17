-- Preserve earlier hosted-auth records and isolate Firebase-authenticated users.
ALTER TABLE profiles ADD COLUMN account_namespace TEXT NOT NULL DEFAULT 'chatgpt';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS profiles_account_namespace_idx ON profiles(account_namespace);
