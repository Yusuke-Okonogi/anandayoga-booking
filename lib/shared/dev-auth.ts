export function isLoopbackSupabaseUrl(value: string | undefined): boolean {
  if (!value) return false;

  try {
    const url = new URL(value);
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  } catch {
    return false;
  }
}

/** Host header (e.g. "127.0.0.1:3000", "[::1]:3000") points at this machine. */
export function isLoopbackHostHeader(value: string | null | undefined): boolean {
  if (!value) return false;
  const host = value.trim().toLowerCase().replace(/:\d+$/, '').replace(/^\[(.*)\]$/, '$1');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function sameOrigin(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false;

  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
}

export function isApprovedDevelopmentSupabaseUrl(
  value: string | undefined,
  explicitlyApprovedUrl: string | undefined,
): boolean {
  return isLoopbackSupabaseUrl(value) || sameOrigin(value, explicitlyApprovedUrl);
}
