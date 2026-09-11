// Public Pricing & Reward Rates Routes
import { Env, PricingRule } from "../types";
import { getDb } from "../db";
import { okResponse, errorResponse } from "../utils";

export async function handlePricingRoutes(
  request: Request,
  env: Env,
  pathname: string
): Promise<Response> {
  const method = request.method;
  const sql = getDb(env);

  if (method === "GET" && pathname === "/api/pricing") {
    const rules = (await sql`
      SELECT id, provider, model, display_name, prompt_rate_per_1m_usd, completion_rate_per_1m_usd, status
      FROM t2m_pricing_rules
      WHERE status = 'active'
      ORDER BY provider ASC, prompt_rate_per_1m_usd DESC
    `) as unknown as PricingRule[];

    return okResponse({ rules });
  }

  return errorResponse("Not Found", 404);
}
