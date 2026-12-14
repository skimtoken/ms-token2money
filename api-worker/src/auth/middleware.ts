import { Env, AuthClaims } from "../types";
import { getDb } from "../db";
import { verifyJwt, timingSafeEqualDigest } from "./crypto";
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
  const cors = getCorsHeaders(request, env);
  if (!user) {
    throw errorResponse("Unauthorized. Please log in first.", 401, "UNAUTHORIZED", cors);
  }

  const sql = getDb(env);
  const rows = (await sql`
    SELECT id, email, role, status FROM t2m_users WHERE id = ${user.sub} LIMIT 1
  `) as unknown as Array<{ id: string; email?: string; role: string; status: string }>;

  if (rows.length === 0 || rows[0].status !== "active") {
    throw errorResponse("Unauthorized. Account is inactive or not found.", 401, "UNAUTHORIZED", cors);
  }

  return {
    ...user,
    email: rows[0].email ?? user.email,
    role: rows[0].role ?? user.role,
  };
}

/**
 * Authenticate callers to /v1/chat/completions (GATEWAY_API_KEY or active user JWT with pool quota/key).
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
  if (configuredKey.length >= MIN_JWT_SECRET_LENGTH && (await timingSafeEqualDigest(token, configuredKey))) {
    return { authType: "gateway_key", userId: "gateway_key" };
  }

  const claims = await verifyJwt(token, secret);
  if (!claims) {
    throw errorResponse("Unauthorized. Invalid or expired API token.", 401, "UNAUTHORIZED", cors);
  }

  const sql = getDb(env);
  const rows = (await sql`
    SELECT id, role, status FROM t2m_users WHERE id = ${claims.sub} LIMIT 1
  `) as unknown as Array<{ id: string; role: string; status: string }>;

  if (rows.length === 0 || rows[0].status !== "active") {
    throw errorResponse("Unauthorized. Account is inactive or not found.", 401, "UNAUTHORIZED", cors);
  }

  if (rows[0].role !== "admin") {
    const quotaRows = (await sql`
      SELECT
        EXISTS(
          SELECT 1 FROM t2m_provider_keys
          WHERE user_id = ${rows[0].id}
            AND status = 'active'
            AND (quota_limit_usd <= 0 OR quota_used_usd < quota_limit_usd)
        ) AS has_active_key,
        COALESCE(
          (SELECT available_balance_usd FROM t2m_user_balances WHERE user_id = ${rows[0].id} LIMIT 1),
          0
        ) AS available_balance_usd
    `) as unknown as Array<{ has_active_key: boolean; available_balance_usd: string | number }>;

    const hasActiveKey = Boolean(quotaRows[0]?.has_active_key);
    const availableBalance = Number(quotaRows[0]?.available_balance_usd ?? 0);
    if (!hasActiveKey && (!Number.isFinite(availableBalance) || availableBalance <= 0)) {
      throw errorResponse(
        "Forbidden. Active contributed key or positive balance required to invoke gateway.",
        403,
        "INSUFFICIENT_QUOTA",
        cors
      );
    }
  }

  return { authType: "jwt", userId: rows[0].id };
}
