import { validateSafeUpstreamBaseUrl, UrlSafetyError } from "../url-safety";
import { errorResponse } from "../utils";

export const SUPPORTED_PROVIDERS = [
  { id: "openai", name: "OpenAI Official", defaultModels: ["gpt-4o", "gpt-4o-mini", "o1", "o3-mini", "text-embedding-3-small"] },
  { id: "anthropic", name: "Anthropic Claude", defaultModels: ["claude-3-5-sonnet-20241022", "claude-3-5-haiku-20241022"] },
  { id: "deepseek", name: "DeepSeek Official", defaultModels: ["deepseek-chat", "deepseek-reasoner"] },
  { id: "gemini", name: "Google Gemini", defaultModels: ["gemini-2.0-flash", "gemini-1.5-pro"] },
  { id: "openrouter", name: "OpenRouter", defaultModels: ["auto"] },
  { id: "groq", name: "Groq", defaultModels: ["llama-3.3-70b-versatile"] },
  { id: "custom", name: "Custom Compatible Proxy", defaultModels: [] },
];

export function resolveSafeBaseUrl(raw: unknown, provider?: string): string {
  if (typeof raw === "string" && raw.trim()) {
    return validateSafeUpstreamBaseUrl(raw);
  }
  if (provider === "custom") {
    throw new UrlSafetyError("Custom provider requires a valid https:// base_url.");
  }
  return "";
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw errorResponse("Invalid JSON request body.", 400);
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof Response) throw err;
    throw errorResponse("Invalid JSON request body.", 400);
  }
}

export function validateProviderCredentials(body: Record<string, unknown>): {
  provider: string;
  apiKey: string;
  baseUrl: string;
} {
  const provider = typeof body.provider === "string" ? body.provider.trim().toLowerCase() : "";
  const apiKey = typeof body.api_key === "string" ? body.api_key.trim() : "";
  if (!provider || !apiKey || !SUPPORTED_PROVIDERS.some((p) => p.id === provider)) {
    throw errorResponse("Valid provider and API Key are required.", 400);
  }
  try {
    return { provider, apiKey, baseUrl: resolveSafeBaseUrl(body.base_url, provider) };
  } catch (err) {
    if (err instanceof UrlSafetyError) {
      throw errorResponse(err.message, err.status, err.code);
    }
    throw err;
  }
}
