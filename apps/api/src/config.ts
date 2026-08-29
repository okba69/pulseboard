const DEFAULT_HOST = '127.0.0.1';
// Explicit local default; override with PORT when running the API manually.
const DEFAULT_PORT = 3001;

export type ApiEnvironment = 'development' | 'production';

export interface ApiConfig {
  host: string;
  port: number;
  environment: ApiEnvironment;
  databaseUrl?: string;
  allowedOrigin?: string;
}

function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') {
    return DEFAULT_PORT;
  }

  if (!/^\d+$/.test(value)) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535');
  }

  return port;
}

function optionalTrimmed(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

export function loadConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ApiConfig {
  const environment: ApiEnvironment = env.NODE_ENV?.trim().toLowerCase() === 'production'
    ? 'production'
    : 'development';
  const databaseUrl = optionalTrimmed(env.DATABASE_URL);
  const allowedOrigin = optionalTrimmed(env.ALLOWED_ORIGIN);

  // Do not include either value in an error: DATABASE_URL may contain a password.
  if (environment === 'production' && databaseUrl === undefined) {
    throw new Error('DATABASE_URL is required in production');
  }
  if (environment === 'production' && allowedOrigin === undefined) {
    throw new Error('ALLOWED_ORIGIN is required in production');
  }

  return {
    host: env.HOST?.trim() || DEFAULT_HOST,
    port: parsePort(env.PORT),
    environment,
    ...(databaseUrl === undefined ? {} : { databaseUrl }),
    ...(allowedOrigin === undefined ? {} : { allowedOrigin }),
  };
}

// Keep the legacy HOST/PORT export side-effect free with respect to database
// configuration. The explicit bootstrap performs the full startup validation.
export const config = Object.freeze({
  host: process.env.HOST?.trim() || DEFAULT_HOST,
  port: parsePort(process.env.PORT),
});
