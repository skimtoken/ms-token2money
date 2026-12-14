import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import worker from "../index";
import { signJwt, timingSafeEqualDigest } from "../src/auth/crypto";
import { validateSafeUpstreamBaseUrl, UrlSafetyError } from "../src/url-safety";
import type { Env } from "../src/types";

const REAL_SECRET = "prod_secret_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d";
const CTX = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

interface SimState {
  users: Array<{ id: string; email: string; role: string; status: string }>;
  balances: Array<{ user_id: string; available_balance_usd: number }>;
  keys: Array<{
    id: string; user_id: string; provider: string; status: string;
    quota_limit_usd: number; quota_used_usd: number; api_key: string;
    base_url: string; models_supported: string[]; weight: number;
  }>;
  wallets: Array<{ id: string; user_id: string; is_primary: boolean }>;
  pendingPayouts: Array<{ id: string; user_id: string; wallet_id: string; status: string }>;
}

let state: SimState;

function installSimDb() {
  (globalThis as any).__T2M_TEST_PGDB__ = () => {
    const queryFn: any = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("FROM t2m_users WHERE id =")) {
        return state.users.filter((u) => u.id === String(values[0] ?? ""));
      }
      if (q.includes("has_active_key")) {
        const uid = String(values[0] ?? "");
        const hasActiveKey = state.keys.some((k) => k.user_id === uid && k.status === "active");
        const bal = state.balances.find((b) => b.user_id === uid)?.available_balance_usd ?? 0;
        return [{ has_active_key: hasActiveKey, available_balance_usd: bal }];
      }
      if (q.includes("FROM t2m_provider_keys") && q.includes("quota_used_usd < quota_limit_usd")) {
        const provider = String(values[0] ?? "");
        return state.keys.filter(
          (k) => k.provider === provider && k.status === "active" &&
            (k.quota_limit_usd <= 0 || k.quota_used_usd < k.quota_limit_usd)
        );
      }
      if (q.includes("INSERT INTO t2m_provider_keys")) {
        const [id, user_id, provider, , api_key, , base_url, modelsJson, weight, status] = values as any[];
        state.keys.push({
          id, user_id, provider, status, quota_limit_usd: 0, quota_used_usd: 0,
          api_key, base_url, models_supported: JSON.parse(modelsJson), weight,
        });
        return [];
      }
      if (q.includes("FROM t2m_provider_keys WHERE id =")) {
        return state.keys.filter((k) => k.id === String(values[0] ?? ""));
      }
      if (q.includes("SELECT id FROM t2m_user_wallets WHERE id =")) {
        return state.wallets.filter((w) => w.id === values[0] && w.user_id === values[1]);
      }
      if (q.includes("UPDATE t2m_user_wallets SET is_primary = FALSE")) {
        state.wallets.forEach((w) => { if (w.user_id === String(values[0] ?? "")) w.is_primary = false; });
        return [];
      }
      if (q.includes("FROM t2m_payout_requests") && q.includes("wallet_id =")) {
        return state.pendingPayouts.filter(
          (p) => p.wallet_id === values[0] && p.user_id === values[1] && (p.status === "pending" || p.status === "processing")
        );
      }
      if (q.includes("DELETE FROM t2m_user_wallets")) {
        const idx = state.wallets.findIndex((w) => w.id === values[0] && w.user_id === values[1]);
        if (idx === -1) return [];
        const [removed] = state.wallets.splice(idx, 1);
        return [{ id: removed.id }];
      }
      if (q.includes("FROM t2m_user_wallets")) {
        return state.wallets.filter((w) => w.user_id === String(values[0] ?? ""));
      }
      return [];
    };
    queryFn.unsafe = async () => [];
    queryFn.begin = async (cb: (tx: any) => Promise<any>) => cb(queryFn);
    return queryFn;
  };
}

const makeEnv = (overrides: Partial<Env> = {}): Env => ({ DB: "mock", JWT_SECRET: REAL_SECRET, ...overrides });
const makeJwt = (sub: string, role = "user") =>
  signJwt({ sub, email: `${sub}@token2money.com`, role, exp: Math.floor(Date.now() / 1000) + 3600, iat: 1 }, REAL_SECRET);

describe("Token2Money Hardening: Revocation, Gateway Quota, Key Quota, SSRF & IDOR", () => {
  beforeEach(() => {
    state = {
      users: [
        { id: "u_empty", email: "empty@token2money.com", role: "user", status: "active" },
        { id: "u_bal", email: "bal@token2money.com", role: "user", status: "active" },
        { id: "u_susp", email: "susp@token2money.com", role: "user", status: "suspended" },
        { id: "u_demoted", email: "demoted@token2money.com", role: "user", status: "active" },
      ],
      balances: [{ user_id: "u_bal", available_balance_usd: 1.5 }],
      keys: [{
        id: "key_exhausted", user_id: "u_bal", provider: "openai", status: "active",
        quota_limit_usd: 5, quota_used_usd: 5, api_key: "sk-exhausted", base_url: "",
        models_supported: ["gpt-4o-mini"], weight: 10,
      }],
      wallets: [
        { id: "wlt_owner", user_id: "u_empty", is_primary: true },
        { id: "wlt_victim", user_id: "u_bal", is_primary: true },
      ],
      pendingPayouts: [{ id: "po_v", user_id: "u_bal", wallet_id: "wlt_victim", status: "pending" }],
    };
    installSimDb();
  });

  it("compares arbitrary-length tokens in constant time via SHA-256 digests", async () => {
    assert.equal(await timingSafeEqualDigest("secret-alpha-1234", "secret-alpha-1234"), true);
    assert.equal(await timingSafeEqualDigest("secret-alpha-1234", "secret-alpha-123"), false);
    assert.equal(await timingSafeEqualDigest("", "secret"), false);
  });

  it("revokes suspended/deleted users and demoted admins across /api/* immediately", async () => {
    const suspJwt = await makeJwt("u_susp");
    const resSusp = await worker.fetch(
      new Request("https://token2money.com/api/wallets", { headers: { Authorization: `Bearer ${suspJwt}` } }),
      makeEnv(), CTX
    );
    assert.equal(resSusp.status, 401);

    const deletedJwt = await makeJwt("u_gone");
    const resDeleted = await worker.fetch(
      new Request("https://token2money.com/api/keys", { headers: { Authorization: `Bearer ${deletedJwt}` } }),
      makeEnv(), CTX
    );
    assert.equal(resDeleted.status, 401);

    // JWT carries stale role='admin', but DB role is 'user'
    const staleAdminJwt = await makeJwt("u_demoted", "admin");
    const resDemoted = await worker.fetch(
      new Request("https://token2money.com/api/payouts/admin/process", {
        method: "POST",
        headers: { Authorization: `Bearer ${staleAdminJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ payout_id: "po_v", action: "complete" }),
      }),
      makeEnv(), CTX
    );
    assert.equal(resDemoted.status, 403);
  });

  it("blocks zero-key zero-balance accounts from draining pool and skips quota-exhausted keys", async () => {
    const emptyJwt = await makeJwt("u_empty");
    const emptyRes = await worker.fetch(
      new Request("https://token2money.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${emptyJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] }),
      }),
      makeEnv(), CTX
    );
    assert.equal(emptyRes.status, 403);

    const balJwt = await makeJwt("u_bal");
    const balRes = await worker.fetch(
      new Request("https://token2money.com/api/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${balJwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] }),
      }),
      makeEnv(), CTX
    );
    assert.equal(balRes.status, 503);
    assert.equal(((await balRes.json()) as { error?: { code?: string } }).error?.code, "NO_ACTIVE_KEYS");

    const badKeyRes = await worker.fetch(
      new Request("https://token2money.com/v1/chat/completions", {
        method: "POST",
        headers: { "x-api-key": "invalid-key-123", "Content-Type": "application/json" },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] }),
      }),
      makeEnv({ GATEWAY_API_KEY: "gw_live_token_99887766554433221100aabbccddeeff" }), CTX
    );
    assert.equal(badKeyRes.status, 401);
  });

  it("blocks SSRF base_url targets and initializes unverified keys as paused", async () => {
    const badUrls = [
      "http://api.openai.com/v1", "https://127.0.0.1/v1", "https://169.254.169.254/latest",
      "https://10.0.0.5/v1", "https://172.16.0.1/v1", "https://192.168.1.1/v1",
      "https://[::1]/v1", "https://[::ffff:127.0.0.1]/v1", "https://localhost/v1",
      "https://redis.internal/v1", "https://user:pass@api.openai.com/v1",
    ];
    for (const u of badUrls) {
      assert.throws(() => validateSafeUpstreamBaseUrl(u), UrlSafetyError, `Expected SSRF block for ${u}`);
    }
    assert.equal(validateSafeUpstreamBaseUrl("https://api.openai.com/v1/"), "https://api.openai.com/v1");

    const jwt = await makeJwt("u_empty");
    const ssrfRes = await worker.fetch(
      new Request("https://token2money.com/api/keys/test", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "custom", api_key: "sk-test", base_url: "https://169.254.169.254/latest" }),
      }),
      makeEnv(), CTX
    );
    assert.equal(ssrfRes.status, 400);

    const addUnverified = await worker.fetch(
      new Request("https://token2money.com/api/keys", {
        method: "POST",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ provider: "openai", api_key: "sk-unverified-123456", verify_now: false }),
      }),
      makeEnv(), CTX
    );
    assert.equal(addUnverified.status, 200);
    assert.equal(((await addUnverified.json()) as { key: { status: string } }).key.status, "paused");
  });

  it("prevents wallet IDOR oracle/side-effects and returns 404 for unknown /api/* routes", async () => {
    const jwt = await makeJwt("u_empty");
    const delVictim = await worker.fetch(
      new Request("https://token2money.com/api/wallets/wlt_victim", {
        method: "DELETE", headers: { Authorization: `Bearer ${jwt}` },
      }),
      makeEnv(), CTX
    );
    assert.equal(delVictim.status, 404);

    const setPrimaryMiss = await worker.fetch(
      new Request("https://token2money.com/api/wallets/wlt_victim/set-primary", {
        method: "POST", headers: { Authorization: `Bearer ${jwt}` },
      }),
      makeEnv(), CTX
    );
    assert.equal(setPrimaryMiss.status, 404);
    assert.equal(state.wallets.find((w) => w.id === "wlt_owner")?.is_primary, true);

    const unknownApi = await worker.fetch(new Request("https://token2money.com/api/unknown"), makeEnv(), CTX);
    assert.equal(unknownApi.status, 404);
  });
});
