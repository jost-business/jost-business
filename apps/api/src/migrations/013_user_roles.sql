-- Who is an admin (ADR 0012). Only the role is stored: what a role may do
-- lives in the authorization model in code. Every account is a user without
-- a row here; 'admin' is the only role there is.
CREATE TABLE user_roles (
  user_id    UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role       TEXT        NOT NULL CHECK (role = 'admin'),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- NULL: granted by this migration or the create-user script
  granted_by UUID        REFERENCES users (id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, role)
);

-- Until now every account could do everything: they all stay admins
INSERT INTO user_roles (user_id, role) SELECT id, 'admin' FROM users;

-- The countdown's app-open tracking is gone
DROP VIEW IF EXISTS notification_events_by_device;
DROP TABLE IF EXISTS notification_events;
