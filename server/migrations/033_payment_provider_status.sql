-- Mobile money: what the provider (Fapshi) last said about a waiting payment, and why the last check failed.
-- Shown in the Pay window ("waiting for your PIN", "could not reach Fapshi…") so a stuck payment is never silent.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_status text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS provider_error text;
