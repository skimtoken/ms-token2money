// Accounting & Settlement Service for Contributor Earnings
import { getDb } from "../db";
import { Env, PricingRule } from "../types";
import { uid } from "../utils";

export interface UsageRecordParam {
  userId: string;
  keyId: string;
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  statusCode?: number;
}

/**
 * Get pricing reward rule for a model or provider.
 */
export async function getPricingRule(env: Env, provider: string, model: string): Promise<PricingRule | null> {
  const sql = getDb(env);
  const rows = await sql`
    SELECT * FROM t2m_pricing_rules 
    WHERE provider = ${provider} AND model = ${model} AND status = 'active'
    LIMIT 1
  `;
  if (rows.length > 0) return rows[0] as unknown as PricingRule;

  // Fallback match by model name only
  const fallbackRows = await sql`
    SELECT * FROM t2m_pricing_rules 
    WHERE model = ${model} AND status = 'active'
    LIMIT 1
  `;
  if (fallbackRows.length > 0) return fallbackRows[0] as unknown as PricingRule;

  return null;
}

/**
 * Record usage, compute contributor USD reward, update key stats & user balance.
 */
export async function recordUsageAndReward(env: Env, param: UsageRecordParam) {
  const sql = getDb(env);
  const { userId, keyId, provider, model, latencyMs, statusCode = 200 } = param;
  const promptTokens = Number.isFinite(param.promptTokens)
    ? Math.max(0, Math.min(10_000_000, Math.floor(param.promptTokens)))
    : 0;
  const completionTokens = Number.isFinite(param.completionTokens)
    ? Math.max(0, Math.min(10_000_000, Math.floor(param.completionTokens)))
    : 0;
  const totalTokens = promptTokens + completionTokens;

  // Calculate earnings
  const rule = await getPricingRule(env, provider, model);
  const promptRate = rule ? Number(rule.prompt_rate_per_1m_usd) : 0.5; // default $0.5 / 1M
  const completionRate = rule ? Number(rule.completion_rate_per_1m_usd) : 2.0; // default $2.0 / 1M

  const promptEarned = (promptTokens * promptRate) / 1000000;
  const completionEarned = (completionTokens * completionRate) / 1000000;
  const earnedUsd = Math.max(0, promptEarned + completionEarned);

  const logId = uid("log");

  try {
    // 1. Insert usage log
    await sql`
      INSERT INTO t2m_usage_logs (
        id, user_id, key_id, provider, model, 
        prompt_tokens, completion_tokens, total_tokens, 
        earned_usd, status_code, latency_ms, request_time
      ) VALUES (
        ${logId}, ${userId}, ${keyId}, ${provider}, ${model},
        ${promptTokens}, ${completionTokens}, ${totalTokens},
        ${earnedUsd}, ${statusCode}, ${latencyMs}, NOW()
      )
    `;

    // 2. Update provider key stats & quota usage
    await sql`
      UPDATE t2m_provider_keys SET
        total_requests = total_requests + 1,
        total_prompt_tokens = total_prompt_tokens + ${promptTokens},
        total_completion_tokens = total_completion_tokens + ${completionTokens},
        total_tokens = total_tokens + ${totalTokens},
        total_earned_usd = total_earned_usd + ${earnedUsd},
        quota_used_usd = quota_used_usd + ${earnedUsd},
        status = CASE
          WHEN quota_limit_usd > 0 AND quota_used_usd + ${earnedUsd} >= quota_limit_usd THEN 'exhausted'
          ELSE status
        END,
        last_used_at = NOW(),
        updated_at = NOW()
      WHERE id = ${keyId}
    `;

    // 3. Update user balance & ledger
    if (earnedUsd > 0) {
      // Ensure user balance row exists
      await sql`
        INSERT INTO t2m_user_balances (user_id, total_earned_usd, available_balance_usd, frozen_balance_usd, withdrawn_usd, updated_at)
        VALUES (${userId}, ${earnedUsd}, ${earnedUsd}, 0, 0, NOW())
        ON CONFLICT (user_id) DO UPDATE SET
          total_earned_usd = t2m_user_balances.total_earned_usd + ${earnedUsd},
          available_balance_usd = t2m_user_balances.available_balance_usd + ${earnedUsd},
          updated_at = NOW()
      `;

      // Get current balance snapshot
      const balRows = await sql`SELECT available_balance_usd FROM t2m_user_balances WHERE user_id = ${userId}`;
      const currentBal = balRows.length > 0 ? Number(balRows[0].available_balance_usd) : earnedUsd;

      // Add payout ledger entry
      const ledgerId = uid("ldg");
      await sql`
        INSERT INTO t2m_payout_ledger (
          id, user_id, type, amount_usd, balance_before_usd, balance_after_usd, reference_id, note, created_at
        ) VALUES (
          ${ledgerId}, ${userId}, 'earning', ${earnedUsd},
          ${currentBal - earnedUsd}, ${currentBal},
          ${logId}, ${'Model: ' + model + ' (' + totalTokens + ' tokens)'}, NOW()
        )
      `;
    }

    return { logId, earnedUsd, totalTokens };
  } catch (err) {
    console.error("Failed to record usage and reward:", err);
    throw err;
  }
}
