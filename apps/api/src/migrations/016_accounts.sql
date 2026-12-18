-- Accounts are deactivated, not deleted (ADR 0013): a deactivated account
-- cannot log in and its sessions end at once; it can be reactivated with
-- everything it had. Deleting is for the delete-user CLI only.
ALTER TABLE users
  ADD COLUMN disabled_at   TIMESTAMPTZ,
  -- NULL also when the admin who did it is deleted since
  ADD COLUMN disabled_by   UUID REFERENCES users (id) ON DELETE SET NULL,
  -- For the admin's overview; NULL until the first login from now on
  ADD COLUMN last_login_at TIMESTAMPTZ;
