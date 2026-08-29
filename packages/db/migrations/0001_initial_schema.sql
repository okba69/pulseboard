-- PulseBoard pilot schema: one invited private client workspace plus one internal workspace.
-- PostgreSQL 13+ is required. Enable pgcrypto before applying this migration:
-- CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- gen_random_uuid() is supplied by pgcrypto. pg-mem registers a test double in migration tests.
-- All *_at columns use timestamptz so PostgreSQL stores UTC instants independent of session display timezone.
-- Invitation and session secrets are represented only by hashes; the raw invitation token is never stored.
-- Forward-only initial migration: no seed data and no automatic table creation on API startup.

CREATE TABLE workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  archived_at timestamptz
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  display_name text NOT NULL,
  password_hash text,
  auth_provider text NOT NULL DEFAULT 'local',
  auth_subject text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at timestamptz,
  disabled_at timestamptz,
  CONSTRAINT users_auth_provider_check CHECK (auth_provider IN ('local', 'oidc')),
  CONSTRAINT users_local_password_check CHECK (
    auth_provider <> 'local' OR password_hash IS NOT NULL
  ),
  CONSTRAINT users_oidc_subject_check CHECK (
    auth_provider <> 'oidc' OR auth_subject IS NOT NULL
  ),
  CONSTRAINT users_auth_identity_unique UNIQUE (auth_provider, auth_subject)
);

CREATE TABLE memberships (
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  user_id uuid NOT NULL REFERENCES users (id),
  role text NOT NULL,
  status text NOT NULL DEFAULT 'invited',
  invited_by uuid,
  joined_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at timestamptz,
  PRIMARY KEY (workspace_id, user_id),
  CONSTRAINT memberships_invited_by_membership_fk FOREIGN KEY (workspace_id, invited_by)
    REFERENCES memberships (workspace_id, user_id),
  CONSTRAINT memberships_role_check CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  CONSTRAINT memberships_status_check CHECK (status IN ('invited', 'active', 'revoked'))
);

CREATE TABLE workspace_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  email text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  role text NOT NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  invited_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT workspace_invitations_role_check CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
  CONSTRAINT workspace_invitations_expiry_check CHECK (expires_at > created_at),
  CONSTRAINT workspace_invitations_accepted_at_check CHECK (
    accepted_at IS NULL OR accepted_at >= created_at
  ),
  CONSTRAINT workspace_invitations_invited_by_membership_fk FOREIGN KEY (workspace_id, invited_by)
    REFERENCES memberships (workspace_id, user_id)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE TABLE ideas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  author_user_id uuid NOT NULL REFERENCES users (id),
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'submitted',
  priority text NOT NULL DEFAULT 'normal',
  due_at timestamptz,
  official_response text,
  responded_by uuid,
  merged_into_id uuid,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT ideas_workspace_id_id_key UNIQUE (workspace_id, id),
  CONSTRAINT ideas_author_membership_fk FOREIGN KEY (workspace_id, author_user_id)
    REFERENCES memberships (workspace_id, user_id),
  CONSTRAINT ideas_responded_by_membership_fk FOREIGN KEY (workspace_id, responded_by)
    REFERENCES memberships (workspace_id, user_id),
  CONSTRAINT ideas_status_check CHECK (
    status IN ('submitted', 'under_review', 'planned', 'in_progress', 'completed', 'declined')
  ),
  CONSTRAINT ideas_priority_check CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  CONSTRAINT ideas_merged_into_fk FOREIGN KEY (workspace_id, merged_into_id)
    REFERENCES ideas (workspace_id, id),
  CONSTRAINT ideas_not_merged_into_self_check CHECK (merged_into_id IS NULL OR merged_into_id <> id)
);

CREATE TABLE votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  idea_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at timestamptz,
  CONSTRAINT votes_workspace_idea_fk FOREIGN KEY (workspace_id, idea_id)
    REFERENCES ideas (workspace_id, id),
  CONSTRAINT votes_user_membership_fk FOREIGN KEY (workspace_id, user_id)
    REFERENCES memberships (workspace_id, user_id)
);

CREATE TABLE comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  idea_id uuid NOT NULL,
  author_user_id uuid NOT NULL REFERENCES users (id),
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at timestamptz,
  CONSTRAINT comments_workspace_idea_fk FOREIGN KEY (workspace_id, idea_id)
    REFERENCES ideas (workspace_id, id),
  CONSTRAINT comments_author_membership_fk FOREIGN KEY (workspace_id, author_user_id)
    REFERENCES memberships (workspace_id, user_id)
);

CREATE TABLE status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspaces (id),
  idea_id uuid NOT NULL,
  from_status text,
  to_status text NOT NULL,
  changed_by uuid NOT NULL REFERENCES users (id),
  reason text,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT status_history_workspace_idea_fk FOREIGN KEY (workspace_id, idea_id)
    REFERENCES ideas (workspace_id, id),
  CONSTRAINT status_history_changed_by_membership_fk FOREIGN KEY (workspace_id, changed_by)
    REFERENCES memberships (workspace_id, user_id),
  CONSTRAINT status_history_from_status_check CHECK (
    from_status IS NULL OR from_status IN ('submitted', 'under_review', 'planned', 'in_progress', 'completed', 'declined')
  ),
  CONSTRAINT status_history_to_status_check CHECK (
    to_status IN ('submitted', 'under_review', 'planned', 'in_progress', 'completed', 'declined')
  )
);

CREATE TABLE audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES workspaces (id),
  actor_user_id uuid REFERENCES users (id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT audit_events_actor_membership_fk FOREIGN KEY (workspace_id, actor_user_id)
    REFERENCES memberships (workspace_id, user_id)
);

-- The database guarantees that workspace-scoped actors have a membership row.
-- The API must additionally require memberships.status = 'active' before writes.
-- A member may have one active vote per idea, while revoked vote rows remain as history.
-- Vote history is retained; the API must not delete revoked vote rows.
CREATE UNIQUE INDEX users_email_lower_unique_idx
  ON users (lower(trim(email)));

CREATE UNIQUE INDEX votes_one_active_per_user_idea_idx
  ON votes (workspace_id, idea_id, user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX memberships_workspace_status_idx
  ON memberships (workspace_id, status);
CREATE INDEX workspace_invitations_workspace_created_at_idx
  ON workspace_invitations (workspace_id, created_at);
CREATE INDEX sessions_user_expires_at_idx
  ON sessions (user_id, expires_at);
CREATE INDEX ideas_workspace_status_idx
  ON ideas (workspace_id, status);
CREATE INDEX ideas_workspace_created_at_idx
  ON ideas (workspace_id, created_at);
CREATE INDEX votes_workspace_idea_created_at_idx
  ON votes (workspace_id, idea_id, created_at);
CREATE INDEX votes_workspace_user_created_at_idx
  ON votes (workspace_id, user_id, created_at);
CREATE INDEX comments_workspace_idea_created_at_idx
  ON comments (workspace_id, idea_id, created_at);
CREATE INDEX status_history_workspace_idea_created_at_idx
  ON status_history (workspace_id, idea_id, created_at);
CREATE INDEX audit_events_workspace_occurred_at_idx
  ON audit_events (workspace_id, occurred_at);
CREATE INDEX audit_events_request_id_idx
  ON audit_events (request_id);
