// Stats & Analytics Routes
import { Env } from "../types";
import { getDb } from "../db";
import { requireAuth } from "../auth/middleware";
import { okResponse, errorResponse } from "../utils";

export async function handleStatsRoutes(
  request: Request,
  env: Env,
  pathname: string
): Promise<Response> {
  const claims = await requireAuth(request, env);
  const method = request.method;
  const sql = getDb(env);

  // GET /api/stats/dashboard
  if (method === "GET" && pathname === "/api/stats/dashboard") {
    // 1. Balance & Totals
    const balanceRes = await sql`SELECT * FROM t2m_user_balances WHERE user_id = ${claims.sub} LIMIT 1`;
    const balance = balanceRes[0] || {
      total_earned_usd: 0,
      available_balance_usd: 0,
      frozen_balance_usd: 0,
      withdrawn_usd: 0,
    };

    // 2. Key stats
    const keyStats = await sql`
      SELECT 
        COUNT(*) as total_keys,
        COUNT(*) FILTER (WHERE status = 'active') as active_keys,
        COUNT(*) FILTER (WHERE status = 'invalid') as invalid_keys,
        COALESCE(SUM(total_requests), 0) as total_requests,
        COALESCE(SUM(total_tokens), 0) as total_tokens,
        COALESCE(SUM(total_earned_usd), 0) as key_total_earned
      FROM t2m_provider_keys
      WHERE user_id = ${claims.sub}
    `;

    // 3. 24h and 7d Earnings
    const recentEarnings = await sql`
      SELECT 
        COALESCE(SUM(earned_usd) FILTER (WHERE request_time >= NOW() - INTERVAL '24 hours'), 0) as earned_24h,
        COALESCE(SUM(earned_usd) FILTER (WHERE request_time >= NOW() - INTERVAL '7 days'), 0) as earned_7d,
        COALESCE(SUM(prompt_tokens + completion_tokens) FILTER (WHERE request_time >= NOW() - INTERVAL '24 hours'), 0) as tokens_24h,
        COUNT(*) FILTER (WHERE request_time >= NOW() - INTERVAL '24 hours') as requests_24h
      FROM t2m_usage_logs
      WHERE user_id = ${claims.sub}
    `;

    // 4. Top keys by earnings
    const topKeys = await sql`
      SELECT id, provider, key_name, key_mask, status, total_requests, total_tokens, total_earned_usd, last_used_at
      FROM t2m_provider_keys
      WHERE user_id = ${claims.sub}
      ORDER BY total_earned_usd DESC
      LIMIT 5
    `;

    // 5. Model usage distribution
    const modelStats = await sql`
      SELECT model, provider, COUNT(*) as call_count, SUM(total_tokens) as total_tokens, SUM(earned_usd) as total_earned
      FROM t2m_usage_logs
      WHERE user_id = ${claims.sub}
      GROUP BY model, provider
      ORDER BY total_earned DESC
      LIMIT 10
    `;

    return okResponse({
      balance,
      key_summary: {
        total_keys: Number(keyStats[0]?.total_keys || 0),
        active_keys: Number(keyStats[0]?.active_keys || 0),
        invalid_keys: Number(keyStats[0]?.invalid_keys || 0),
        total_requests: Number(keyStats[0]?.total_requests || 0),
        total_tokens: Number(keyStats[0]?.total_tokens || 0),
      },
      recent_summary: {
        earned_24h: Number(recentEarnings[0]?.earned_24h || 0),
        earned_7d: Number(recentEarnings[0]?.earned_7d || 0),
        tokens_24h: Number(recentEarnings[0]?.tokens_24h || 0),
        requests_24h: Number(recentEarnings[0]?.requests_24h || 0),
      },
      top_keys: topKeys,
      model_distribution: modelStats,
    });
  }

  // GET /api/stats/usage-logs
  if (method === "GET" && pathname === "/api/stats/usage-logs") {
    const url = new URL(request.url);
    const parsedPage = parseInt(url.searchParams.get("page") || "1", 10);
    const parsedLimit = parseInt(url.searchParams.get("limit") || "20", 10);
    const page = Math.max(1, Number.isFinite(parsedPage) ? parsedPage : 1);
    const limit = Math.min(100, Math.max(1, Number.isFinite(parsedLimit) ? parsedLimit : 20));
    const offset = (page - 1) * limit;

    const logs = await sql`
      SELECT l.*, k.key_name, k.key_mask
      FROM t2m_usage_logs l
      LEFT JOIN t2m_provider_keys k ON l.key_id = k.id
      WHERE l.user_id = ${claims.sub}
      ORDER BY l.request_time DESC
      LIMIT ${limit} OFFSET ${offset}
    `;

    const totalCount = await sql`
      SELECT COUNT(*) as count FROM t2m_usage_logs WHERE user_id = ${claims.sub}
    `;

    return okResponse({
      logs,
      pagination: {
        page,
        limit,
        total: Number(totalCount[0]?.count || 0),
        total_pages: Math.ceil(Number(totalCount[0]?.count || 0) / limit),
      },
    });
  }

  // GET /api/stats/chart
  if (method === "GET" && pathname === "/api/stats/chart") {
    const url = new URL(request.url);
    const parsedDays = parseInt(url.searchParams.get("days") || "14", 10);
    const days = Math.min(90, Math.max(7, Number.isFinite(parsedDays) ? parsedDays : 14));

    const series = await sql`
      SELECT 
        TO_CHAR(DATE_TRUNC('day', request_time), 'YYYY-MM-DD') as date,
        COALESCE(SUM(earned_usd), 0) as earned_usd,
        COALESCE(SUM(total_tokens), 0) as total_tokens,
        COUNT(*) as total_requests
      FROM t2m_usage_logs
      WHERE user_id = ${claims.sub}
        AND request_time >= NOW() - (${days} || ' days')::INTERVAL
      GROUP BY DATE_TRUNC('day', request_time)
      ORDER BY date ASC
    `;

    return okResponse({ days, series });
  }

  return errorResponse("Not Found", 404);
}
