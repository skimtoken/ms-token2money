import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import worker from "../index";
import { signJwt } from "../src/auth/crypto";
import { AuthConfigError, getJwtSecret } from "../src/auth/middleware";
import type { Env } from "../src/types";

const REAL_SECRET = "prod_secret_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d";
const OLD_PUBLIC_DEFAULT_SECRET = "token2money_jwt_secret_cf_hyperdrive_2026";
const CTX = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

interface MockUserRow {
  id: string;
  email: string;
  role: string;
  status: string;
}

let mockUsers: MockUserRow[] = [];
let mockActiveKeyUsers = new Set<string>();

function setupMockDb() {
  (globalThis as any).__T2M_TEST_PGDB__ = () => {
    const queryFn = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sqlText = strings.join("?");
      if (sqlText.includes("FROM t2m_users WHERE id =")) {
        const id = String(values[0] ?? "");
        return mockUsers.filter((u) => u.id === id);
      }
      if (sqlText.includes("has_active_key")) {
        const uid = String(values[0] ?? "");
        return [{ has_active_key: mockActiveKeyUsers.has(uid), available_balance_usd: 0 }];
      }
      if (sqlText.includes("FROM t2m_provider_keys")) {
        return [];
      }
      return [];
    };
    const handler: any = queryFn;
    handler.unsafe = async () => [];
    handler.begin = async (cb: (tx: any) => Promise<any>) => cb(handler);
    return handler;
  };
}

function makeEnv(overrides: Partial<Env> = {}): Env {
  return {
    DB: "mock",
    JWT_SECRET: REAL_SECRET,
    ...overrides,
  };
}

describe("P0-11 & P0-4: Fail-Closed JWT_SECRET and Authenticated Gateway", () => {
  beforeEach(() => {
    mockUsers = [
      { id: "u_active_1", email: "user@token2money.com", role: "user", status: "active" },
      { id: "u_suspended_1", email: "bad@token2money.com", role: "user", status: "suspended" },
    ];
    mockActiveKeyUsers = new Set(["u_active_1"]);
    setupMockDb();
  });

  it("rejects missing, empty, or short JWT_SECRET with AuthConfigError", () => {
    assert.throws(() => getJwtSecret({ DB: "mock" }), AuthConfigError);
    assert.throws(() => getJwtSecret({ DB: "mock", JWT_SECRET: "   " }), AuthConfigError);
    assert.throws(() => getJwtSecret({ DB: "mock", JWT_SECRET: "short-secret" }), AuthConfigError);
    assert.equal(getJwtSecret(makeEnv()), REAL_SECRET);
  });

  it("fails closed with 503 when JWT_SECRET is not configured", async () => {
    const noSecretEnv = makeEnv({ JWT_SECRET: undefined });
    const forgedJwt = await signJwt(
      { sub: "u_admin", email: "admin@token2money.com", role: "admin", exp: Math.floor(Date.now() / 1000) + 3600, iat: 1 },
      OLD_PUBLIC_DEFAULT_SECRET
    );

    const reqAdmin = new Request("https://token2money.com/api/payouts/admin/process", {
      method: "POST",
      headers: { Authorization: `Bearer ${forgedJwt}`, "Content-Type": "application/json" },
      body: JSON.stringify({ payout_id: "po_1", action: "complete" }),
    });
    const resAdmin = await worker.fetch(reqAdmin, noSecretEnv, CTX);
    assert.equal(resAdmin.status, 503);

    const reqChat = new Request("https://token2money.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] }),
    });
    const resChat = await worker.fetch(reqChat, noSecretEnv, CTX);
    assert.equal(resChat.status, 503);
  });

  it("returns 401 when admin or user endpoints receive a JWT signed with legacy DEFAULT_JWT_SECRET", async () => {
    const forgedAdminJwt = await signJwt(
      {
        sub: "u_forged_admin",
        email: "attacker@evil.com",
        role: "admin",
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000),
      },
      OLD_PUBLIC_DEFAULT_SECRET
    );

    const resAdmin = await worker.fetch(
      new Request("https://token2money.com/api/payouts/admin/process", {
        method: "POST",
        headers: { Authorization: `Bearer ${forgedAdminJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ payout_id: "po_1", action: "complete" }),
      }),
      makeEnv(),
      CTX
    );
    assert.equal(resAdmin.status, 401);

    const resWallets = await worker.fetch(
      new Request("https://token2money.com/api/wallets", {
        headers: { Cookie: `t2m_token=${encodeURIComponent(forgedAdminJwt)}` },
      }),
      makeEnv(),
      CTX
    );
    assert.equal(resWallets.status, 401);
  });

  it("rejects anonymous, malformed, expired, and suspended-user requests to /v1/chat/completions with 401", async () => {
    const env = makeEnv();

    for (const path of ["/v1/chat/completions", "/api/v1/chat/completions"]) {
      const anonRes = await worker.fetch(
        new Request(`https://token2money.com${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hello" }] }),
        }),
        env,
        CTX
      );
      assert.equal(anonRes.status, 401);
    }

    const forgedJwt = await signJwt(
      { sub: "u_active_1", email: "user@token2money.com", role: "user", exp: Math.floor(Date.now() / 1000) + 3600, iat: 1 },
      OLD_PUBLIC_DEFAULT_SECRET
    );
    const forgedChatRes = await worker.fetch(
      new Request("https://token2money.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${forgedJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hello" }] }),
      }),
      env,
      CTX
    );
    assert.equal(forgedChatRes.status, 401);

    const suspendedJwt = await signJwt(
      { sub: "u_suspended_1", email: "bad@token2money.com", role: "user", exp: Math.floor(Date.now() / 1000) + 3600, iat: 1 },
      REAL_SECRET
    );
    const suspendedChatRes = await worker.fetch(
      new Request("https://token2money.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${suspendedJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hello" }] }),
      }),
      env,
      CTX
    );
    assert.equal(suspendedChatRes.status, 401);
  });

  it("allows valid active user JWT or GATEWAY_API_KEY past gateway auth", async () => {
    const validJwt = await signJwt(
      { sub: "u_active_1", email: "user@token2money.com", role: "user", exp: Math.floor(Date.now() / 1000) + 3600, iat: 1 },
      REAL_SECRET
    );
    const res = await worker.fetch(
      new Request("https://token2money.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${validJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hello" }] }),
      }),
      makeEnv(),
      CTX
    );
    // Auth succeeds and hits pool exhaustion (503 NO_ACTIVE_KEYS) on empty pool
    assert.equal(res.status, 503);
    const body = (await res.json()) as { error?: { code?: string } };
    assert.equal(body.error?.code, "NO_ACTIVE_KEYS");

    const gwKey = "gw_live_token_99887766554433221100aabbccddeeff";
    const keyRes = await worker.fetch(
      new Request("https://token2money.com/v1/chat/completions", {
        method: "POST",
        headers: { "x-api-key": gwKey, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hello" }] }),
      }),
      makeEnv({ GATEWAY_API_KEY: gwKey }),
      CTX
    );
    assert.equal(keyRes.status, 503);
  });
});

describe("W2A-P1-05: Strict CORS Allowlist & Vary: Origin", () => {
  beforeEach(() => {
    mockUsers = [];
    setupMockDb();
  });

  it("never reflects malicious or untrusted origins and sets Vary: Origin", async () => {
    const env = makeEnv();
    const badOrigins = [
      "https://evil.com",
      "https://token2money.com.evil.com",
      "https://nottoken2money.com",
      "http://token2money.com",
      "https://evil.ryvius-note.workers.dev",
      "null",
    ];

    for (const origin of badOrigins) {
      const getRes = await worker.fetch(
        new Request("https://token2money.com/healthz", { headers: { Origin: origin } }),
        env,
        CTX
      );
      assert.equal(getRes.status, 200);
      assert.equal(getRes.headers.get("Access-Control-Allow-Origin"), null);
      assert.equal(getRes.headers.get("Access-Control-Allow-Credentials"), null);
      assert.match(getRes.headers.get("Vary") || "", /Origin/i);

      const optRes = await worker.fetch(
        new Request("https://token2money.com/api/wallets", {
          method: "OPTIONS",
          headers: { Origin: origin },
        }),
        env,
        CTX
      );
      assert.equal(optRes.status, 403);
      assert.equal(optRes.headers.get("Access-Control-Allow-Origin"), null);
      assert.equal(optRes.headers.get("Access-Control-Allow-Credentials"), null);
      assert.match(optRes.headers.get("Vary") || "", /Origin/i);
    }

    // Without Origin header, never emit wildcard '*' with credentials
    const noOriginRes = await worker.fetch(new Request("https://token2money.com/healthz"), env, CTX);
    assert.equal(noOriginRes.headers.get("Access-Control-Allow-Origin"), null);
    assert.equal(noOriginRes.headers.get("Access-Control-Allow-Credentials"), null);
    assert.match(noOriginRes.headers.get("Vary") || "", /Origin/i);
  });

  it("allows trusted origins with exact Origin reflection, Credentials, and Vary: Origin", async () => {
    const env = makeEnv();
    const goodOrigins = [
      "https://token2money.com",
      "https://www.token2money.com",
      "https://console.ryvius.win",
      "https://api.skimtoken.com",
      "https://ms-token2money-api.ryvius-note.workers.dev",
      "http://localhost:5173",
      "http://127.0.0.1:3000",
    ];

    for (const origin of goodOrigins) {
      const res = await worker.fetch(
        new Request("https://token2money.com/healthz", { headers: { Origin: origin } }),
        env,
        CTX
      );
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("Access-Control-Allow-Origin"), origin);
      assert.equal(res.headers.get("Access-Control-Allow-Credentials"), "true");
      assert.match(res.headers.get("Vary") || "", /Origin/i);

      const opt = await worker.fetch(
        new Request("https://token2money.com/api/payouts/request", {
          method: "OPTIONS",
          headers: { Origin: origin },
        }),
        env,
        CTX
      );
      assert.equal(opt.status, 204);
      assert.equal(opt.headers.get("Access-Control-Allow-Origin"), origin);
      assert.equal(opt.headers.get("Access-Control-Allow-Credentials"), "true");
      assert.match(opt.headers.get("Vary") || "", /Origin/i);
    }
  });
});
