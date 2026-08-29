import { createHash, randomBytes } from 'node:crypto';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createApiErrorResponse } from '../../../../packages/contracts/src/errors';
import {
  MEMBERSHIP_ROLES,
  type MembershipRole,
  type WorkspaceRepository,
} from '../../../../packages/db/src/repositories/workspaces';
import type {
  InvitationRepository,
  InvitationMetadata,
} from '../../../../packages/db/src/repositories/invitations';
import { cookieValue } from '../auth/cookies';
import type { AuthEnvironment } from '../auth/routes';
import type { AuthService } from '../auth/service';

export interface WorkspaceRouteOptions {
  authService: AuthService;
  workspaceRepository: WorkspaceRepository;
  invitationRepository: InvitationRepository;
  environment: AuthEnvironment;
  cookieName?: string;
  allowedOrigin?: string;
  maxBodyBytes?: number;
}

type WorkspaceInvitationBody = {
  workspaceId: string;
  email: string;
  role: MembershipRole;
  expiresAt: string;
};

type AcceptanceBody = { token: string };
type WorkspaceQuery = { workspaceId: string };

type WorkspaceErrorCode =
  | 'VALIDATION_ERROR'
  | 'ORIGIN_FORBIDDEN'
  | 'SESSION_INVALID'
  | 'WORKSPACE_FORBIDDEN'
  | 'INVITATION_INVALID';

const DEFAULT_DEVELOPMENT_COOKIE_NAME = 'pulseboard_session';
const DEFAULT_PRODUCTION_COOKIE_NAME = '__Host-pulseboard_session';
const DEFAULT_MAX_BODY_BYTES = 16 * 1024;
const COOKIE_NAME_PATTERN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,256}$/;
const PRIVILEGED_ROLES = new Set<MembershipRole>(['owner', 'admin']);

function setPrivateHeaders(reply: FastifyReply): void {
  reply.header('Cache-Control', 'no-store');
  reply.header('Pragma', 'no-cache');
}

function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: WorkspaceErrorCode,
  message: string,
): FastifyReply {
  return reply.code(statusCode).send(createApiErrorResponse({ code, message }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value).sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

function isMembershipRole(value: unknown): value is MembershipRole {
  return typeof value === 'string' && (MEMBERSHIP_ROLES as readonly string[]).includes(value);
}

function isWorkspaceQuery(value: unknown): value is WorkspaceQuery {
  return isRecord(value) && hasExactKeys(value, ['workspaceId']) &&
    typeof value.workspaceId === 'string' && value.workspaceId.length > 0 && value.workspaceId.length <= 128;
}

function isInvitationBody(value: unknown): value is WorkspaceInvitationBody {
  return isRecord(value) && hasExactKeys(value, ['email', 'expiresAt', 'role', 'workspaceId']) &&
    typeof value.workspaceId === 'string' && value.workspaceId.length > 0 && value.workspaceId.length <= 128 &&
    typeof value.email === 'string' && value.email.trim().length > 0 && value.email.length <= 320 &&
    isMembershipRole(value.role) &&
    typeof value.expiresAt === 'string' && value.expiresAt.length > 0 && value.expiresAt.length <= 64;
}

function isAcceptanceBody(value: unknown): value is AcceptanceBody {
  return isRecord(value) && hasExactKeys(value, ['token']) &&
    typeof value.token === 'string' && TOKEN_PATTERN.test(value.token);
}

function normalizeEmail(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  return normalized.length <= 320 && EMAIL_PATTERN.test(normalized) ? normalized : null;
}

function futureDate(value: string, now: Date): Date | null {
  const result = new Date(value);
  return Number.isFinite(result.getTime()) && result > now ? result : null;
}

function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function generateInvitationToken(): string {
  return randomBytes(32).toString('base64url');
}

function validOrigin(originValue: string, environment: AuthEnvironment): boolean {
  try {
    const origin = new URL(originValue);
    return origin.origin === originValue &&
      origin.username === '' && origin.password === '' && origin.pathname === '/' &&
      origin.search === '' && origin.hash === '' && origin.protocol !== 'javascript:' &&
      (environment !== 'production' || origin.protocol === 'https:');
  } catch {
    return false;
  }
}

function validateOptions(options: WorkspaceRouteOptions, cookieName: string, maxBodyBytes: number): void {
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
  if (options.allowedOrigin !== undefined &&
      (options.allowedOrigin.length === 0 || !validOrigin(options.allowedOrigin, options.environment))) {
    throw new Error(
      options.environment === 'production'
        ? 'allowedOrigin must be a valid HTTPS origin'
        : 'allowedOrigin must be a valid origin',
    );
  }
}

function requestErrorHandler(error: FastifyError, _request: FastifyRequest, reply: FastifyReply): void {
  setPrivateHeaders(reply);
  if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
    sendError(reply, 413, 'VALIDATION_ERROR', 'Request body is too large');
    return;
  }
  sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid request body');
}

function publicInvitation(metadata: InvitationMetadata): Record<string, unknown> {
  return {
    id: metadata.id,
    workspaceId: metadata.workspaceId,
    email: metadata.email,
    role: metadata.role,
    expiresAt: metadata.expiresAt,
    acceptedAt: metadata.acceptedAt,
    invitedBy: metadata.invitedBy,
    createdAt: metadata.createdAt,
  };
}

async function requireUserId(
  request: FastifyRequest,
  reply: FastifyReply,
  options: WorkspaceRouteOptions,
  cookieName: string,
): Promise<string | null> {
  const token = cookieValue(request, cookieName);
  if (token === null) {
    sendError(reply, 401, 'SESSION_INVALID', 'Invalid session');
    return null;
  }
  try {
    const session = await options.authService.resolveSession(token);
    if (session === null) {
      sendError(reply, 401, 'SESSION_INVALID', 'Invalid session');
      return null;
    }
    return session.userId;
  } catch {
    sendError(reply, 401, 'SESSION_INVALID', 'Invalid session');
    return null;
  }
}

export function registerWorkspaceRoutes(app: FastifyInstance, options: WorkspaceRouteOptions): void {
  const cookieName = options.cookieName ?? (
    options.environment === 'production'
      ? DEFAULT_PRODUCTION_COOKIE_NAME
      : DEFAULT_DEVELOPMENT_COOKIE_NAME
  );
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  validateOptions(options, cookieName, maxBodyBytes);
  const prepareRequest = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    setPrivateHeaders(reply);
    if (request.method === 'POST' && options.allowedOrigin !== undefined &&
        request.headers.origin !== options.allowedOrigin) {
      sendError(reply, 403, 'ORIGIN_FORBIDDEN', 'Origin is not allowed');
    }
  };

  app.get<{ Querystring: unknown }>('/api/workspace/members', {
    onRequest: prepareRequest,
  }, async (request, reply) => {
    if (reply.sent) return reply;
    const userId = await requireUserId(request, reply, options, cookieName);
    if (userId === null) return reply;
    if (!isWorkspaceQuery(request.query)) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid request query');
    }

    let membership;
    try {
      membership = await options.workspaceRepository.getMembership(request.query.workspaceId, userId);
    } catch {
      return sendError(reply, 500, 'WORKSPACE_FORBIDDEN', 'Workspace access denied');
    }
    if (membership === null || membership.status !== 'active') {
      return sendError(reply, 403, 'WORKSPACE_FORBIDDEN', 'Workspace access denied');
    }

    try {
      const members = await options.invitationRepository.listWorkspaceMembers(request.query.workspaceId);
      return reply.code(200).send(members.map((member) => ({
        userId: member.userId,
        role: member.role,
        status: member.status,
        joinedAt: member.joinedAt,
        createdAt: member.createdAt,
      })));
    } catch {
      return sendError(reply, 500, 'WORKSPACE_FORBIDDEN', 'Workspace access denied');
    }
  });

  app.post<{ Body: unknown }>('/api/workspace/invitations', {
    bodyLimit: maxBodyBytes,
    onRequest: prepareRequest,
    errorHandler: requestErrorHandler,
  }, async (request, reply) => {
    if (reply.sent) return reply;
    const userId = await requireUserId(request, reply, options, cookieName);
    if (userId === null) return reply;
    if (!isInvitationBody(request.body)) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid request body');
    }

    const email = normalizeEmail(request.body.email);
    const expiresAt = futureDate(request.body.expiresAt, new Date());
    if (email === null || expiresAt === null) {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid request body');
    }

    let membership;
    try {
      membership = await options.workspaceRepository.getMembership(request.body.workspaceId, userId);
    } catch {
      return sendError(reply, 500, 'WORKSPACE_FORBIDDEN', 'Workspace access denied');
    }
    if (membership === null || membership.status !== 'active' || !PRIVILEGED_ROLES.has(membership.role)) {
      return sendError(reply, 403, 'WORKSPACE_FORBIDDEN', 'Workspace access denied');
    }

    try {
      const token = generateInvitationToken();
      const invitation = await options.invitationRepository.createInvitation(
        request.body.workspaceId,
        email,
        request.body.role,
        userId,
        hashInvitationToken(token),
        expiresAt,
      );
      return reply.code(201).send({
        id: invitation.id,
        email: invitation.email,
        role: invitation.role,
        expiresAt: invitation.expiresAt,
        delivery: 'not_configured',
      });
    } catch {
      return sendError(reply, 400, 'VALIDATION_ERROR', 'Invalid request body');
    }
  });

  app.post<{ Body: unknown }>('/api/workspace/invitations/accept', {
    bodyLimit: maxBodyBytes,
    onRequest: prepareRequest,
    errorHandler: requestErrorHandler,
  }, async (request, reply) => {
    if (reply.sent) return reply;
    const userId = await requireUserId(request, reply, options, cookieName);
    if (userId === null) return reply;
    if (!isAcceptanceBody(request.body)) {
      return sendError(reply, 400, 'INVITATION_INVALID', 'Invalid invitation');
    }

    try {
      const invitation = await options.invitationRepository.findInvitationForAcceptance(
        hashInvitationToken(request.body.token),
        new Date(),
      );
      if (invitation === null) {
        return sendError(reply, 400, 'INVITATION_INVALID', 'Invalid invitation');
      }
      const accepted = await options.invitationRepository.acceptInvitation(invitation.id, new Date());
      if (accepted === null) {
        return sendError(reply, 400, 'INVITATION_INVALID', 'Invalid invitation');
      }
      return reply.code(200).send(publicInvitation(accepted));
    } catch {
      return sendError(reply, 400, 'INVITATION_INVALID', 'Invalid invitation');
    }
  });

}
