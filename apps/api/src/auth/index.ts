export {
  AUTHENTICATION_ERROR_MESSAGE,
  AuthenticationError,
  AuthenticationRateLimitError,
  createAuthService,
  type AuthService,
  type AuthServiceOptions,
  type LoginContext,
  type LoginRateLimitOptions,
  type LoginResult,
  type PublicAuthUser,
  type ResolvedSession,
} from './service';
export {
  registerAuthRoutes,
  type AuthEnvironment,
  type AuthRouteOptions,
} from './routes';
