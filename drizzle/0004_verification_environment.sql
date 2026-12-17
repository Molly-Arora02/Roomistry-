-- Only an authenticated live provider event can establish the live environment.
ALTER TABLE identity_verifications ADD COLUMN confirmed_environment TEXT;
CREATE INDEX IF NOT EXISTS verification_provider_session_idx ON identity_verifications(provider_session);
