import type { FastifyRequest } from 'fastify';

/** Reads one cookie without accepting ambiguous duplicate names. */
export function cookieValue(request: FastifyRequest, cookieName: string): string | null {
  const header = request.headers.cookie;
  if (typeof header !== 'string') {
    return null;
  }

  let matches = 0;
  let decodedMatch: string | null = null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== cookieName) {
      continue;
    }

    matches += 1;
    if (matches > 1) {
      return null;
    }

    let value = part.slice(separator + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1);
    }
    try {
      decodedMatch = decodeURIComponent(value);
    } catch {
      decodedMatch = value;
    }
  }

  return matches === 1 ? decodedMatch : null;
}
