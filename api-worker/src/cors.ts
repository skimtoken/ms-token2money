import { Env } from "./types";

const TRUSTED_CORS_APEXES = ["token2money.com", "skimtoken.com", "ryvius.win"] as const;
const TRUSTED_EXACT_HOSTS = new Set<string>(["ms-token2money-api.ryvius-note.workers.dev"]);
const HOST_LABEL_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

const ALLOW_METHODS = "GET, POST, PUT, DELETE, OPTIONS, PATCH";
const ALLOW_HEADERS =
  "Content-Type, Authorization, X-Requested-With, Idempotency-Key, X-API-Key, Baggage, Sentry-Trace";

export interface ParsedCorsOrigin {
  origin: string;
  host: string;
  protocol: "http:" | "https:";
}

function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  return h === "localhost" || h === "127.0.0.1";
}

function hostMatchesDomain(host: string, apex: string): boolean {
  const h = host.toLowerCase();
  const d = apex.toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

/** Parse and strictly validate an Origin header value. */
export function parseStrictOrigin(raw: string | null | undefined): ParsedCorsOrigin | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "null" || /[\s\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.origin !== trimmed) return null;
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null;
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;

  const host = parsed.hostname.toLowerCase();
  if (!host || host.length > 253 || host.includes("..") || !HOST_LABEL_RE.test(host)) {
    return null;
  }

  // Only allow plain http:// for local loopback development
  if (parsed.protocol === "http:" && !isLoopbackHost(host)) return null;
  // Disallow non-standard ports on non-loopback https origins
  if (parsed.protocol === "https:" && !isLoopbackHost(host) && parsed.port !== "") return null;

  return { origin: parsed.origin, host, protocol: parsed.protocol };
}

/** Resolve whether the request Origin is allowed for credentialed CORS. */
export function resolveAllowedCorsOrigin(
  rawOrigin: string | null | undefined,
  env?: Env
): string | null {
  const parsed = parseStrictOrigin(rawOrigin);
  if (!parsed) return null;

  if (isLoopbackHost(parsed.host)) return parsed.origin;
  if (parsed.protocol !== "https:") return null;

  if (TRUSTED_EXACT_HOSTS.has(parsed.host)) return parsed.origin;
  if (TRUSTED_CORS_APEXES.some((apex) => hostMatchesDomain(parsed.host, apex))) {
    return parsed.origin;
  }

  if (env?.CORS_ALLOWED_ORIGINS) {
    const extra = env.CORS_ALLOWED_ORIGINS.split(",")
      .map((item) => parseStrictOrigin(item)?.origin)
      .filter((item): item is string => Boolean(item));
    if (extra.includes(parsed.origin)) return parsed.origin;
  }

  return null;
}

export function appendVaryOrigin(headers: Headers): void {
  const existing = headers.get("Vary");
  if (!existing) {
    headers.set("Vary", "Origin");
    return;
  }
  const tokens = existing.split(",").map((s) => s.trim().toLowerCase());
  if (!tokens.includes("origin")) {
    headers.set("Vary", `${existing}, Origin`);
  }
}

export function buildStrictCorsHeaders(request: Request, env?: Env): Headers {
  const headers = new Headers();
  appendVaryOrigin(headers);
  const allowedOrigin = resolveAllowedCorsOrigin(request.headers.get("Origin"), env);
  if (allowedOrigin) {
    headers.set("Access-Control-Allow-Origin", allowedOrigin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Allow-Methods", ALLOW_METHODS);
    headers.set("Access-Control-Allow-Headers", ALLOW_HEADERS);
    headers.set("Access-Control-Max-Age", "86400");
  }
  return headers;
}

export function applyCorsToResponse(res: Response, request: Request, env?: Env): Response {
  const headers = new Headers(res.headers);
  headers.delete("Access-Control-Allow-Origin");
  headers.delete("Access-Control-Allow-Credentials");
  appendVaryOrigin(headers);

  const strict = buildStrictCorsHeaders(request, env);
  strict.forEach((value, key) => {
    if (key.toLowerCase() !== "vary") {
      headers.set(key, value);
    }
  });

  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}
