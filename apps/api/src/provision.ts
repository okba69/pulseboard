import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { Pool, type PoolConfig } from 'pg';
import { hashPassword as defaultHashPassword } from '../../../packages/domain/src/auth/passwords';

export interface ProvisionQueryResult<Row> {
  rows: Row[];
}

export interface ProvisionClient {
  query<Row = unknown>(sql: string, values?: readonly unknown[]): Promise<ProvisionQueryResult<Row>>;
  release(): void;
}

export interface ProvisionPool {
  connect(): Promise<ProvisionClient>;
  end(): Promise<void>;
}

export type ProvisionPoolFactory = (
  options: Pick<PoolConfig, 'connectionString' | 'ssl'>,
) => ProvisionPool;

export interface ProvisionOptions {
  env?: Readonly<Record<string, string | undefined>>;
  poolFactory?: ProvisionPoolFactory;
  hashPassword?: typeof defaultHashPassword;
}

export interface ProvisionResult {
  workspaceId: string;
}

type ProvisionInput = {
  databaseUrl: string;
  email: string;
  displayName: string;
  password: string;
  workspaceSlug: string;
  workspaceName: string;
};

type IdRow = { id: string };

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const defaultPoolFactory: ProvisionPoolFactory = (options) => new Pool(options) as unknown as ProvisionPool;

class ProvisioningConflictError extends Error {
  constructor() {
    super('Workspace or bootstrap user already exists');
    this.name = 'ProvisioningConflictError';
  }
}

function requiredValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  const value = env[name]?.trim();
  if (value === undefined || value.length === 0) {
    throw new Error('Provisioning configuration is invalid');
  }
  return value;
}

function readInput(env: Readonly<Record<string, string | undefined>>): ProvisionInput {
  const databaseUrl = requiredValue(env, 'DATABASE_URL');
  const email = requiredValue(env, 'PULSEBOARD_BOOTSTRAP_EMAIL').toLowerCase();
  const displayName = requiredValue(env, 'PULSEBOARD_BOOTSTRAP_DISPLAY_NAME');
  const password = env.PULSEBOARD_BOOTSTRAP_PASSWORD;
  const workspaceSlug = requiredValue(env, 'PULSEBOARD_BOOTSTRAP_WORKSPACE_SLUG');
  const workspaceName = requiredValue(env, 'PULSEBOARD_BOOTSTRAP_WORKSPACE_NAME');

  // Keep this check intentionally shape-only: the value is never included in
  // an error, log, or database query text.
  if (password === undefined || password.length === 0 || !EMAIL_PATTERN.test(email)) {
    throw new Error('Provisioning configuration is invalid');
  }

  return { databaseUrl, email, displayName, password, workspaceSlug, workspaceName };
}

function firstId<Row extends IdRow>(result: ProvisionQueryResult<Row>): string {
  const id = result.rows[0]?.id;
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error('Workspace provisioning failed');
  }
  return id;
}

async function rollback(client: ProvisionClient): Promise<void> {
  try {
    await client.query('ROLLBACK');
  } catch {
    // Never replace the safe provisioning error with a driver message.
  }
}

export async function provisionFirstWorkspace(options: ProvisionOptions = {}): Promise<ProvisionResult> {
  const env = options.env ?? process.env;
  const input = readInput(env);
  let passwordHash: string;
  try {
    passwordHash = await (options.hashPassword ?? defaultHashPassword)(input.password);
  } catch {
    throw new Error('Provisioning configuration is invalid');
  }

  let pool: ProvisionPool | undefined;
  try {
    pool = (options.poolFactory ?? defaultPoolFactory)({
      connectionString: input.databaseUrl,
      ssl: true,
    });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingWorkspace = await client.query<IdRow>(
        'SELECT id FROM workspaces WHERE slug = $1 LIMIT 1',
        [input.workspaceSlug],
      );
      if (existingWorkspace.rows.length > 0) {
        throw new ProvisioningConflictError();
      }

      const existingUser = await client.query<IdRow>(
        'SELECT id FROM users WHERE lower(trim(email)) = $1 LIMIT 1',
        [input.email],
      );
      if (existingUser.rows.length > 0) {
        throw new ProvisioningConflictError();
      }

      const workspace = await client.query<IdRow>(
        `INSERT INTO workspaces (slug, name)
         VALUES ($1, $2)
         RETURNING id`,
        [input.workspaceSlug, input.workspaceName],
      );
      const workspaceId = firstId(workspace);

      const user = await client.query<IdRow>(
        `INSERT INTO users (email, display_name, password_hash)
         VALUES ($1, $2, $3)
         RETURNING id`,
        [input.email, input.displayName, passwordHash],
      );
      const userId = firstId(user);

      await client.query(
        `INSERT INTO memberships (workspace_id, user_id, role, status, invited_by, joined_at)
         VALUES ($1, $2, 'owner', 'active', NULL, CURRENT_TIMESTAMP)`,
        [workspaceId, userId],
      );
      await client.query('COMMIT');
      return { workspaceId };
    } catch (error) {
      await rollback(client);
      if (error instanceof ProvisioningConflictError) {
        throw error;
      }
      throw new Error('Workspace provisioning failed');
    } finally {
      try {
        client.release();
      } catch {
        // Keep driver diagnostics, including connection details, out of errors.
      }
    }
  } catch (error) {
    if (error instanceof ProvisioningConflictError ||
        error instanceof Error && (
          error.message === 'Workspace provisioning failed' ||
          error.message === 'Provisioning configuration is invalid'
        )) {
      throw error;
    }
    throw new Error('Workspace provisioning failed');
  } finally {
    if (pool !== undefined) {
      try {
        await pool.end();
      } catch {
        throw new Error('Workspace provisioning failed');
      }
    }
  }
}

async function main(): Promise<void> {
  try {
    const result = await provisionFirstWorkspace();
    console.log(`PulseBoard workspace provisioned: ${result.workspaceId}`);
  } catch {
    console.error('PulseBoard provisioning failed.');
    process.exitCode = 1;
  }
}

const invokedFile = process.argv[1];
if (invokedFile !== undefined && import.meta.url === pathToFileURL(resolve(invokedFile)).href) {
  await main();
}
