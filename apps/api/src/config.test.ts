import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';

describe('API configuration', () => {
  it('uses local defaults when HOST and PORT are not set', () => {
    expect(loadConfig({})).toEqual({
      environment: 'development',
      host: '127.0.0.1',
      port: 3001,
    });
  });

  it.each(['0', '65536', 'not-a-port'])('rejects invalid PORT value %s', (port) => {
    expect(() => loadConfig({ PORT: port })).toThrow(
      'PORT must be an integer between 1 and 65535',
    );
  });

  it('loads the environment and server-side database settings without exposing the URL', () => {
    const databaseUrl = 'postgres://db-user:db-password@db.example.test/pulseboard';

    expect(loadConfig({
      NODE_ENV: ' Production ',
      HOST: '0.0.0.0',
      PORT: '4000',
      DATABASE_URL: databaseUrl,
      ALLOWED_ORIGIN: 'https://app.example.test',
    })).toEqual({
      environment: 'production',
      host: '0.0.0.0',
      port: 4000,
      databaseUrl,
      allowedOrigin: 'https://app.example.test',
    });
  });

  it('fails closed in production when DATABASE_URL is missing', () => {
    expect(() => loadConfig({
      NODE_ENV: 'production',
      ALLOWED_ORIGIN: 'https://app.example.test',
    })).toThrow('DATABASE_URL is required in production');
  });

  it('fails closed in production when ALLOWED_ORIGIN is missing without echoing DATABASE_URL', () => {
    const databaseUrl = 'postgres://db-user:db-password@db.example.test/pulseboard';
    let thrown: unknown;

    try {
      loadConfig({ NODE_ENV: 'production', DATABASE_URL: databaseUrl });
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toBe('ALLOWED_ORIGIN is required in production');
    expect((thrown as Error).message).not.toContain(databaseUrl);
  });
});
