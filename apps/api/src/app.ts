import Fastify, { type FastifyInstance } from 'fastify';
import {
  HEALTH_LIVE_RESPONSE,
  HEALTH_READY_RESPONSE,
  type HealthLiveResponse,
  type HealthReadyResponse,
} from '../../../packages/contracts/src/health';
import {
  registerAuthRoutes,
  type AuthEnvironment,
  type AuthRouteOptions,
} from './auth/routes';
import {
  registerWorkspaceRoutes,
  type WorkspaceRouteOptions,
} from './workspaces/routes';

export type BuildAppOptions = Omit<AuthRouteOptions, 'environment' | 'authService'> & {
  authService?: AuthRouteOptions['authService'];
  environment?: AuthEnvironment;
  workspaceRepository?: WorkspaceRouteOptions['workspaceRepository'];
  invitationRepository?: WorkspaceRouteOptions['invitationRepository'];
};

function defaultEnvironment(): AuthEnvironment {
  return process.env.NODE_ENV?.trim().toLowerCase() === 'production'
    ? 'production'
    : 'development';
}

function validateCorsOrigin(allowedOrigin: string, environment: AuthEnvironment): void {
  if (allowedOrigin.length === 0) {
    throw new Error('allowedOrigin must not be empty');
  }
  let origin: URL;
  try {
    origin = new URL(allowedOrigin);
  } catch {
    throw new Error(
      environment === 'production'
        ? 'allowedOrigin must be a valid HTTPS origin'
        : 'allowedOrigin must be a valid origin',
    );
  }

  const isValidOrigin =
    origin.origin === allowedOrigin &&
    origin.username === '' &&
    origin.password === '' &&
    origin.pathname === '/' &&
    origin.search === '' &&
    origin.hash === '' &&
    origin.protocol !== 'javascript:';
  if (!isValidOrigin || (environment === 'production' && origin.protocol !== 'https:')) {
    throw new Error(
      environment === 'production'
        ? 'allowedOrigin must be a valid HTTPS origin'
        : 'allowedOrigin must be a valid origin',
    );
  }
}

function registerCors(app: FastifyInstance, allowedOrigin: string | undefined, environment: AuthEnvironment): void {
  if (allowedOrigin === undefined) {
    return;
  }
  validateCorsOrigin(allowedOrigin, environment);

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Vary', 'Origin');
    if (request.headers.origin === allowedOrigin) {
      reply.header('Access-Control-Allow-Origin', allowedOrigin);
      reply.header('Access-Control-Allow-Credentials', 'true');
      if (request.method === 'OPTIONS') {
        reply.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        reply.header('Access-Control-Allow-Headers', 'Content-Type');
        return reply.code(204).send();
      }
    } else if (request.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({ logger: false });

  const processEnvironment = defaultEnvironment();
  const environment = options.environment ?? processEnvironment;
  if ((options.authService !== undefined || options.workspaceRepository !== undefined) &&
      processEnvironment === 'production' && environment === 'development') {
    throw new Error('environment development conflicts with NODE_ENV production');
  }
  registerCors(app, options.allowedOrigin, environment);

  app.get<{ Reply: HealthLiveResponse }>('/health/live', async () => HEALTH_LIVE_RESPONSE);
  app.get<{ Reply: HealthReadyResponse }>('/health/ready', async () => HEALTH_READY_RESPONSE);

  const hasWorkspaceRepository = options.workspaceRepository !== undefined;
  const hasInvitationRepository = options.invitationRepository !== undefined;
  if (hasWorkspaceRepository !== hasInvitationRepository) {
    throw new Error('workspaceRepository and invitationRepository must be injected together');
  }

  if (options.authService !== undefined || hasWorkspaceRepository) {
    if (options.authService !== undefined) {
      // Auth is opt-in: callers must inject the service and, in production, the
      // validated origin. buildApp() alone only exposes health endpoints.
      registerAuthRoutes(app, {
        authService: options.authService,
        environment,
        cookieName: options.cookieName,
        allowedOrigin: options.allowedOrigin,
        maxBodyBytes: options.maxBodyBytes,
      });
    }

    if (options.workspaceRepository !== undefined && options.invitationRepository !== undefined && options.authService !== undefined) {
      registerWorkspaceRoutes(app, {
        authService: options.authService,
        workspaceRepository: options.workspaceRepository,
        invitationRepository: options.invitationRepository,
        environment,
        cookieName: options.cookieName,
        allowedOrigin: options.allowedOrigin,
        maxBodyBytes: options.maxBodyBytes,
      });
    }
  }

  return app;
}
