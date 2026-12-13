// Payouts & Financial Ledger Routes
import { Env, PayoutRequest } from "../types";
import { getDb } from "../db";
import { requireAuth } from "../auth/middleware";
import { okResponse, errorResponse } from "../utils";
import {
  MIN_PAYOUT_USD,
  NETWORK_FEES,
  PayoutTxError,
  requestPayoutTx,
} from "../services/payout-tx";
import { processPayoutTx } from "../services/payout-admin-tx";

export async function handlePayoutRoutes(
  request: Request,
  env: Env,
  pathname: string
): Promise<Response> {
  const claims = await requireAuth(request, env);
  const method = request.method;
  const sql = getDb(env);

  // GET /api/payouts/balance
  if (method === "GET" && pathname === "/api/payouts/balance") {
    const rows = await sql`SELECT * FROM t2m_user_balances WHERE user_id = ${claims.sub} LIMIT 1`;
    const balance = rows[0] || {
      total_earned_usd: 0,
      available_balance_usd: 0,
      frozen_balance_usd: 0,
      withdrawn_usd: 0,
    };
    return okResponse({ balance, min_payout_usd: MIN_PAYOUT_USD, network_fees: NETWORK_FEES });
  }

  // GET /api/payouts/requests
  if (method === "GET" && pathname === "/api/payouts/requests") {
    const requests = (await sql`
      SELECT * FROM t2m_payout_requests
      WHERE user_id = ${claims.sub}
      ORDER BY created_at DESC
    `) as unknown as PayoutRequest[];

    return okResponse({ requests });
  }

  // POST /api/payouts/request (Submit withdrawal request inside atomic DB transaction)
  if (method === "POST" && pathname === "/api/payouts/request") {
    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return errorResponse("Invalid JSON request body.", 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return errorResponse("Invalid JSON request body.", 400);
    }

    if (body.wallet_id !== undefined && body.wallet_id !== null && typeof body.wallet_id !== "string") {
      return errorResponse("wallet_id must be a string.", 400);
    }
    if (body.idempotency_key !== undefined && body.idempotency_key !== null && typeof body.idempotency_key !== "string") {
      return errorResponse("idempotency_key must be a string.", 400, "INVALID_IDEMPOTENCY_KEY");
    }

    const amountUsd = typeof body.amount_usd === "number" || typeof body.amount_usd === "string"
      ? Number(body.amount_usd)
      : NaN;
    const walletId = typeof body.wallet_id === "string" ? body.wallet_id.trim() || undefined : undefined;
    const rawIdem = request.headers.get("Idempotency-Key") ?? body.idempotency_key;
    const idempotencyKey = typeof rawIdem === "string" ? rawIdem.trim() : "";

    if (idempotencyKey.length > 128) {
      return errorResponse("Idempotency-Key must be at most 128 characters.", 400, "INVALID_IDEMPOTENCY_KEY");
    }

    try {
      const result = await requestPayoutTx(sql, {
        userId: claims.sub,
        amountUsd,
        walletId,
        idempotencyKey: idempotencyKey || undefined,
      });

      return okResponse({
        payout: result.payout,
        idempotent: result.idempotent,
        message: result.idempotent
          ? "Payout request returned idempotently."
          : "Payout request submitted successfully!",
      });
    } catch (err) {
      if (err instanceof PayoutTxError) {
        return errorResponse(err.message, err.status, err.code);
      }
      throw err;
    }
  }

  // GET /api/payouts/ledger
  if (method === "GET" && pathname === "/api/payouts/ledger") {
    const ledger = await sql`
      SELECT * FROM t2m_payout_ledger
      WHERE user_id = ${claims.sub}
      ORDER BY created_at DESC
      LIMIT 50
    `;
    return okResponse({ ledger });
  }

  // POST /api/payouts/admin/process (Admin complete/reject payout)
  if (method === "POST" && pathname === "/api/payouts/admin/process") {
    if (claims.role !== "admin") {
      return errorResponse("Admin privileges required", 403);
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return errorResponse("Invalid JSON request body.", 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return errorResponse("Invalid JSON request body.", 400);
    }

    const payoutId = typeof body.payout_id === "string" ? body.payout_id.trim() : "";
    const action = body.action;

    if (!payoutId || (action !== "complete" && action !== "reject")) {
      return errorResponse("payout_id and action (complete|reject) are required.", 400);
    }

    try {
      const res = await processPayoutTx(sql, {
        adminUserId: claims.sub,
        payoutId,
        action,
        txHash: typeof body.tx_hash === "string" ? body.tx_hash : undefined,
        rejectReason: typeof body.reject_reason === "string" ? body.reject_reason : undefined,
      });
      return okResponse(res);
    } catch (err) {
      if (err instanceof PayoutTxError) {
        return errorResponse(err.message, err.status, err.code);
      }
      throw err;
    }
  }

  return errorResponse("Not Found", 404);
}
