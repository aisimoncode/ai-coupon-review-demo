const TOKEN_KEY_PATTERN = /(token|authorization|secret|password|cookie|apikey|api_key)/i;
const PHONE_KEY_PATTERN = /(phone|mobile|tel)/i;

const CN_PHONE_PATTERN = /(?<!\d)(1[3-9]\d)\d{4}(\d{4})(?!\d)/g;
const BEARER_TOKEN_PATTERN = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;

export function maskPhone(phone: string): string {
  const trimmed = phone.trim();
  if (/^1[3-9]\d{9}$/.test(trimmed)) {
    return `${trimmed.slice(0, 3)}****${trimmed.slice(7)}`;
  }
  if (trimmed.length >= 7) {
    return `${trimmed.slice(0, 3)}****${trimmed.slice(-2)}`;
  }
  return '***';
}

export function maskSensitiveText(input: string): string {
  return input
    .replace(BEARER_TOKEN_PATTERN, 'Bearer [REDACTED]')
    .replace(JWT_PATTERN, '[REDACTED_TOKEN]')
    .replace(CN_PHONE_PATTERN, '$1****$2');
}

function sanitizeValue(value: unknown, keyHint: string | undefined, seen: WeakSet<object>): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (keyHint && TOKEN_KEY_PATTERN.test(keyHint)) {
    return '[REDACTED]';
  }

  if (typeof value === 'string') {
    if (keyHint && PHONE_KEY_PATTERN.test(keyHint)) {
      return maskPhone(value);
    }
    return maskSensitiveText(value);
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    if (keyHint && PHONE_KEY_PATTERN.test(keyHint)) {
      return maskPhone(String(value));
    }
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);
    return value.map((item) => sanitizeValue(item, undefined, seen));
  }

  if (typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]';
    }
    seen.add(value);
    const sanitized: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      sanitized[k] = sanitizeValue(v, k, seen);
    }
    return sanitized;
  }

  return String(value);
}

export function sanitizeMeta(
  meta?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!meta) {
    return undefined;
  }
  return sanitizeValue(meta, undefined, new WeakSet<object>()) as Record<string, unknown>;
}
