export type PublicAuthUser = {
  id: string;
  email: string;
  displayName: string;
};

export type AuthenticatedUser = {
  user: PublicAuthUser;
  session: {
    id: string;
    expiresAt: string;
  };
};

export type RecognizedSession = {
  userId: string;
  sessionId: string;
  expiresAt: string;
};

export const AUTH_ERROR_MESSAGE = 'Connexion impossible pour le moment. Vérifiez vos identifiants ou réessayez.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export const DEMO_ACCOUNT = Object.freeze({
  email: 'demo@pulseboard.local',
  password: 'demo-pulseboard',
  user: Object.freeze({
    id: 'demo-user',
    email: 'demo@pulseboard.local',
    displayName: 'Compte démo',
  }),
});

/** Marker only: never persist the demo password or a remote session token. */
export const DEMO_MODE_KEY = 'pulseboard-demo-mode-v1';

export function isDemoModePersisted(storage: Pick<Storage, 'getItem'> = localStorage): boolean {
  try {
    return storage.getItem(DEMO_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function persistDemoMode(storage: Pick<Storage, 'setItem'> = localStorage): void {
  try { storage.setItem(DEMO_MODE_KEY, '1'); } catch { /* localStorage is optional */ }
}

export function clearDemoMode(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  try { storage.removeItem(DEMO_MODE_KEY); } catch { /* localStorage is optional */ }
}

export function authenticateDemo(email: string, password: string): AuthenticatedUser | null {
  if (email.trim().toLowerCase() !== DEMO_ACCOUNT.email || password !== DEMO_ACCOUNT.password) {
    return null;
  }

  return {
    user: DEMO_ACCOUNT.user,
    session: {
      id: 'demo-session',
      expiresAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
    },
  };
}

export function buildAuthUrl(path: string, configuredBaseUrl?: string): string {
  const baseUrl = configuredBaseUrl ?? (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL;
  if (!baseUrl?.trim()) return path;
  return `${baseUrl.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export function parseLoginResponse(value: unknown): AuthenticatedUser | null {
  if (!isRecord(value) || !isRecord(value.user) || !isRecord(value.session)) return null;
  const user = value.user;
  const session = value.session;
  if (!nonEmptyString(user.id) || !nonEmptyString(user.email) || !nonEmptyString(user.displayName)) return null;
  if (!nonEmptyString(session.id) || !nonEmptyString(session.expiresAt)) return null;
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
    },
    session: {
      id: session.id,
      expiresAt: session.expiresAt,
    },
  };
}

export function parseSessionResponse(value: unknown): RecognizedSession | null {
  if (!isRecord(value)) return null;
  if (!nonEmptyString(value.userId) || !nonEmptyString(value.sessionId) || !nonEmptyString(value.expiresAt)) return null;
  return {
    userId: value.userId,
    sessionId: value.sessionId,
    expiresAt: value.expiresAt,
  };
}
