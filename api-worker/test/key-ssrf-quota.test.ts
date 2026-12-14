import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import worker from "../index";
import { signJwt } from "../src/auth/crypto";
import { recordUsageAndReward } from "../src/services/accounting";
import { validateSafeUpstreamBaseUrl, UrlSafetyError } from "../src/url-safety";
import type { Env } from "../src/types";

const REAL_SECRET = "prod_secret_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d";
const CTX = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

interface KeyRow {
  id: string; user_id: string; provider: string; api_key: string; base_url: string;
  status: string; quota_limit_usd: number; quota_used_usd: number; weight: number;
  models_supported: string[]; last_error: string; total_requests: number; total_earned_usd: number;
}

let keys: KeyRow[] = [];
let balances = new Map<string, number>();

function setupMockDb() {
  (globalThis as any).__T2M_TEST_PGDB__ = () => {
    const fn: any = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      if (q.includes("FROM t2m_users WHERE id =")) {
        return values[0] === "u_1" ? [{ id: "u_1", email: "u1@token2money.com", role: "user", status: "active" }] : [];
      }
      if (q.includes("has_active_key")) {
        const hasActive = keys.some(
          (k) => k.user_id === values[0] && k.status === "active" &&
            (k.quota_limit_usd <= 0 || k.quota_used_usd < k.quota_limit_usd)
        );
        return [{ has_active_key: hasActive, available_balance_usd: balances.get(String(values[0])) ?? 0 }];
      }
      if (q.includes("FROM t2m_provider_keys") && q.includes("quota_used_usd < quota_limit_usd")) {
        return keys.filter(
          (k) => k.provider === values[0] && k.status === "active" &&
            (k.quota_limit_usd <= 0 || k.quota_used_usd < k.quota_limit_usd)
        );
      }
      if (q.includes("FROM t2m_provider_keys") && q.includes("WHERE id =")) {
        return keys.filter((k) => k.id === values[0] && k.user_id === values[1]);
      }
      if (q.includes("UPDATE t2m_provider_keys SET status = 'invalid'")) {
        const k = keys.find((x) => x.id === values[1]);
        if (k) { k.status = "invalid"; k.last_error = String(values[0]); }
        return [];
      }
      if (q.includes("UPDATE t2m_provider_keys SET status = 'active'")) {
        const k = keys.find((x) => x.id === values[0]);
        if (k) { k.status = "active"; k.last_error = ""; return [{ id: k.id, status: k.status }]; }
        return [];
      }
      if (q.includes("UPDATE t2m_provider_keys SET") && q.includes("quota_used_usd = quota_used_usd +")) {
        const [prompt, comp, total, earned1, earned2, earned3, keyId] = values as any[];
        const k = keys.find((x) => x.id === keyId);
        if (k) {
          k.total_requests += 1;
          k.total_earned_usd += Number(earned1);
          k.quota_used_usd += Number(earned2);
          if (k.quota_limit_usd > 0 && k.quota_used_usd >= k.quota_limit_usd) k.status = "exhausted";
          void prompt; void comp; void total; void earned3;
        }
        return [];
      }
      if (q.includes("UPDATE t2m_provider_keys SET")) {
        const [, weight, baseUrl, , , keyId] = values as any[];
        const k = keys.find((x) => x.id === keyId);
        if (!k) return [];
        if (weight !== null) k.weight = Number(weight);
        if (baseUrl !== null) k.base_url = String(baseUrl);
        return [{ id: k.id, key_name: "K", weight: k.weight, base_url: k.base_url, models_supported: k.models_supported, status: k.status }];
      }
      if (q.includes("FROM t2m_pricing_rules")) {
        return [{ id: "pr_1", provider: "openai", model: "gpt-4o", prompt_rate_per_1m_usd: 10, completion_rate_per_1m_usd: 10, status: "active" }];
      }
      if (q.includes("INSERT INTO t2m_user_balances")) {
        const [uid, earned] = values as [string, number];
        balances.set(uid, (balances.get(uid) ?? 0) + Number(earned));
        return [];
      }
      if (q.includes("SELECT available_balance_usd FROM t2m_user_balances")) {
        return [{ available_balance_usd: balances.get(String(values[0])) ?? 0 }];
      }
      return [];
    };
    fn.unsafe = async () => [];
    fn.begin = async (cb: (tx: any) => Promise<any>) => cb(fn);
    return fn;
  };
}

const makeEnv = (): Env => ({ DB: "mock", JWT_SECRET: REAL_SECRET });
const makeJwt = () =>
  signJwt({ sub: "u_1", email: "u1@token2money.com", role: "user", exp: Math.floor(Date.now() / 1000) + 3600, iat: 1 }, REAL_SECRET);

describe("Key Toggle, Trailing-Dot/IPv6 SSRF, Quota Exhaustion & Redirect Failover", () => {
  beforeEach(() => {
    keys = [
      {
        id: "k_paused", user_id: "u_1", provider: "openai", api_key: "sk-fake", base_url: "https://api.openai.com/v1",
        status: "paused", quota_limit_usd: 0, quota_used_usd: 0, weight: 10, models_supported: ["gpt-4o-mini"],
        last_error: "", total_requests: 0, total_earned_usd: 0,
      },
      {
        id: "k_exhausted", user_id: "u_1", provider: "openai", api_key: "sk-done", base_url: "",
        status: "exhausted", quota_limit_usd: 1, quota_used_usd: 1, weight: 10, models_supported: ["gpt-4o-mini"],
        last_error: "", total_requests: 1, total_earned_usd: 1,
      },
      {
        id: "k_custom", user_id: "u_1", provider: "custom", api_key: "sk-c", base_url: "https://proxy.example.com/v1",
        status: "active", quota_limit_usd: 0, quota_used_usd: 0, weight: 10, models_supported: [],
        last_error: "", total_requests: 0, total_earned_usd: 0,
      },
    ];
    balances = new Map();
    setupMockDb();
  });

  it("blocks trailing-dot FQDNs and IPv6 reserved ranges in validateSafeUpstreamBaseUrl", () => {
    const bypassAttempts = [
      "https://localhost./v1",
      "https://metadata.google.internal./v1",
      "https://metadata./v1",
      "https://svc.local./v1",
      "https://api.openai.com./v1",
      "https://[::7f00:1]/v1",
      "https://[64:ff9b::1]/v1",
      "https://[100::1]/v1",
      "https://[2001:db8::1]/v1",
    ];
    for (const u of bypassAttempts) {
      assert.throws(() => validateSafeUpstreamBaseUrl(u), UrlSafetyError, `Expected block for ${u}`);
    }
  });

  it("blocks /toggle from enabling unverified/invalid or quota-exhausted keys and verifies on resume", async () => {
    const jwt = await makeJwt();
    const origFetch = globalThis.fetch;
    try {
      globalThis.fetch = (async () => new Response("Unauthorized", { status: 401 })) as typeof fetch;
      const failToggle = await worker.fetch(
        new Request("https://token2money.com/api/keys/k_paused/toggle", {
          method: "POST", headers: { Authorization: `Bearer ${jwt}` },
        }),
        makeEnv(), CTX
      );
      assert.equal(failToggle.status, 400);
      assert.equal(keys[0].status, "invalid");

      // Attacker still has no valid active key -> gateway must block with 403
      keys[2].status = "paused";
      const gwDenied = await worker.fetch(
        new Request("https://token2money.com/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] }),
        }),
        makeEnv(), CTX
      );
      assert.equal(gwDenied.status, 403);

      // Exhausted key cannot be toggled active even if upstream responds 200
      globalThis.fetch = (async () => new Response(JSON.stringify({ data: [{ id: "gpt-4o-mini" }] }), { status: 200 })) as typeof fetch;
      const exhToggle = await worker.fetch(
        new Request("https://token2money.com/api/keys/k_exhausted/toggle", {
          method: "POST", headers: { Authorization: `Bearer ${jwt}` },
        }),
        makeEnv(), CTX
      );
      assert.equal(exhToggle.status, 400);

      // Valid upstream verification transitions paused key -> active
      const okToggle = await worker.fetch(
        new Request("https://token2money.com/api/keys/k_paused/toggle", {
          method: "POST", headers: { Authorization: `Bearer ${jwt}` },
        }),
        makeEnv(), CTX
      );
      assert.equal(okToggle.status, 200);
      assert.equal(keys[0].status, "active");
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("rejects NaN weight and clearing custom provider base_url in PUT /api/keys/:id", async () => {
    const jwt = await makeJwt();
    const badWeight = await worker.fetch(
      new Request("https://token2money.com/api/keys/k_custom", {
        method: "PUT",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ weight: "not-a-number" }),
      }),
      makeEnv(), CTX
    );
    assert.equal(badWeight.status, 400);

    const clearCustom = await worker.fetch(
      new Request("https://token2money.com/api/keys/k_custom", {
        method: "PUT",
        headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
        body: JSON.stringify({ base_url: "" }),
      }),
      makeEnv(), CTX
    );
    assert.equal(clearCustom.status, 400);
  });

  it("updates quota_used_usd and exhausts key in recordUsageAndReward, and avoids retrying redirecting key", async () => {
    keys[1] = {
      ...keys[1], id: "k_q", status: "active", quota_limit_usd: 1.0, quota_used_usd: 0,
      base_url: "https://redirect.example.com/v1",
    };
    await recordUsageAndReward(makeEnv(), {
      userId: "u_1", keyId: "k_q", provider: "openai", model: "gpt-4o",
      promptTokens: 100_000, completionTokens: 0, latencyMs: 50,
    });
    assert.equal(keys[1].quota_used_usd, 1.0);
    assert.equal(keys[1].status, "exhausted");

    // Redirecting key should only be tried once and gateway fails over cleanly
    keys = [{
      id: "k_r1", user_id: "u_1", provider: "openai", api_key: "sk-r1", base_url: "https://r1.example.com/v1",
      status: "active", quota_limit_usd: 0, quota_used_usd: 0, weight: 10, models_supported: ["gpt-4o-mini"],
      last_error: "", total_requests: 0, total_earned_usd: 0,
    }];
    const jwt = await makeJwt();
    const origFetch = globalThis.fetch;
    let calls = 0;
    try {
      globalThis.fetch = (async () => {
        calls += 1;
        return new Response(null, { status: 302, headers: { Location: "https://127.0.0.1/" } });
      }) as typeof fetch;
      const res = await worker.fetch(
        new Request("https://token2money.com/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: "hi" }] }),
        }),
        makeEnv(), CTX
      );
      assert.equal(calls, 1);
      assert.equal(res.status, 503);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
