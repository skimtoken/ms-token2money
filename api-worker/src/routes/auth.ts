// Auth Routes for Token2Money
import { Env, User } from "../types";
import { getDb } from "../db";
import { hashPassword, verifyPassword, signJwt } from "../auth/crypto";
import { getJwtSecret, getAuthUser, requireAuth, AuthConfigError } from "../auth/middleware";
import { uid, okResponse, errorResponse, json } from "../utils";

export async function handleAuthRoutes(request: Request, env: Env, pathname: string): Promise<Response> {
  const method = request.method;
  const sql = getDb(env);

  // POST /api/auth/register
  if (method === "POST" && pathname === "/api/auth/register") {
    try {
      const jwtSecret = getJwtSecret(env);
      const body = (await request.json()) as Record<string, unknown>;
      const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
      const password = typeof body?.password === "string" ? body.password.trim() : "";
      const nickname =
        typeof body?.nickname === "string" && body.nickname.trim()
          ? body.nickname.trim()
          : email?.split("@")[0] || "Contributor";

      if (!email || !email.includes("@")) {
        return errorResponse("Please provide a valid email address.", 400);
      }
      if (!password || password.length < 6) {
        return errorResponse("Password must be at least 6 characters long.", 400);
      }

      // Check if user already exists
      const existing = await sql`SELECT id FROM t2m_users WHERE email = ${email} LIMIT 1`;
      if (existing.length > 0) {
        return errorResponse("An account with this email already exists.", 409, "EMAIL_EXISTS");
      }

      const { hash, salt } = await hashPassword(password);
      const userId = uid("u");

      // Insert new user
      await sql`
        INSERT INTO t2m_users (id, email, password_hash, salt, nickname, role, status, created_at, updated_at)
        VALUES (${userId}, ${email}, ${hash}, ${salt}, ${nickname}, 'user', 'active', NOW(), NOW())
      `;

      // Initialize balance
      await sql`
        INSERT INTO t2m_user_balances (user_id, total_earned_usd, available_balance_usd, frozen_balance_usd, withdrawn_usd, updated_at)
        VALUES (${userId}, 0, 0, 0, 0, NOW())
        ON CONFLICT (user_id) DO NOTHING
      `;

      // Generate JWT
      const token = await signJwt(
        {
          sub: userId,
          email,
          role: "user",
          exp: Math.floor(Date.now() / 1000) + 86400 * 30, // 30 days
          iat: Math.floor(Date.now() / 1000),
        },
        jwtSecret
      );

      const headers = new Headers();
      headers.set(
        "Set-Cookie",
        `t2m_token=${encodeURIComponent(token)}; Path=/; Max-Age=${86400 * 30}; SameSite=Lax; Secure; HttpOnly`
      );

      return okResponse(
        {
          token,
          user: {
            id: userId,
            email,
            nickname,
            role: "user",
            status: "active",
          },
        },
        headers
      );
    } catch (err) {
      if (err instanceof AuthConfigError) throw err;
      if (err instanceof SyntaxError) return errorResponse("Invalid JSON request body.", 400);
      return errorResponse("Registration failed: " + (err as Error).message, 500);
    }
  }

  // POST /api/auth/login
  if (method === "POST" && pathname === "/api/auth/login") {
    try {
      const jwtSecret = getJwtSecret(env);
      const body = (await request.json()) as Record<string, unknown>;
      const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
      const password = typeof body?.password === "string" ? body.password.trim() : "";

      if (!email || !password) {
        return errorResponse("Email and password are required.", 400);
      }

      const users = (await sql`
        SELECT * FROM t2m_users WHERE email = ${email} LIMIT 1
      `) as unknown as User[];

      if (users.length === 0) {
        return errorResponse("Invalid email or password.", 401, "INVALID_CREDENTIALS");
      }

      const user = users[0];
      if (user.status === "suspended") {
        return errorResponse("Your account has been suspended.", 403, "ACCOUNT_SUSPENDED");
      }
      if (user.status !== "active") {
        return errorResponse("Your account is not active.", 403, "ACCOUNT_INACTIVE");
      }

      const isValid = await verifyPassword(password, user.password_hash || "", user.salt || "");
      if (!isValid) {
        return errorResponse("Invalid email or password.", 401, "INVALID_CREDENTIALS");
      }

      const token = await signJwt(
        {
          sub: user.id,
          email: user.email,
          role: user.role,
          exp: Math.floor(Date.now() / 1000) + 86400 * 30,
          iat: Math.floor(Date.now() / 1000),
        },
        jwtSecret
      );

      const headers = new Headers();
      headers.set(
        "Set-Cookie",
        `t2m_token=${encodeURIComponent(token)}; Path=/; Max-Age=${86400 * 30}; SameSite=Lax; Secure; HttpOnly`
      );

      return okResponse(
        {
          token,
          user: {
            id: user.id,
            email: user.email,
            nickname: user.nickname,
            role: user.role,
            status: user.status,
          },
        },
        headers
      );
    } catch (err) {
      if (err instanceof AuthConfigError) throw err;
      if (err instanceof SyntaxError) return errorResponse("Invalid JSON request body.", 400);
      return errorResponse("Login failed: " + (err as Error).message, 500);
    }
  }

  // GET /api/auth/me
  if (method === "GET" && pathname === "/api/auth/me") {
    const claims = await getAuthUser(request, env);
    if (!claims) {
      return errorResponse("Not logged in", 401, "UNAUTHORIZED");
    }

    const users = (await sql`SELECT id, email, nickname, role, status, created_at FROM t2m_users WHERE id = ${claims.sub} LIMIT 1`) as unknown as User[];
    if (users.length === 0) {
      return errorResponse("User not found", 404);
    }
    if (users[0].status === "suspended") {
      return errorResponse("Your account has been suspended.", 403, "ACCOUNT_SUSPENDED");
    }
    if (users[0].status !== "active") {
      return errorResponse("Your account is not active.", 403, "ACCOUNT_INACTIVE");
    }

    const balances = await sql`SELECT * FROM t2m_user_balances WHERE user_id = ${claims.sub} LIMIT 1`;
    const walletCount = await sql`SELECT count(*) as count FROM t2m_user_wallets WHERE user_id = ${claims.sub}`;
    const keyCount = await sql`SELECT count(*) as count, count(*) FILTER (WHERE status = 'active') as active_count FROM t2m_provider_keys WHERE user_id = ${claims.sub}`;

    return okResponse({
      user: users[0],
      balance: balances.length > 0 ? balances[0] : { total_earned_usd: 0, available_balance_usd: 0, frozen_balance_usd: 0, withdrawn_usd: 0 },
      wallets_count: Number(walletCount[0]?.count || 0),
      keys_count: Number(keyCount[0]?.count || 0),
      active_keys_count: Number(keyCount[0]?.active_count || 0),
    });
  }

  // POST /api/auth/logout
  if (method === "POST" && pathname === "/api/auth/logout") {
    const headers = new Headers();
    headers.set("Set-Cookie", "t2m_token=; Path=/; Max-Age=0; SameSite=Lax; Secure; HttpOnly");
    return okResponse({ message: "Logged out successfully" }, headers);
  }

  // PUT /api/auth/profile
  if (method === "PUT" && pathname === "/api/auth/profile") {
    const claims = await requireAuth(request, env);
    let body: { nickname?: string; newPassword?: string; currentPassword?: string };
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return errorResponse("Invalid JSON request body.", 400);
      }
      body = parsed as { nickname?: string; newPassword?: string; currentPassword?: string };
    } catch {
      return errorResponse("Invalid JSON request body.", 400);
    }

    if (typeof body.nickname === "string" && body.nickname.trim()) {
      await sql`UPDATE t2m_users SET nickname = ${body.nickname.trim()}, updated_at = NOW() WHERE id = ${claims.sub}`;
    }

    if (typeof body.newPassword === "string" && body.newPassword.length > 0) {
      const trimmedNew = body.newPassword.trim();
      if (trimmedNew.length < 6) {
        return errorResponse("Password must be at least 6 characters long.", 400);
      }
      if (!body.currentPassword) {
        return errorResponse("Current password is required to change password.", 400);
      }
      const users = (await sql`SELECT * FROM t2m_users WHERE id = ${claims.sub} LIMIT 1`) as unknown as User[];
      if (users.length === 0) return errorResponse("User not found", 404);

      const isValid = await verifyPassword(body.currentPassword, users[0].password_hash || "", users[0].salt || "");
      if (!isValid) return errorResponse("Incorrect current password", 400);

      const { hash, salt } = await hashPassword(trimmedNew);
      await sql`UPDATE t2m_users SET password_hash = ${hash}, salt = ${salt}, updated_at = NOW() WHERE id = ${claims.sub}`;
    }

    return okResponse({ message: "Profile updated successfully" });
  }

  return errorResponse("Not Found", 404);
}
