import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  AUTHENTICATION_ERROR_MESSAGE,
  AuthenticationRateLimitError,
  type AuthService,
} from './service';
import { sessionCookieOptions } from '../../../../packages/domain/src/auth/sessions';
import { createApiErrorResponse } from '../../../../packages/contracts/src/errors';
import { cookieValue } from './cookies';

export type AuthEnvironment = 'development' | 'production';

export interface AuthRouteOptions {
  authService: AuthService;
  environment: AuthEnvironment;
  cookieName?: string;
  allowedOrigin?: string;
  maxBodyBytes?: number;
}

type LoginBody = {
  email: string;
  password: string;
};

type ErrorCode = 'VALIDATION_ERROR' | 'ORIGIN_FORBIDDEN' | 'AUTHENTICATION_FAILED' | 'AUTH_RATE_LIMITED' | 'SESSION_INVALID';

const DEFAULT_DEVELOPMENT_COOKIE_NAME = 'pulseboard_session';
const DEFAULT_PRODUCTION_COOKIE_NAME = '__Host-pulseboard_session';
const DEFAULT_MAX_BODY_BYTES = 16 * 1024;
const COOKIE_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

function setAuthHeaders(reply: FastifyReply): void {
  reply.header('Cache-Control', 'no-store');
  reply.header('Pragma', 'no-cache');
}

function sendError(reply: FastifyReply, statusCode: number, code: ErrorCode, message: string): FastifyReply {
  return reply.code(statusCode).send(createApiErrorResponse({ code, message }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidLoginBody(value: unknown): value is LoginBody {
  if (!isRecord(value)) {
    return false;
  }

  const keys = Object.keys(value).sort();
  if (keys.length !== 2 || keys[0] !== 'email' || keys[1] !== 'password') {
    return false;
  }

  return (
    typeof value.email === 'string' &&
    value.email.trim().length > 0 &&
    value.email.length <= 320 &&
    typeof value.password === 'string' &&
    value.password.length > 0 &&
    value.password.length <= 256
  );
}

function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

function sendLoginFailure(reply: FastifyReply, error: unknown): FastifyReply {
  const code = errorCode(error);
  if (error instanceof AuthenticationRateLimitError || code === 'AUTH_RATE_LIMITED') {
    return sendError(reply, 429, 'AUTH_RATE_LIMITED', 'Too many authentication attempts');
  }

  // AuthenticationError and all unexpected auth failures intentionally share
  // the same client-visible response and never expose internal details.
  return sendError(reply, 401, 'AUTHENTICATION_FAILED', AUTHENTICATION_ERROR_MESSAGE);
}

function authRequestErrorHandler(error: FastifyError, _request: FastifyRequest, reply: FastifyReply): void {
  setAuthHeaders(reply);
  if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    reply.code(413).send(createApiErrorResponse({
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request body is too large',
    }));
    return;
  }
  reply.code(400).send(createApiErrorResponse({
    code: 'VALIDATION_ERROR',
    message: 'Invalid request body',
  }));
}

function validateOptions(options: AuthRouteOptions, cookieName: string, maxBodyBytes: number): void {
  if (options.environment === 'production' && cookieName !== DEFAULT_PRODUCTION_COOKIE_NAME) {
    throw new Error(`production requires cookieName ${DEFAULT_PRODUCTION_COOKIE_NAME}`);
  }
  if (!COOKIE_NAME_PATTERN.test(cookieName)) {
    throw new Error('cookieName must be a valid cookie name');
  }
  if (cookieName.startsWith('__Host-') && options.environment !== 'production') {
    throw new Error('__Host- cookies require production');
  }
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1) {
    throw new Error('maxBodyBytes must be a positive integer');
  }

  if (options.environment === 'production' && options.allowedOrigin === undefined) {
    throw new Error('allowedOrigin is required in production');
  }
  if (options.allowedOrigin !== undefined) {
    if (options.allowedOrigin.length === 0) {
      throw new Error('allowedOrigin must not be empty');
    }
    let origin: URL;
    try {
      origin = new URL(options.allowedOrigin);
    } catch {
      throw new Error(
        options.environment === 'production'
          ? 'allowedOrigin must be a valid HTTPS origin'
          : 'allowedOrigin must be a valid origin',
      );
    }
    const isValidOrigin =
      origin.origin === options.allowedOrigin &&
      origin.username === '' &&
      origin.password === '' &&
      origin.pathname === '/' &&
      origin.search === '' &&
      origin.hash === '' &&
      origin.protocol !== 'javascript:';
    if (!isValidOrigin || (options.environment === 'production' && origin.protocol !== 'https:')) {
      throw new Error(
        options.environment === 'production'
          ? 'allowedOrigin must be a valid HTTPS origin'
          : 'allowedOrigin must be a valid origin',
      );
    }
  }
}

export function registerAuthRoutes(app: FastifyInstance, options: AuthRouteOptions): void {
  const cookieName = options.cookieName ?? (
    options.environment === 'production'
      ? DEFAULT_PRODUCTION_COOKIE_NAME
      : DEFAULT_DEVELOPMENT_COOKIE_NAME
  );
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  validateOptions(options, cookieName, maxBodyBytes);
  const cookie = sessionCookieOptions({ ...process.env, NODE_ENV: options.environment });

  const prepareAuthRequest = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> => {
    setAuthHeaders(reply);
    if (options.allowedOrigin !== undefined && request.headers.origin !== options.allowedOrigin) {
      return sendError(reply, 403, 'ORIGIN_FORBIDDEN', 'Origin is not allowed');
    }
  };

  app.post<{ Body: unknown }>('/auth/login', {
    bodyLimit: maxBodyBytes,
    onRequest: prepareAuthRequest,
    errorHandler: authRequestErrorHandler,
  }, async (request, reply) => {
    if (reply.sent) {
      return reply;
    }
    if (!isValidLoginBody(request.body)) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid request body');
    }

    try {
      const result = await options.authService.login(request.body.email, request.body.password, {
        ip: request.ip,
      });
      const maxAge = cookie.maxAge;
      reply.header(
        'Set-Cookie',
        `${cookieName}=${encodeURIComponent(result.token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${cookie.secure ? '; Secure' : ''}`,
      );
      return reply.code(200).send({
        user: {
          id: result.user.id,
          email: result.user.email,
          displayName: result.user.displayName,
        },
        session: {
          id: result.session.id,
          createdAt: result.session.createdAt,
          expiresAt: result.session.expiresAt,
        },
      });
    } catch (error) {
      return sendLoginFailure(reply, error);
    }
  });

  app.post<{ Body: unknown }>('/auth/logout', {
    bodyLimit: maxBodyBytes,
    onRequest: prepareAuthRequest,
    errorHandler: authRequestErrorHandler,
  }, async (request, reply) => {
    if (reply.sent) {
      return reply;
    }
    if (request.body !== undefined) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid request body');
    }

    const token = cookieValue(request, cookieName);
    if (token !== null) {
      try {
        await options.authService.logout(token);
      } catch {
        // Logout is deliberately idempotent and never reveals token validity.
      }
    }

    reply.header(
      'Set-Cookie',
      `${cookieName}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${cookie.secure ? '; Secure' : ''}`,
    );
    return reply.code(204).send();
  });

  app.get('/auth/session', {
    onRequest: async (_request, reply) => {
      setAuthHeaders(reply);
    },
  }, async (request, reply) => {
    const token = cookieValue(request, cookieName);
    if (token === null) {
      return sendError(reply, 401, 'SESSION_INVALID', 'Invalid session');
    }

    try {
      const session = await options.authService.resolveSession(token);
      if (session === null) {
        return sendError(reply, 401, 'SESSION_INVALID', 'Invalid session');
      }
      return reply.code(200).send({
        userId: session.userId,
        sessionId: session.id,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        expiresAt: session.expiresAt,
      });
    } catch {
      return sendError(reply, 401, 'SESSION_INVALID', 'Invalid session');
    }
  });
}
