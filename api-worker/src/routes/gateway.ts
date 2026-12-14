// OpenAI-compatible Gateway Proxy & Key Pool Dispatcher
import { Env } from "../types";
import { getDb } from "../db";
import { requireGatewayAuth } from "../auth/middleware";
import { selectKeyFromPool, reportKeyFailure } from "../services/pool-scheduler";
import { recordUsageAndReward } from "../services/accounting";
import { json, errorResponse } from "../utils";
import { validateSafeUpstreamBaseUrl, UrlSafetyError } from "../url-safety";

const MAX_GATEWAY_BODY_BYTES = 2 * 1024 * 1024;

function detectProvider(model: string): string {
  const m = model.toLowerCase();
  if (m.startsWith("gpt-") || m.startsWith("o1") || m.startsWith("o3") || m.startsWith("text-embedding") || m.startsWith("dall-e")) {
    return "openai";
  }
  if (m.startsWith("claude-")) {
    return "anthropic";
  }
  if (m.startsWith("deepseek-")) {
    return "deepseek";
  }
  if (m.startsWith("gemini-")) {
    return "gemini";
  }
  if (m.startsWith("llama-") || m.startsWith("mixtral")) {
    return "groq";
  }
  return "openai";
}

export async function handleGatewayRoutes(
  request: Request,
  env: Env,
  pathname: string,
  ctx?: ExecutionContext
): Promise<Response> {
  const method = request.method;
  const sql = getDb(env);

  // GET /v1/models
  if (method === "GET" && (pathname === "/v1/models" || pathname === "/api/v1/models")) {
    const rules = await sql`
      SELECT model, display_name, provider FROM t2m_pricing_rules WHERE status = 'active'
    `;

    const modelList = rules.map((r) => ({
      id: r.model,
      object: "model",
      created: Math.floor(Date.now() / 1000),
      owned_by: r.provider,
      permission: [],
      root: r.model,
      parent: null,
    }));

    return json({ object: "list", data: modelList });
  }

  // POST /v1/chat/completions
  if (method === "POST" && (pathname === "/v1/chat/completions" || pathname === "/api/v1/chat/completions")) {
    await requireGatewayAuth(request, env);

    let bodyText = "";
    try {
      bodyText = await request.text();
    } catch {
      return errorResponse("Invalid request body", 400);
    }

    if (new TextEncoder().encode(bodyText).byteLength > MAX_GATEWAY_BODY_BYTES) {
      return errorResponse("Request body exceeds 2 MiB limit", 413, "PAYLOAD_TOO_LARGE");
    }

    let body: Record<string, unknown>;
    try {
      const parsed = JSON.parse(bodyText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return errorResponse("Request body must be a JSON object", 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return errorResponse("Request body must be valid JSON", 400);
    }

    const model =
      typeof body.model === "string" && body.model.trim() ? body.model.trim() : "gpt-4o-mini";
    const provider = detectProvider(model);
    const isStream = Boolean(body.stream);

    // Try up to 2 distinct keys (failover)
    const triedKeyIds: string[] = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const selected = await selectKeyFromPool(env, provider, model, triedKeyIds);
      if (!selected) {
        return json(
          {
            error: {
              message: `No active API keys available in token2money pool for model '${model}' (${provider}). Please contribute keys at token2money.com.`,
              type: "pool_exhausted",
              code: "NO_ACTIVE_KEYS",
            },
          },
          503
        );
      }

      const { key, apiKey } = selected;
      triedKeyIds.push(key.id);
      const startTime = Date.now();

      try {
        const rawBaseUrl = key.base_url?.trim() || "";
        let upstreamUrl = "";
        if (!rawBaseUrl) {
          if (provider === "openai") upstreamUrl = "https://api.openai.com/v1/chat/completions";
          else if (provider === "deepseek") upstreamUrl = "https://api.deepseek.com/v1/chat/completions";
          else if (provider === "groq") upstreamUrl = "https://api.groq.com/openai/v1/chat/completions";
          else if (provider === "openrouter") upstreamUrl = "https://openrouter.ai/api/v1/chat/completions";
          else upstreamUrl = "https://api.openai.com/v1/chat/completions";
        } else {
          upstreamUrl = validateSafeUpstreamBaseUrl(rawBaseUrl) + "/chat/completions";
        }

        const upstreamHeaders: Record<string, string> = {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${apiKey.trim()}`,
          "User-Agent": "token2money-pool/1.0",
        };

        const upstreamRes = await fetch(upstreamUrl, {
          method: "POST",
          headers: upstreamHeaders,
          body: bodyText,
          redirect: "manual",
        });

        const latencyMs = Date.now() - startTime;

        // If upstream rejected key (401/403), rate limited (429), or attempted redirect (3xx), fail over
        if (upstreamRes.status >= 300 && upstreamRes.status < 400) {
          await upstreamRes.body?.cancel();
          await reportKeyFailure(env, key.id, 502, `Unexpected upstream redirect (${upstreamRes.status})`);
          continue;
        }
        if (upstreamRes.status === 401 || upstreamRes.status === 403 || upstreamRes.status === 429) {
          const errText = await upstreamRes.text();
          await reportKeyFailure(env, key.id, upstreamRes.status, errText);
          continue; // retry loop
        }

        // Streaming response handler
        if (isStream && upstreamRes.body) {
          // Wrap stream to count estimated usage
          let promptTokensEst = Math.max(1, Math.round(bodyText.length / 4));
          let completionChunks = 0;

          const transformStream = new TransformStream({
            transform(chunk, controller) {
              completionChunks++;
              controller.enqueue(chunk);
            },
            flush() {
              const completionTokensEst = Math.max(1, completionChunks * 4);
              const recordPromise = recordUsageAndReward(env, {
                userId: key.user_id,
                keyId: key.id,
                provider,
                model,
                promptTokens: promptTokensEst,
                completionTokens: completionTokensEst,
                latencyMs,
                statusCode: 200,
              }).catch((e) => console.error("Async usage record error:", e));

              if (ctx) ctx.waitUntil(recordPromise);
            },
          });

          return new Response(upstreamRes.body.pipeThrough(transformStream), {
            status: upstreamRes.status,
            headers: {
              "Content-Type": "text/event-stream; charset=utf-8",
              "Cache-Control": "no-cache",
              "Connection": "keep-alive",
            },
          });
        }

        // Non-streaming response
        const respText = await upstreamRes.text();
        let respData: any = {};
        try {
          respData = JSON.parse(respText);
        } catch {
          respData = { raw: respText };
        }

        const promptTokens = respData.usage?.prompt_tokens || Math.max(1, Math.round(bodyText.length / 4));
        const completionTokens = respData.usage?.completion_tokens || Math.max(1, Math.round(respText.length / 4));

        // Record usage asynchronously
        const recordPromise = recordUsageAndReward(env, {
          userId: key.user_id,
          keyId: key.id,
          provider,
          model,
          promptTokens,
          completionTokens,
          latencyMs,
          statusCode: upstreamRes.status,
        }).catch((e) => console.error("Async usage record error:", e));

        if (ctx) ctx.waitUntil(recordPromise);

        return new Response(respText, {
          status: upstreamRes.status,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
          },
        });
      } catch (fetchErr) {
        if (fetchErr instanceof UrlSafetyError) {
          await reportKeyFailure(env, key.id, 403, fetchErr.message);
          continue;
        }
        console.error("Gateway upstream fetch error:", fetchErr);
        await reportKeyFailure(env, key.id, 502, (fetchErr as Error).message);
        continue;
      }
    }

    return json(
      {
        error: {
          message: "Upstream providers failed or rate limited across pool keys. Please retry shortly.",
          type: "upstream_error",
        },
      },
      502
    );
  }

  return errorResponse("Not Found", 404);
}
