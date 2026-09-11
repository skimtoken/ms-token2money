// Token2Money utility functions

export function uid(prefix: string = ''): string {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  let id = '';
  for (let i = 0; i < 16; i++) {
    id += chars[array[i] % chars.length];
  }
  return prefix ? `${prefix}_${id}` : id;
}

export function maskApiKey(key: string): string {
  if (!key) return '';
  const trimmed = key.trim();
  if (trimmed.length <= 12) {
    return trimmed.slice(0, 3) + '***' + trimmed.slice(-3);
  }
  const prefix = trimmed.slice(0, 7);
  const suffix = trimmed.slice(-4);
  return `${prefix}...${suffix}`;
}

export function getCorsHeaders(request: Request): Headers {
  const origin = request.headers.get('Origin') || '*';
  const headers = new Headers();
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Baggage, Sentry-Trace');
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set('Access-Control-Max-Age', '86400');
  return headers;
}

export function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorResponse(message: string, status = 400, code = 'ERROR', extraHeaders?: HeadersInit): Response {
  return json({ ok: false, error: message, code }, status, extraHeaders);
}

export function okResponse(data: Record<string, unknown> = {}, extraHeaders?: HeadersInit): Response {
  return json({ ok: true, ...data }, 200, extraHeaders);
}
