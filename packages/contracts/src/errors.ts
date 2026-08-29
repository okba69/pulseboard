export type JsonPrimitive = string | number | boolean | null;
export type SafeJsonValue =
  | JsonPrimitive
  | readonly SafeJsonValue[]
  | { readonly [key: string]: SafeJsonValue };

/** JSON-serializable details only; never expose stack traces or internal causes. */
export type SafeErrorDetails = Readonly<Record<string, SafeJsonValue>>;

export interface ApiErrorResponse {
  readonly code: string;
  readonly message: string;
  readonly requestId?: string;
  readonly details?: SafeErrorDetails;
}

const MAX_SANITIZATION_DEPTH = 10;
const MAX_SANITIZATION_ENTRIES = 100;
const SENSITIVE_KEYS = new Set(
  [
    'password',
    'token',
    'secret',
    'stack',
    'cause',
    'authorization',
    'cookie',
    'credential',
    'api_key',
    'access_key',
    'private_key',
    'session',
  ].map((key) => key.replaceAll('_', '').toLowerCase()),
);

type SanitizedJsonValue = SafeJsonValue | undefined;

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(key.replaceAll('_', '').toLowerCase());
}

function defineSafeProperty(
  target: Record<string, SafeJsonValue>,
  key: string,
  value: SafeJsonValue,
): void {
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    value,
    writable: true,
  });
}

/**
 * Recursively keeps JSON-safe values and drops sensitive or unsupported data.
 * Cycles and objects deeper than MAX_SANITIZATION_DEPTH are dropped. Values
 * omitted from objects are omitted; values omitted from arrays become null.
 */
function sanitizeJsonValue(
  value: unknown,
  depth: number,
  ancestors: WeakSet<object>,
): SanitizedJsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value !== 'object') {
    return undefined;
  }

  if (depth >= MAX_SANITIZATION_DEPTH || ancestors.has(value)) {
    return undefined;
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const result: SafeJsonValue[] = [];
      const length = Math.min(value.length, MAX_SANITIZATION_ENTRIES);

      for (let index = 0; index < length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        const item = descriptor && 'value' in descriptor
          ? sanitizeJsonValue(descriptor.value, depth + 1, ancestors)
          : undefined;
        result.push(item === undefined ? null : item);
      }

      return result;
    }

    const result: Record<string, SafeJsonValue> = {};
    const keys = Object.keys(value).slice(0, MAX_SANITIZATION_ENTRIES);

    for (const key of keys) {
      if (isSensitiveKey(key)) {
        continue;
      }

      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !('value' in descriptor)) {
        continue;
      }

      const sanitized = sanitizeJsonValue(descriptor.value, depth + 1, ancestors);
      if (sanitized !== undefined) {
        defineSafeProperty(result, key, sanitized);
      }
    }

    return result;
  } catch {
    // Unusual objects/proxies/getters must not make error handling throw.
    return undefined;
  } finally {
    ancestors.delete(value);
  }
}

function sanitizeDetails(details: unknown): SafeErrorDetails | undefined {
  const sanitized = sanitizeJsonValue(details, 0, new WeakSet<object>());

  if (
    sanitized === null ||
    typeof sanitized !== 'object' ||
    Array.isArray(sanitized)
  ) {
    return undefined;
  }

  return sanitized as SafeErrorDetails;
}

/** Projects an error input onto the public, non-sensitive API envelope. */
export function createApiErrorResponse(input: ApiErrorResponse): ApiErrorResponse {
  const { code, message, requestId, details } = input;
  const safeDetails = details === undefined ? undefined : sanitizeDetails(details);

  return {
    code,
    message,
    ...(requestId === undefined ? {} : { requestId }),
    ...(safeDetails === undefined ? {} : { details: safeDetails }),
  };
}
