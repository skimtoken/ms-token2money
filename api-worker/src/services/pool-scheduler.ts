// Key Pool Scheduling & Upstream Dispatcher
import { getDb } from "../db";
import { Env, ProviderKey } from "../types";
import { validateSafeUpstreamBaseUrl } from "../url-safety";

export interface SelectedKey {
  key: ProviderKey;
  apiKey: string;
}

/**
 * Find the most suitable key from the pool for a specific provider and model.
 */
export async function selectKeyFromPool(
  env: Env,
  provider: string,
  model?: string,
  excludeKeyIds: string[] = []
): Promise<SelectedKey | null> {
  const sql = getDb(env);
  const excluded = new Set(excludeKeyIds);

  // Fetch candidate active keys within configured USD quota
  const keys = (await sql`
    SELECT * FROM t2m_provider_keys
    WHERE provider = ${provider}
      AND status = 'active'
      AND (quota_limit_usd <= 0 OR quota_used_usd < quota_limit_usd)
    ORDER BY (total_requests / GREATEST(weight, 1)) ASC, last_used_at ASC NULLS FIRST
    LIMIT 10
  `) as unknown as ProviderKey[];

  const eligibleKeys = keys.filter(
    (k) =>
      !excluded.has(k.id) &&
      !(Number(k.quota_limit_usd) > 0 && Number(k.quota_used_usd) >= Number(k.quota_limit_usd))
  );

  if (eligibleKeys.length === 0) {
    return null;
  }

  // If model is specified, filter by supported models if configured
  let candidates = eligibleKeys;
  if (model) {
    const matched = eligibleKeys.filter((k) => {
      if (!k.models_supported || !Array.isArray(k.models_supported) || k.models_supported.length === 0) {
        return true; // Supports all models by default
      }
      return k.models_supported.includes(model);
    });
    if (matched.length > 0) {
      candidates = matched;
    }
  }

  // Weighted random pick among top 3 least loaded candidates
  const topPool = candidates.slice(0, 3);
  const totalWeight = topPool.reduce((acc, k) => acc + (k.weight || 10), 0);
  let random = Math.random() * totalWeight;

  for (const k of topPool) {
    random -= k.weight || 10;
    if (random <= 0) {
      return { key: k, apiKey: k.api_key || "" };
    }
  }

  const selected = topPool[0];
  return { key: selected, apiKey: selected.api_key || "" };
}

/**
 * Mark key status upon failure (e.g. rate limit, invalid key).
 */
export async function reportKeyFailure(
  env: Env,
  keyId: string,
  statusCode: number,
  errorMessage: string
) {
  const sql = getDb(env);
  let newStatus = "active";
  if (statusCode === 401 || statusCode === 403) {
    newStatus = "invalid";
  } else if (statusCode === 429) {
    newStatus = "rate_limited";
  }

  await sql`
    UPDATE t2m_provider_keys SET
      status = ${newStatus},
      last_error = ${errorMessage.slice(0, 500)},
      updated_at = NOW()
    WHERE id = ${keyId}
  `;
}

/**
 * Test key directly against upstream provider.
 */
export async function testProviderKey(
  provider: string,
  apiKey: string,
  customBaseUrl?: string
): Promise<{ ok: boolean; message: string; models?: string[]; latencyMs?: number }> {
  const startTime = Date.now();
  try {
    if (
      provider === "openai" ||
      provider === "deepseek" ||
      provider === "groq" ||
      provider === "openrouter" ||
      provider === "custom"
    ) {
      let baseUrl = customBaseUrl?.trim() || "";
      if (!baseUrl) {
        if (provider === "openai") baseUrl = "https://api.openai.com/v1";
        else if (provider === "deepseek") baseUrl = "https://api.deepseek.com/v1";
        else if (provider === "groq") baseUrl = "https://api.groq.com/openai/v1";
        else if (provider === "openrouter") baseUrl = "https://openrouter.ai/api/v1";
        else return { ok: false, message: "Custom provider requires an HTTPS base_url" };
      } else {
        baseUrl = validateSafeUpstreamBaseUrl(baseUrl);
      }

      const res = await fetch(`${baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${apiKey.trim()}`,
          "User-Agent": "token2money/1.0",
        },
        redirect: "manual",
      });

      const latencyMs = Date.now() - startTime;
      if (!res.ok) {
        const text = await res.text();
        return { ok: false, message: `HTTP ${res.status}: ${text.slice(0, 200)}`, latencyMs };
      }

      const data = (await res.json()) as { data?: Array<{ id: string }> };
      const models = Array.isArray(data.data) ? data.data.map((m) => m.id) : [];
      return { ok: true, message: "Valid & verified", models: models.slice(0, 20), latencyMs };
    }

    if (provider === "anthropic") {
      const baseUrl = customBaseUrl?.trim()
        ? validateSafeUpstreamBaseUrl(customBaseUrl)
        : "https://api.anthropic.com";
      const res = await fetch(`${baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "x-api-key": apiKey.trim(),
          "anthropic-version": "2023-06-01",
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: "claude-3-5-haiku-20241022",
          max_tokens: 1,
          messages: [{ role: "user", content: "ping" }],
        }),
        redirect: "manual",
      });

      const latencyMs = Date.now() - startTime;
      if (res.status === 200 || res.status === 400) {
        return { ok: true, message: "Valid & verified", latencyMs };
      }
      const text = await res.text();
      return { ok: false, message: `HTTP ${res.status}: ${text.slice(0, 200)}`, latencyMs };
    }

    if (provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey.trim())}`;
      const res = await fetch(url, { redirect: "manual" });
      const latencyMs = Date.now() - startTime;
      if (!res.ok) {
        const text = await res.text();
        return { ok: false, message: `HTTP ${res.status}: ${text.slice(0, 200)}`, latencyMs };
      }
      const data = (await res.json()) as { models?: Array<{ name: string }> };
      const models = Array.isArray(data.models) ? data.models.map((m) => m.name.replace("models/", "")) : [];
      return { ok: true, message: "Valid & verified", models: models.slice(0, 20), latencyMs };
    }

    return { ok: false, message: `Unsupported provider: ${provider}`, latencyMs: 0 };
  } catch (err) {
    return { ok: false, message: (err as Error).message || "Connection timeout" };
  }
}
