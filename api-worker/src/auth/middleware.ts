import { Env, AuthClaims } from "../types";
import { verifyJwt } from "./crypto";
import { errorResponse, getCorsHeaders } from "../utils";

export const DEFAULT_JWT_SECRET = "token2money_jwt_secret_cf_hyperdrive_2026";

export function getJwtSecret(env: Env): string {
  return (env.JWT_SECRET as string) || DEFAULT_JWT_SECRET;
}

export function extractToken(request: Request): string | null {
  const authHeader = request.headers.get("Authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }

  const cookieHeader = request.headers.get("Cookie");
  if (cookieHeader) {
    const cookies = cookieHeader.split(";").map((c) => c.trim());
    for (const cookie of cookies) {
      if (cookie.startsWith("t2m_token=")) {
        return decodeURIComponent(cookie.slice("t2m_token=".length));
      }
    }
  }

  return null;
}

export async function getAuthUser(request: Request, env: Env): Promise<AuthClaims | null> {
  const token = extractToken(request);
  if (!token) return null;
  return await verifyJwt(token, getJwtSecret(env));
}

export async function requireAuth(request: Request, env: Env): Promise<AuthClaims> {
  const user = await getAuthUser(request, env);
  if (!user) {
    const cors = getCorsHeaders(request);
    throw errorResponse("Unauthorized. Please log in first.", 401, "UNAUTHORIZED", cors);
  }
  return user;
}
