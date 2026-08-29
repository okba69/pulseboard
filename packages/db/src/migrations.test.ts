import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { newDb, DataType, type IMemoryDb } from 'pg-mem';
import { beforeEach, describe, expect, it } from 'vitest';

const migrationSql = readFileSync(
  new URL('../migrations/0001_initial_schema.sql', import.meta.url),
  'utf8',
);

const tableNames = [
  'workspaces',
  'users',
  'memberships',
  'workspace_invitations',
  'sessions',
  'ideas',
  'votes',
  'comments',
  'status_history',
  'audit_events',
] as const;

let db: IMemoryDb;

function uuid(): string {
  return randomUUID();
}

function applyMigration(): void {
  db = newDb({ autoCreateForeignKeyIndices: true });
  db.public.registerFunction({
    name: 'gen_random_uuid',
    args: [],
    returns: DataType.uuid,
    implementation: uuid,
  });
  db.public.registerFunction({
    name: 'trim',
    args: [DataType.text],
    returns: DataType.text,
    implementation: (value: string) => value.trim(),
  });
  db.public.none(migrationSql);
}

function seedIdeaFixtures(): { workspaceId: string; userId: string; ideaId: string } {
  const workspaceId = uuid();
  const userId = uuid();
  const ideaId = uuid();

  db.public.none(`
    INSERT INTO workspaces (id, slug, name) VALUES ('${workspaceId}', 'client', 'Client');
    INSERT INTO users (id, email, display_name, password_hash)
      VALUES ('${userId}', 'member@example.test', 'Member', 'fixture-password-hash');
    INSERT INTO memberships (workspace_id, user_id, role, status)
      VALUES ('${workspaceId}', '${userId}', 'member', 'active');
    INSERT INTO ideas (id, workspace_id, author_user_id, title, status, priority)
      VALUES ('${ideaId}', '${workspaceId}', '${userId}', 'First idea', 'submitted', 'normal');
  `);

  return { workspaceId, userId, ideaId };
}

describe('initial PostgreSQL migration', () => {
  beforeEach(() => {
    applyMigration();
  });

  it('creates every pilot table with the required columns', () => {
    const tables = db.public
      .many(
        `SELECT table_name
         FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         ORDER BY table_name`,
      )
      .map(({ table_name }) => table_name);

    expect(tables).toEqual([...tableNames].sort());

    const criticalColumns = db.public.many(
      `SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND (table_name, column_name) IN (
           ('workspaces', 'id'), ('workspaces', 'slug'), ('workspaces', 'settings'),
           ('workspaces', 'created_at'), ('workspaces', 'updated_at'), ('workspaces', 'archived_at'),
           ('users', 'id'), ('users', 'email'), ('users', 'password_hash'), ('users', 'auth_provider'),
           ('users', 'auth_subject'), ('users', 'last_login_at'), ('users', 'disabled_at'),
           ('memberships', 'workspace_id'), ('memberships', 'user_id'), ('memberships', 'role'),
           ('memberships', 'status'), ('memberships', 'invited_by'), ('memberships', 'joined_at'),
           ('memberships', 'revoked_at'), ('workspace_invitations', 'token_hash'),
           ('workspace_invitations', 'expires_at'), ('workspace_invitations', 'accepted_at'),
           ('sessions', 'token_hash'), ('sessions', 'expires_at'), ('sessions', 'revoked_at'),
           ('ideas', 'workspace_id'), ('ideas', 'author_user_id'), ('ideas', 'status'),
           ('ideas', 'priority'), ('ideas', 'due_at'), ('ideas', 'official_response'),
           ('ideas', 'responded_by'), ('ideas', 'merged_into_id'), ('ideas', 'archived_at'),
           ('votes', 'workspace_id'), ('votes', 'idea_id'), ('votes', 'user_id'), ('votes', 'revoked_at'),
           ('comments', 'workspace_id'), ('comments', 'idea_id'), ('comments', 'author_user_id'),
           ('comments', 'body'), ('comments', 'deleted_at'), ('status_history', 'workspace_id'),
           ('status_history', 'idea_id'), ('status_history', 'from_status'), ('status_history', 'to_status'),
           ('status_history', 'changed_by'), ('status_history', 'reason'), ('audit_events', 'workspace_id'),
           ('audit_events', 'actor_user_id'), ('audit_events', 'entity_type'), ('audit_events', 'entity_id'),
           ('audit_events', 'metadata'), ('audit_events', 'request_id'), ('audit_events', 'occurred_at')
         )
       ORDER BY table_name, column_name`,
    );

    expect(criticalColumns).toHaveLength(57);
  });

  it('uses UUID identifiers and UTC-capable timestamp types', () => {
    const columns = db.public.many(
      `SELECT table_name, column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = 'public'
       ORDER BY table_name, column_name`,
    );

    expect(columns.filter(({ column_name }) => column_name === 'id')).toHaveLength(9);
    expect(columns.filter(({ data_type }) => data_type === 'uuid').length).toBeGreaterThanOrEqual(20);
    expect(
      columns.filter(({ data_type }) =>
        ['timestamptz', 'timestamp with time zone'].includes(data_type),
      ).length,
    ).toBeGreaterThanOrEqual(25);
  });

  it('rejects unsupported membership roles', () => {
    const { workspaceId, userId } = seedIdeaFixtures();

    expect(() =>
      db.public.none(
        `INSERT INTO memberships (workspace_id, user_id, role, status)
         VALUES ('${workspaceId}', '${uuid()}', 'superadmin', 'active')`,
      ),
    ).toThrow();
  });

  it('rejects duplicate memberships for one workspace and user', () => {
    const { workspaceId, userId } = seedIdeaFixtures();

    expect(() =>
      db.public.none(
        `INSERT INTO memberships (workspace_id, user_id, role, status)
         VALUES ('${workspaceId}', '${userId}', 'viewer', 'active')`,
      ),
    ).toThrow();
  });

  it('rejects an idea authored by a user who is not a workspace member', () => {
    const { workspaceId } = seedIdeaFixtures();
    const outsiderId = uuid();

    db.public.none(
      `INSERT INTO users (id, email, display_name, password_hash)
       VALUES ('${outsiderId}', 'outsider@example.test', 'Outsider', 'fixture-password-hash')`,
    );

    expect(() =>
      db.public.none(
        `INSERT INTO ideas (workspace_id, author_user_id, title)
         VALUES ('${workspaceId}', '${outsiderId}', 'Outsider idea')`,
      ),
    ).toThrow();
  });

  it('rejects a membership invited by a user from another workspace', () => {
    const { workspaceId } = seedIdeaFixtures();
    const outsiderWorkspaceId = uuid();
    const outsiderId = uuid();
    const inviteeId = uuid();

    db.public.none(`
      INSERT INTO workspaces (id, slug, name)
        VALUES ('${outsiderWorkspaceId}', 'outsider', 'Outsider workspace');
      INSERT INTO users (id, email, display_name, password_hash)
        VALUES ('${outsiderId}', 'membership-outsider@example.test', 'Membership outsider', 'fixture-password-hash');
      INSERT INTO memberships (workspace_id, user_id, role, status)
        VALUES ('${outsiderWorkspaceId}', '${outsiderId}', 'member', 'active');
      INSERT INTO users (id, email, display_name, password_hash)
        VALUES ('${inviteeId}', 'invitee@example.test', 'Invitee', 'fixture-password-hash');
    `);

    expect(() =>
      db.public.none(
        `INSERT INTO memberships (workspace_id, user_id, role, status, invited_by)
         VALUES ('${workspaceId}', '${inviteeId}', 'member', 'invited', '${outsiderId}')`,
      ),
    ).toThrow();
  });

  it('rejects an idea response authored by a user from another workspace', () => {
    const { workspaceId, ideaId } = seedIdeaFixtures();
    const outsiderWorkspaceId = uuid();
    const outsiderId = uuid();

    db.public.none(`
      INSERT INTO workspaces (id, slug, name)
        VALUES ('${outsiderWorkspaceId}', 'response-outsider', 'Response outsider workspace');
      INSERT INTO users (id, email, display_name, password_hash)
        VALUES ('${outsiderId}', 'response-outsider@example.test', 'Response outsider', 'fixture-password-hash');
      INSERT INTO memberships (workspace_id, user_id, role, status)
        VALUES ('${outsiderWorkspaceId}', '${outsiderId}', 'member', 'active');
    `);

    expect(() =>
      db.public.none(
        `UPDATE ideas
         SET official_response = 'Outsider response', responded_by = '${outsiderId}'
         WHERE id = '${ideaId}' AND workspace_id = '${workspaceId}'`,
      ),
    ).toThrow();
  });

  it('rejects a vote cast by a user who is not a workspace member', () => {
    const { workspaceId, ideaId } = seedIdeaFixtures();
    const outsiderId = uuid();

    db.public.none(
      `INSERT INTO users (id, email, display_name, password_hash)
       VALUES ('${outsiderId}', 'vote-outsider@example.test', 'Vote outsider', 'fixture-password-hash')`,
    );

    expect(() =>
      db.public.none(
        `INSERT INTO votes (workspace_id, idea_id, user_id)
         VALUES ('${workspaceId}', '${ideaId}', '${outsiderId}')`,
      ),
    ).toThrow();
  });

  it('rejects a comment authored by a user who is not a workspace member', () => {
    const { workspaceId, ideaId } = seedIdeaFixtures();
    const outsiderId = uuid();

    db.public.none(
      `INSERT INTO users (id, email, display_name, password_hash)
       VALUES ('${outsiderId}', 'comment-outsider@example.test', 'Comment outsider', 'fixture-password-hash')`,
    );

    expect(() =>
      db.public.none(
        `INSERT INTO comments (workspace_id, idea_id, author_user_id, body)
         VALUES ('${workspaceId}', '${ideaId}', '${outsiderId}', 'Outsider comment')`,
      ),
    ).toThrow();
  });

  it('rejects a status change made by a user who is not a workspace member', () => {
    const { workspaceId, ideaId } = seedIdeaFixtures();
    const outsiderId = uuid();

    db.public.none(
      `INSERT INTO users (id, email, display_name, password_hash)
       VALUES ('${outsiderId}', 'status-outsider@example.test', 'Status outsider', 'fixture-password-hash')`,
    );

    expect(() =>
      db.public.none(
        `INSERT INTO status_history (workspace_id, idea_id, to_status, changed_by)
         VALUES ('${workspaceId}', '${ideaId}', 'planned', '${outsiderId}')`,
      ),
    ).toThrow();
  });

  it('rejects an audit actor who is not a workspace member', () => {
    const { workspaceId } = seedIdeaFixtures();
    const outsiderId = uuid();

    db.public.none(
      `INSERT INTO users (id, email, display_name, password_hash)
       VALUES ('${outsiderId}', 'audit-outsider@example.test', 'Audit outsider', 'fixture-password-hash')`,
    );

    expect(() =>
      db.public.none(
        `INSERT INTO audit_events (workspace_id, actor_user_id, action, entity_type, request_id)
         VALUES ('${workspaceId}', '${outsiderId}', 'read', 'idea', 'request-outsider')`,
      ),
    ).toThrow();
  });

  it('rejects an invitation issued by a user who is not a workspace member', () => {
    const { workspaceId } = seedIdeaFixtures();
    const outsiderId = uuid();

    db.public.none(
      `INSERT INTO users (id, email, display_name, password_hash)
       VALUES ('${outsiderId}', 'invitation-outsider@example.test', 'Invitation outsider', 'fixture-password-hash')`,
    );

    expect(() =>
      db.public.none(
        `INSERT INTO workspace_invitations
          (workspace_id, email, token_hash, role, expires_at, invited_by)
         VALUES
          ('${workspaceId}', 'new-member@example.test', 'outsider-token-hash', 'member',
           CURRENT_TIMESTAMP + INTERVAL '1 day', '${outsiderId}')`,
      ),
    ).toThrow();
  });

  it('rejects a local user without a password hash', () => {
    expect(() =>
      db.public.none(
        `INSERT INTO users (email, display_name, auth_provider)
         VALUES ('local-without-password@example.test', 'Local user', 'local')`,
      ),
    ).toThrow();
  });

  it('rejects an OIDC user without an authentication subject', () => {
    expect(() =>
      db.public.none(
        `INSERT INTO users (email, display_name, auth_provider)
         VALUES ('oidc-without-subject@example.test', 'OIDC user', 'oidc')`,
      ),
    ).toThrow();
  });

  it('rejects email addresses that differ only by case', () => {
    db.public.none(
      `INSERT INTO users (email, display_name, password_hash)
       VALUES ('CaseSensitive@example.test', 'First user', 'fixture-password-hash')`,
    );

    expect(() =>
      db.public.none(
        `INSERT INTO users (email, display_name, password_hash)
         VALUES (' casesensitive@EXAMPLE.test ', 'Second user', 'fixture-password-hash')`,
      ),
    ).toThrow();
  });

  it('rejects invalid invitation timestamps', () => {
    const { workspaceId, userId } = seedIdeaFixtures();

    expect(() =>
      db.public.none(
        `INSERT INTO workspace_invitations
          (workspace_id, email, token_hash, role, created_at, expires_at, invited_by)
         VALUES
          ('${workspaceId}', 'expired@example.test', 'expired-token-hash', 'member',
           TIMESTAMPTZ '2026-01-02 00:00:00+00', TIMESTAMPTZ '2026-01-01 00:00:00+00', '${userId}')`,
      ),
    ).toThrow();

    expect(() =>
      db.public.none(
        `INSERT INTO workspace_invitations
          (workspace_id, email, token_hash, role, created_at, expires_at, accepted_at, invited_by)
         VALUES
          ('${workspaceId}', 'accepted-before-created@example.test', 'accepted-before-created-token-hash',
           'member', TIMESTAMPTZ '2026-01-02 00:00:00+00', TIMESTAMPTZ '2026-01-03 00:00:00+00',
           TIMESTAMPTZ '2026-01-01 00:00:00+00', '${userId}')`,
      ),
    ).toThrow();
  });

  it('excludes expired or already accepted invitations from an atomic acceptance predicate', () => {
    const { workspaceId, userId } = seedIdeaFixtures();

    db.public.none(
      `INSERT INTO workspace_invitations
        (id, workspace_id, email, token_hash, role, created_at, expires_at, invited_by)
       VALUES
        ('${uuid()}', '${workspaceId}', 'expired@example.test', 'expired-eligibility-token-hash', 'member',
         TIMESTAMPTZ '2000-01-01 00:00:00+00', TIMESTAMPTZ '2000-01-02 00:00:00+00', '${userId}')`,
    );
    db.public.none(
      `INSERT INTO workspace_invitations
        (id, workspace_id, email, token_hash, role, created_at, expires_at, accepted_at, invited_by)
       VALUES
        ('${uuid()}', '${workspaceId}', 'accepted@example.test', 'accepted-eligibility-token-hash', 'member',
         TIMESTAMPTZ '2000-01-01 00:00:00+00', TIMESTAMPTZ '2099-01-02 00:00:00+00',
         TIMESTAMPTZ '2000-01-02 00:00:00+00', '${userId}')`,
    );

    const eligible = db.public.many(
      `SELECT token_hash
       FROM workspace_invitations
       WHERE token_hash IN ('expired-eligibility-token-hash', 'accepted-eligibility-token-hash')
         AND accepted_at IS NULL
         AND expires_at::timestamp > CURRENT_TIMESTAMP`,
    );

    expect(eligible).toEqual([]);
  });

  it('allows a revoked vote to remain and the member to vote again', () => {
    const { workspaceId, userId, ideaId } = seedIdeaFixtures();
    const firstVoteId = uuid();

    db.public.none(
      `INSERT INTO votes (id, workspace_id, idea_id, user_id)
       VALUES ('${firstVoteId}', '${workspaceId}', '${ideaId}', '${userId}')`,
    );

    expect(() =>
      db.public.none(
        `INSERT INTO votes (id, workspace_id, idea_id, user_id)
         VALUES ('${uuid()}', '${workspaceId}', '${ideaId}', '${userId}')`,
      ),
    ).toThrow();

    db.public.none(
      `UPDATE votes SET revoked_at = CURRENT_TIMESTAMP WHERE id = '${firstVoteId}'`,
    );
    db.public.none(
      `INSERT INTO votes (id, workspace_id, idea_id, user_id)
       VALUES ('${uuid()}', '${workspaceId}', '${ideaId}', '${userId}')`,
    );

    expect(db.public.one(`SELECT count(*)::integer AS count FROM votes`)).toEqual({ count: 2 });
  });

  it('is a forward-only, non-seeding migration and never stores a raw invitation token', () => {
    expect(migrationSql).not.toMatch(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS/i);
    expect(migrationSql).not.toMatch(/DROP\s+(TABLE|TYPE|INDEX)/i);
    expect(migrationSql).not.toMatch(/INSERT\s+INTO/i);
    expect(migrationSql).toMatch(/token_hash/i);
    expect(migrationSql).not.toMatch(/\btoken\s+text\b/i);
  });
});
