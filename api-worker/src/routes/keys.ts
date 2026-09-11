// Contributed API Keys Management Routes
import { Env, ProviderKey } from "../types";
import { getDb } from "../db";
import { requireAuth } from "../auth/middleware";
import { testProviderKey } from "../services/pool-scheduler";
import { uid, maskApiKey, okResponse, errorResponse } from "../utils";

export const SUPPORTED_PROVIDERS = [
  { id: "openai", name: "OpenAI Official", defaultModels: ["gpt-4o", "gpt-4o-mini", "o1", "o3-mini", "text-embedding-3-small"] },
  { id: "anthropic", name: "Anthropic Claude", defaultModels: ["claude-3-5-sonnet-20241022", "claude-3-5-haiku-20241022"] },
  { id: "deepseek", name: "DeepSeek Official", defaultModels: ["deepseek-chat", "deepseek-reasoner"] },
  { id: "gemini", name: "Google Gemini", defaultModels: ["gemini-2.0-flash", "gemini-1.5-pro"] },
  { id: "openrouter", name: "OpenRouter", defaultModels: ["auto"] },
  { id: "groq", name: "Groq", defaultModels: ["llama-3.3-70b-versatile"] },
  { id: "custom", name: "Custom Compatible Proxy", defaultModels: [] },
];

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
    const body = (await request.json()) as { provider?: string; api_key?: string; base_url?: string };
    if (!body.provider || !body.api_key) {
      return errorResponse("Provider and API Key are required.", 400);
    }
    const testRes = await testProviderKey(body.provider, body.api_key, body.base_url);
    return okResponse(testRes);
  }

  // POST /api/keys (Add new API key to pool)
  if (method === "POST" && pathname === "/api/keys") {
    const body = (await request.json()) as {
      provider?: 'openai' | 'anthropic' | 'deepseek' | 'gemini' | 'openrouter' | 'groq' | 'custom';
      api_key?: string;
      key_name?: string;
      base_url?: string;
      models_supported?: string[];
      weight?: number;
      verify_now?: boolean;
    };

    const provider = body.provider?.trim().toLowerCase() as any;
    const apiKey = body.api_key?.trim();
    const keyName = body.key_name?.trim() || `${provider.toUpperCase()} Key`;
    const baseUrl = body.base_url?.trim() || "";
    let weight = Number(body.weight) || 10;
    if (weight < 1) weight = 1;
    if (weight > 100) weight = 100;

    if (!provider || !apiKey) {
      return errorResponse("Provider and API Key are required.", 400);
    }

    const keyMask = maskApiKey(apiKey);

    // Default supported models if not provided
    let models = body.models_supported;
    if (!models || models.length === 0) {
      const pConf = SUPPORTED_PROVIDERS.find((p) => p.id === provider);
      models = pConf ? pConf.defaultModels : [];
    }

    let initialStatus = "active";
    let lastError = "";

    // Optionally verify key before saving
    if (body.verify_now !== false) {
      const verifyRes = await testProviderKey(provider, apiKey, baseUrl);
      if (!verifyRes.ok) {
        initialStatus = "invalid";
        lastError = verifyRes.message;
      } else if (verifyRes.models && verifyRes.models.length > 0 && (!body.models_supported || body.models_supported.length === 0)) {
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

  // POST /api/keys/:id/toggle (Pause or resume)
  if (method === "POST" && pathname.match(/^\/api\/keys\/[^\/]+\/toggle$/)) {
    const id = pathname.split("/")[3];
    const keyRows = await sql`SELECT status FROM t2m_provider_keys WHERE id = ${id} AND user_id = ${claims.sub}`;
    if (keyRows.length === 0) return errorResponse("Key not found", 404);

    const current = keyRows[0].status;
    const nextStatus = current === "active" ? "paused" : "active";

    const res = await sql`
      UPDATE t2m_provider_keys SET status = ${nextStatus}, updated_at = NOW()
      WHERE id = ${id} AND user_id = ${claims.sub}
      RETURNING id, status
    `;

    return okResponse({ key: res[0] });
  }

  // PUT /api/keys/:id (Update settings)
  if (method === "PUT" && pathname.startsWith("/api/keys/")) {
    const id = pathname.split("/")[3];
    const body = (await request.json()) as {
      key_name?: string;
      weight?: number;
      base_url?: string;
      models_supported?: string[];
    };

    const keyName = body.key_name?.trim();
    const weight = body.weight ? Math.max(1, Math.min(100, Number(body.weight))) : undefined;
    const baseUrl = body.base_url?.trim();
    const models = body.models_supported;

    const res = await sql`
      UPDATE t2m_provider_keys SET
        key_name = COALESCE(${keyName ?? null}, key_name),
        weight = COALESCE(${weight ?? null}, weight),
        base_url = COALESCE(${baseUrl ?? null}, base_url),
        models_supported = COALESCE(${models ? JSON.stringify(models) : null}::jsonb, models_supported),
        updated_at = NOW()
      WHERE id = ${id} AND user_id = ${claims.sub}
      RETURNING id, key_name, weight, base_url, models_supported, status
    `;

    if (res.length === 0) return errorResponse("Key not found", 404);
    return okResponse({ key: res[0] });
  }

  // DELETE /api/keys/:id
  if (method === "DELETE" && pathname.startsWith("/api/keys/")) {
    const id = pathname.split("/")[3];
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
