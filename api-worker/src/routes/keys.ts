// Contributed API Keys Management Routes
import { Env, ProviderKey } from "../types";
import { getDb } from "../db";
import { requireAuth } from "../auth/middleware";
import { testProviderKey } from "../services/pool-scheduler";
import {
  SUPPORTED_PROVIDERS,
  readJsonObject,
  resolveSafeBaseUrl,
  validateProviderCredentials,
} from "../services/key-validation";
import { UrlSafetyError } from "../url-safety";
import { uid, maskApiKey, okResponse, errorResponse } from "../utils";

export { SUPPORTED_PROVIDERS };

export async function handleKeysRoutes(
  request: Request,
  env: Env,
  pathname: string
): Promise<Response> {
  const claims = await requireAuth(request, env);
  const method = request.method;
  const sql = getDb(env);

  // GET /api/keys
  if (method === "GET" && pathname === "/api/keys") {
    const keys = (await sql`
      SELECT
        id, user_id, provider, key_name, key_mask, base_url,
        models_supported, weight, status, balance_checked_at,
        quota_limit_usd, quota_used_usd, last_used_at, last_error,
        total_requests, total_prompt_tokens, total_completion_tokens,
        total_tokens, total_earned_usd, created_at, updated_at
      FROM t2m_provider_keys
      WHERE user_id = ${claims.sub}
      ORDER BY created_at DESC
    `) as unknown as ProviderKey[];

    return okResponse({ keys, supported_providers: SUPPORTED_PROVIDERS });
  }

  // POST /api/keys/test (Standalone verification endpoint)
  if (method === "POST" && pathname === "/api/keys/test") {
    const body = await readJsonObject(request);
    const { provider, apiKey, baseUrl } = validateProviderCredentials(body);
    const testRes = await testProviderKey(provider, apiKey, baseUrl);
    return okResponse(testRes);
  }

  // POST /api/keys (Add new API key to pool)
  if (method === "POST" && pathname === "/api/keys") {
    const body = await readJsonObject(request);
    const { provider, apiKey, baseUrl } = validateProviderCredentials(body);
    const keyName = (typeof body.key_name === "string" && body.key_name.trim()) || `${provider.toUpperCase()} Key`;

    let weight = 10;
    if (body.weight !== undefined) {
      const parsedWeight = Number(body.weight);
      if (!Number.isFinite(parsedWeight)) {
        return errorResponse("weight must be a valid finite number.", 400);
      }
      weight = Math.max(1, Math.min(100, Math.round(parsedWeight)));
    }

    const keyMask = maskApiKey(apiKey);
    let models = Array.isArray(body.models_supported)
      ? body.models_supported.filter((m): m is string => typeof m === "string" && m.trim().length > 0)
      : undefined;
    if (!models || models.length === 0) {
      const pConf = SUPPORTED_PROVIDERS.find((p) => p.id === provider);
      models = pConf ? pConf.defaultModels : [];
    }

    let initialStatus = body.verify_now === false ? "paused" : "active";
    let lastError = "";
    if (body.verify_now !== false) {
      const verifyRes = await testProviderKey(provider, apiKey, baseUrl);
      if (!verifyRes.ok) {
        initialStatus = "invalid";
        lastError = verifyRes.message;
      } else if (verifyRes.models && verifyRes.models.length > 0 && (!Array.isArray(body.models_supported) || body.models_supported.length === 0)) {
        models = verifyRes.models;
      }
    }

    const keyId = uid("key");
    await sql`
      INSERT INTO t2m_provider_keys (
        id, user_id, provider, key_name, api_key, key_mask, base_url,
        models_supported, weight, status, last_error,
        total_requests, total_prompt_tokens, total_completion_tokens, total_tokens, total_earned_usd,
        created_at, updated_at
      ) VALUES (
        ${keyId}, ${claims.sub}, ${provider}, ${keyName}, ${apiKey}, ${keyMask}, ${baseUrl},
        ${JSON.stringify(models)}, ${weight}, ${initialStatus}, ${lastError},
        0, 0, 0, 0, 0,
        NOW(), NOW()
      )
    `;

    const created = (await sql`
      SELECT
        id, user_id, provider, key_name, key_mask, base_url,
        models_supported, weight, status, last_error,
        total_requests, total_tokens, total_earned_usd, created_at
      FROM t2m_provider_keys WHERE id = ${keyId}
    `) as unknown as ProviderKey[];

    return okResponse({ key: created[0], verified: initialStatus === "active" });
  }

  // POST /api/keys/:id/toggle (Pause or resume after upstream verification)
  if (method === "POST" && pathname.match(/^\/api\/keys\/[^\/]+\/toggle$/)) {
    const id = pathname.split("/")[3];
    const keyRows = (await sql`
      SELECT id, provider, api_key, base_url, status, quota_limit_usd, quota_used_usd
      FROM t2m_provider_keys
      WHERE id = ${id} AND user_id = ${claims.sub}
      LIMIT 1
    `) as unknown as Array<{
      id: string; provider: string; api_key: string; base_url: string;
      status: string; quota_limit_usd: number; quota_used_usd: number;
    }>;
    if (keyRows.length === 0) return errorResponse("Key not found", 404);

    const row = keyRows[0];
    if (row.status === "active") {
      const res = await sql`
        UPDATE t2m_provider_keys SET status = 'paused', updated_at = NOW()
        WHERE id = ${id} AND user_id = ${claims.sub}
        RETURNING id, status
      `;
      return okResponse({ key: res[0] });
    }

    if (
      row.status === "exhausted" ||
      (Number(row.quota_limit_usd) > 0 && Number(row.quota_used_usd) >= Number(row.quota_limit_usd))
    ) {
      return errorResponse("Cannot re-enable a key that has reached its USD quota limit.", 400, "QUOTA_EXHAUSTED");
    }

    let safeBase = "";
    try {
      safeBase = resolveSafeBaseUrl(row.base_url, row.provider);
    } catch (err) {
      if (err instanceof UrlSafetyError) return errorResponse(err.message, err.status, err.code);
      throw err;
    }

    const verifyRes = await testProviderKey(row.provider, row.api_key || "", safeBase);
    if (!verifyRes.ok) {
      await sql`
        UPDATE t2m_provider_keys SET status = 'invalid', last_error = ${verifyRes.message}, updated_at = NOW()
        WHERE id = ${id} AND user_id = ${claims.sub}
      `;
      return errorResponse(`Key verification failed: ${verifyRes.message}`, 400, "INVALID_API_KEY");
    }

    const res = await sql`
      UPDATE t2m_provider_keys SET status = 'active', last_error = '', updated_at = NOW()
      WHERE id = ${id} AND user_id = ${claims.sub}
      RETURNING id, status
    `;
    return okResponse({ key: res[0] });
  }

  // PUT /api/keys/:id (Update settings)
  const putMatch = pathname.match(/^\/api\/keys\/([^/]+)$/);
  if (method === "PUT" && putMatch) {
    const id = putMatch[1];
    const body = await readJsonObject(request);

    const existingRows = (await sql`
      SELECT id, provider, api_key, base_url, status
      FROM t2m_provider_keys
      WHERE id = ${id} AND user_id = ${claims.sub}
      LIMIT 1
    `) as unknown as Array<{ id: string; provider: string; api_key: string; base_url: string; status: string }>;
    if (existingRows.length === 0) return errorResponse("Key not found", 404);
    const existing = existingRows[0];

    const keyName = typeof body.key_name === "string" ? body.key_name.trim() : undefined;
    let weight: number | undefined;
    if (body.weight !== undefined) {
      const parsedWeight = Number(body.weight);
      if (!Number.isFinite(parsedWeight)) {
        return errorResponse("weight must be a valid finite number.", 400);
      }
      weight = Math.max(1, Math.min(100, Math.round(parsedWeight)));
    }

    let baseUrl: string | undefined;
    let nextStatus: string | undefined;
    if (typeof body.base_url === "string") {
      try {
        baseUrl = resolveSafeBaseUrl(body.base_url, existing.provider);
      } catch (err) {
        if (err instanceof UrlSafetyError) return errorResponse(err.message, err.status, err.code);
        throw err;
      }
      if (baseUrl !== (existing.base_url || "") && existing.status === "active") {
        const verifyRes = await testProviderKey(existing.provider, existing.api_key || "", baseUrl);
        if (!verifyRes.ok) {
          return errorResponse(`Updated base_url verification failed: ${verifyRes.message}`, 400, "INVALID_API_KEY");
        }
        nextStatus = "active";
      }
    }
    const models = Array.isArray(body.models_supported)
      ? body.models_supported.filter((m): m is string => typeof m === "string" && m.trim().length > 0)
      : undefined;

    const res = await sql`
      UPDATE t2m_provider_keys SET
        key_name = COALESCE(${keyName ?? null}, key_name),
        weight = COALESCE(${weight ?? null}, weight),
        base_url = COALESCE(${baseUrl ?? null}, base_url),
        status = COALESCE(${nextStatus ?? null}, status),
        models_supported = COALESCE(${models ? JSON.stringify(models) : null}::jsonb, models_supported),
        updated_at = NOW()
      WHERE id = ${id} AND user_id = ${claims.sub}
      RETURNING id, key_name, weight, base_url, models_supported, status
    `;

    if (res.length === 0) return errorResponse("Key not found", 404);
    return okResponse({ key: res[0] });
  }

  // DELETE /api/keys/:id
  const deleteMatch = pathname.match(/^\/api\/keys\/([^/]+)$/);
  if (method === "DELETE" && deleteMatch) {
    const id = deleteMatch[1];
    const res = await sql`
      DELETE FROM t2m_provider_keys
      WHERE id = ${id} AND user_id = ${claims.sub}
      RETURNING id
    `;

    if (res.length === 0) return errorResponse("Key not found", 404);
    return okResponse({ deleted_id: id });
  }

  return errorResponse("Not Found", 404);
}
