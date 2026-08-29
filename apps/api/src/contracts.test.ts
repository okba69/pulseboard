import { describe, expect, it } from 'vitest';
import { createApiErrorResponse } from '../../../packages/contracts/src/errors';
import {
  HEALTH_LIVE_RESPONSE,
  HEALTH_READY_RESPONSE,
} from '../../../packages/contracts/src/health';
import type { ApiErrorResponse } from '../../../packages/contracts/src/errors';
import type {
  HealthLiveResponse,
  HealthReadyResponse,
} from '../../../packages/contracts/src/health';

describe('shared API contracts', () => {
  it('describes serializable live and ready health responses', () => {
    const live: HealthLiveResponse = HEALTH_LIVE_RESPONSE;
    const ready: HealthReadyResponse = HEALTH_READY_RESPONSE;

    expect(JSON.parse(JSON.stringify(live))).toEqual({ status: 'ok' });
    expect(JSON.parse(JSON.stringify(ready))).toEqual({ status: 'ready' });
  });

  it('describes a stable, non-sensitive error envelope', () => {
    const error = createApiErrorResponse({
      code: 'VALIDATION_ERROR',
      message: 'The request is invalid.',
      requestId: 'request-123',
      details: {
        field: 'name',
        reason: 'required',
        retryable: false,
      },
      stack: 'must not be exposed',
    } as ApiErrorResponse & { stack: string });

    expect(JSON.parse(JSON.stringify(error))).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'The request is invalid.',
      requestId: 'request-123',
      details: {
        field: 'name',
        reason: 'required',
        retryable: false,
      },
    });
    expect(error).not.toHaveProperty('stack');
    expect(error).not.toHaveProperty('cause');
  });

  it('recursively removes case-insensitive sensitive detail keys', () => {
    const error = createApiErrorResponse({
      code: 'INTERNAL_ERROR',
      message: 'The request failed.',
      details: {
        password: 'top-level-password',
        Token: 'top-level-token',
        stack: 'top-level-stack',
        cause: 'top-level-cause',
        authorization: 'top-level-authorization',
        secret: 'top-level-secret',
        cookie: 'top-level-cookie',
        credential: 'top-level-credential',
        API_KEY: 'top-level-api-key',
        access_key: 'top-level-access-key',
        private_key: 'top-level-private-key',
        session: 'top-level-session',
        safe: 'retained',
        nested: {
          PASSWORD: 'nested-password',
          token: 'nested-token',
          StAcK: 'nested-stack',
          CaUsE: 'nested-cause',
          AUTHORIZATION: 'nested-authorization',
          safe: 'nested-retained',
          items: [
            { password: 'array-password', safe: 'array-retained' },
            { TOKEN: 'array-token', safe: 'second-array-retained' },
          ],
        },
      },
    });

    expect(JSON.parse(JSON.stringify(error))).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'The request failed.',
      details: {
        safe: 'retained',
        nested: {
          safe: 'nested-retained',
          items: [
            { safe: 'array-retained' },
            { safe: 'second-array-retained' },
          ],
        },
      },
    });

    const serialized = JSON.stringify(error);
    expect(serialized).not.toMatch(
      /password|token|stack|cause|authorization|secret|cookie|credential|api_key|access_key|private_key|session/i,
    );
  });
});
