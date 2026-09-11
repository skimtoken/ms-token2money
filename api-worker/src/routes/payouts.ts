// Payouts & Financial Ledger Routes
import { Env, PayoutRequest, UserWallet } from "../types";
import { getDb } from "../db";
import { requireAuth } from "../auth/middleware";
import { uid, okResponse, errorResponse } from "../utils";

const MIN_PAYOUT_USD = 5.0; // Minimum payout request amount
const NETWORK_FEES: Record<string, number> = {
  "USDT-TRC20": 0.5,
  "USDT-POLYGON": 0.2,
  "SOL": 0.2,
  "USDT-ERC20": 2.0,
  "USDC-ERC20": 2.0,
  "TON": 0.3,
  "BTC": 3.0,
};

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

  // POST /api/payouts/request (Submit withdrawal request)
  if (method === "POST" && pathname === "/api/payouts/request") {
    const body = (await request.json()) as { amount_usd?: number; wallet_id?: string };
    const amountUsd = Number(body.amount_usd);
    const walletId = body.wallet_id?.trim();

    if (!amountUsd || isNaN(amountUsd) || amountUsd < MIN_PAYOUT_USD) {
      return errorResponse(`Minimum withdrawal amount is $${MIN_PAYOUT_USD.toFixed(2)} USD.`, 400);
    }

    // Check wallet
    let wallet: UserWallet | null = null;
    if (walletId) {
      const wRows = (await sql`
        SELECT * FROM t2m_user_wallets WHERE id = ${walletId} AND user_id = ${claims.sub} LIMIT 1
      `) as unknown as UserWallet[];
      if (wRows.length > 0) wallet = wRows[0];
    } else {
      // Find primary wallet
      const wRows = (await sql`
        SELECT * FROM t2m_user_wallets WHERE user_id = ${claims.sub} ORDER BY is_primary DESC LIMIT 1
      `) as unknown as UserWallet[];
      if (wRows.length > 0) wallet = wRows[0];
    }

    if (!wallet) {
      return errorResponse("Please register a crypto wallet before requesting a payout.", 400, "NO_WALLET");
    }

    // Check balance
    const balRows = await sql`
      SELECT available_balance_usd FROM t2m_user_balances WHERE user_id = ${claims.sub} FOR UPDATE
    `;
    const available = balRows.length > 0 ? Number(balRows[0].available_balance_usd) : 0;

    if (available < amountUsd) {
      return errorResponse(`Insufficient available balance. You have $${available.toFixed(2)} USD available.`, 400);
    }

    const fee = NETWORK_FEES[wallet.network] || 0.5;
    const netAmount = Math.max(0, amountUsd - fee);
    const cryptoAmount = `${netAmount.toFixed(2)} ${wallet.network.split("-")[0]}`;

    const payoutId = uid("po");
    const ledgerId = uid("ldg");

    // 1. Freeze balance
    await sql`
      UPDATE t2m_user_balances SET
        available_balance_usd = available_balance_usd - ${amountUsd},
        frozen_balance_usd = frozen_balance_usd + ${amountUsd},
        updated_at = NOW()
      WHERE user_id = ${claims.sub}
    `;

    // 2. Create payout request
    await sql`
      INSERT INTO t2m_payout_requests (
        id, user_id, wallet_id, network, address, amount_usd, fee_usd, net_amount_usd,
        crypto_amount, tx_hash, status, created_at, updated_at
      ) VALUES (
        ${payoutId}, ${claims.sub}, ${wallet.id}, ${wallet.network}, ${wallet.address},
        ${amountUsd}, ${fee}, ${netAmount}, ${cryptoAmount}, '', 'pending', NOW(), NOW()
      )
    `;

    // 3. Payout Ledger
    await sql`
      INSERT INTO t2m_payout_ledger (
        id, user_id, type, amount_usd, balance_before_usd, balance_after_usd, reference_id, note, created_at
      ) VALUES (
        ${ledgerId}, ${claims.sub}, 'payout_freeze', ${-amountUsd},
        ${available}, ${available - amountUsd}, ${payoutId},
        ${'Withdrawal to ' + wallet.network + ' (' + wallet.address.slice(0, 8) + '...)'}, NOW()
      )
    `;

    const created = (await sql`SELECT * FROM t2m_payout_requests WHERE id = ${payoutId}`) as unknown as PayoutRequest[];
    return okResponse({ payout: created[0], message: "Payout request submitted successfully!" });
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

    const body = (await request.json()) as {
      payout_id?: string;
      action?: "complete" | "reject";
      tx_hash?: string;
      reject_reason?: string;
    };

    const payoutId = body.payout_id?.trim();
    const action = body.action;

    if (!payoutId || !action) {
      return errorResponse("payout_id and action (complete|reject) are required.", 400);
    }

    const pRows = (await sql`SELECT * FROM t2m_payout_requests WHERE id = ${payoutId} FOR UPDATE`) as unknown as PayoutRequest[];
    if (pRows.length === 0) return errorResponse("Payout request not found", 404);

    const po = pRows[0];
    if (po.status !== "pending" && po.status !== "processing") {
      return errorResponse(`Cannot process payout in ${po.status} status`, 400);
    }

    if (action === "complete") {
      const txHash = body.tx_hash?.trim() || `0x${uid()}`;
      await sql`
        UPDATE t2m_payout_requests SET
          status = 'completed',
          tx_hash = ${txHash},
          processed_at = NOW(),
          updated_at = NOW()
        WHERE id = ${payoutId}
      `;

      await sql`
        UPDATE t2m_user_balances SET
          frozen_balance_usd = frozen_balance_usd - ${po.amount_usd},
          withdrawn_usd = withdrawn_usd + ${po.amount_usd},
          updated_at = NOW()
        WHERE user_id = ${po.user_id}
      `;

      const ledgerId = uid("ldg");
      await sql`
        INSERT INTO t2m_payout_ledger (
          id, user_id, type, amount_usd, balance_before_usd, balance_after_usd, reference_id, note, created_at
        ) VALUES (
          ${ledgerId}, ${po.user_id}, 'payout_success', 0,
          0, 0, ${payoutId}, ${'Payout completed: Tx ' + txHash}, NOW()
        )
      `;

      return okResponse({ message: "Payout marked as completed", tx_hash: txHash });
    }

    if (action === "reject") {
      const reason = body.reject_reason?.trim() || "Rejected by admin";
      await sql`
        UPDATE t2m_payout_requests SET
          status = 'rejected',
          reject_reason = ${reason},
          processed_at = NOW(),
          updated_at = NOW()
        WHERE id = ${payoutId}
      `;

      // Return frozen back to available
      await sql`
        UPDATE t2m_user_balances SET
          frozen_balance_usd = frozen_balance_usd - ${po.amount_usd},
          available_balance_usd = available_balance_usd + ${po.amount_usd},
          updated_at = NOW()
        WHERE user_id = ${po.user_id}
      `;

      const ledgerId = uid("ldg");
      await sql`
        INSERT INTO t2m_payout_ledger (
          id, user_id, type, amount_usd, balance_before_usd, balance_after_usd, reference_id, note, created_at
        ) VALUES (
          ${ledgerId}, ${po.user_id}, 'payout_reject_unfreeze', ${po.amount_usd},
          0, 0, ${payoutId}, ${'Payout rejected: ' + reason}, NOW()
        )
      `;

      return okResponse({ message: "Payout rejected and balance unfrozen" });
    }

    return errorResponse("Invalid action", 400);
  }

  return errorResponse("Not Found", 404);
}
