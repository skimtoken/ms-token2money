import { Env, AuthClaims } from "../types";
import { getDb } from "../db";
import { verifyJwt, timingSafeEqual } from "./crypto";
import { errorResponse, getCorsHeaders } from "../utils";

const MIN_JWT_SECRET_LENGTH = 32;

export class AuthConfigError extends Error {
  readonly status = 503;
  readonly code = "AUTH_MISCONFIGURED";

  constructor(message = "JWT_SECRET is not configured") {
    super(message);
    this.name = "AuthConfigError";
  }
}

/**
 * Strictly resolve JWT_SECRET from Worker Secrets (Fail-Closed).
 */
export function getJwtSecret(env: Env): string {
  const secret = typeof env.JWT_SECRET === "string" ? env.JWT_SECRET.trim() : "";
  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new AuthConfigError("JWT_SECRET is not configured or below minimum strength");
  }
  return secret;
}

function extractBearerHeader(request: Request): string | null {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token || null;
}

function extractCookieToken(request: Request): string | null {
  const cookieHeader = request.headers.get("Cookie");
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(";").map((c) => c.trim());
  for (const cookie of cookies) {
    if (cookie.startsWith("t2m_token=")) {
      try {
        const val = decodeURIComponent(cookie.slice("t2m_token=".length)).trim();
        return val || null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function extractToken(request: Request): string | null {
  return extractBearerHeader(request) ?? extractCookieToken(request);
}

export function extractGatewayToken(request: Request): string | null {
  const bearer = extractBearerHeader(request);
  if (bearer) return bearer;
  const apiKeyHeader = request.headers.get("x-api-key")?.trim();
  if (apiKeyHeader) return apiKeyHeader;
  return extractCookieToken(request);
}

export async function getAuthUser(request: Request, env: Env): Promise<AuthClaims | null> {
  const secret = getJwtSecret(env);
  const token = extractToken(request);
  if (!token) return null;
  return await verifyJwt(token, secret);
}

export async function requireAuth(request: Request, env: Env): Promise<AuthClaims> {
  const user = await getAuthUser(request, env);
  if (!user) {
    const cors = getCorsHeaders(request, env);
    throw errorResponse("Unauthorized. Please log in first.", 401, "UNAUTHORIZED", cors);
  }
  return user;
}

/**
 * Authenticate callers to /v1/chat/completions (Bearer JWT of an active user, or configured GATEWAY_API_KEY).
 */
export async function requireGatewayAuth(
  request: Request,
  env: Env
): Promise<{ authType: "jwt" | "gateway_key"; userId: string }> {
  const secret = getJwtSecret(env);
  const token = extractGatewayToken(request);
  const cors = getCorsHeaders(request, env);

  if (!token) {
    throw errorResponse("Unauthorized. Valid Bearer token or API key required.", 401, "UNAUTHORIZED", cors);
  }

  const configuredKey = typeof env.GATEWAY_API_KEY === "string" ? env.GATEWAY_API_KEY.trim() : "";
  if (configuredKey.length >= MIN_JWT_SECRET_LENGTH && timingSafeEqual(token, configuredKey)) {
    return { authType: "gateway_key", userId: "gateway_key" };
  }

  const claims = await verifyJwt(token, secret);
  if (!claims) {
    throw errorResponse("Unauthorized. Invalid or expired API token.", 401, "UNAUTHORIZED", cors);
  }

  const sql = getDb(env);
  const rows = (await sql`
    SELECT id, status FROM t2m_users WHERE id = ${claims.sub} LIMIT 1
  `) as unknown as Array<{ id: string; status: string }>;

  if (rows.length === 0 || rows[0].status !== "active") {
    throw errorResponse("Unauthorized. Account is inactive or not found.", 401, "UNAUTHORIZED", cors);
  }

  return { authType: "jwt", userId: rows[0].id };
}
