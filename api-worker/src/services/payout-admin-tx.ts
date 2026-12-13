import type { PgDb } from "@skimtoken/shared-worker-kit/db/pgdb";
import { PayoutRequest } from "../types";
import { uid } from "../utils";
import { PayoutTxError } from "./payout-tx";

export interface ProcessPayoutInput {
  adminUserId: string;
  payoutId: string;
  action: "complete" | "reject";
  txHash?: string;
  rejectReason?: string;
}

/**
 * Atomically complete or reject a pending payout request inside a single DB transaction.
 */
export async function processPayoutTx(
  sql: PgDb,
  input: ProcessPayoutInput
): Promise<{ message: string; tx_hash?: string }> {
  const { adminUserId, payoutId, action } = input;

  return await sql.begin(async (tx) => {
    const adminRows = (await tx.unsafe(
      "SELECT id, role, status FROM t2m_users WHERE id = $1 LIMIT 1",
      [adminUserId]
    )) as unknown as Array<{ id: string; role: string; status: string }>;

    if (adminRows.length === 0 || adminRows[0].status !== "active" || adminRows[0].role !== "admin") {
      throw new PayoutTxError(403, "FORBIDDEN", "Admin privileges required");
    }

    const pRows = (await tx.unsafe(
      "SELECT * FROM t2m_payout_requests WHERE id = $1 FOR UPDATE",
      [payoutId]
    )) as unknown as PayoutRequest[];

    if (pRows.length === 0) {
      throw new PayoutTxError(404, "NOT_FOUND", "Payout request not found");
    }
    const po = pRows[0];
    if (po.status !== "pending" && po.status !== "processing") {
      throw new PayoutTxError(400, "INVALID_STATUS", `Cannot process payout in ${po.status} status`);
    }

    const balRows = (await tx.unsafe(
      "SELECT available_balance_usd, frozen_balance_usd FROM t2m_user_balances WHERE user_id = $1 FOR UPDATE",
      [po.user_id]
    )) as unknown as Array<{ available_balance_usd: string | number; frozen_balance_usd: string | number }>;

    const poAmount = Number(po.amount_usd);
    const availBefore = balRows.length > 0 ? Number(balRows[0].available_balance_usd) : 0;
    const frozenBefore = balRows.length > 0 ? Number(balRows[0].frozen_balance_usd) : 0;
    if (!Number.isFinite(frozenBefore) || frozenBefore < poAmount) {
      throw new PayoutTxError(409, "INVALID_FROZEN_BALANCE", "Frozen balance is insufficient for payout settlement.");
    }

    if (action === "complete") {
      const txHash = input.txHash?.trim() || `0x${uid()}`;
      const updatedReq = (await tx.unsafe(
        `UPDATE t2m_payout_requests SET
          status = 'completed',
          tx_hash = $1,
          processed_at = NOW(),
          updated_at = NOW()
        WHERE id = $2 AND status IN ('pending', 'processing')
        RETURNING id`,
        [txHash, payoutId]
      )) as unknown as Array<{ id: string }>;
      if (updatedReq.length !== 1) {
        throw new PayoutTxError(409, "INVALID_STATUS", "Payout status changed concurrently.");
      }

      const updatedBal = (await tx.unsafe(
        `UPDATE t2m_user_balances SET
          frozen_balance_usd = frozen_balance_usd - $1,
          withdrawn_usd = withdrawn_usd + $1,
          updated_at = NOW()
        WHERE user_id = $2 AND frozen_balance_usd >= $1
        RETURNING available_balance_usd`,
        [poAmount, po.user_id]
      )) as unknown as Array<{ available_balance_usd: string | number }>;
      if (updatedBal.length !== 1) {
        throw new PayoutTxError(409, "INVALID_FROZEN_BALANCE", "Failed to deduct frozen balance.");
      }

      await tx.unsafe(
        `INSERT INTO t2m_payout_ledger (
          id, user_id, type, amount_usd, balance_before_usd, balance_after_usd, reference_id, note, created_at
        ) VALUES ($1, $2, 'payout_success', 0, $3, $3, $4, $5, NOW())`,
        [uid("ldg"), po.user_id, availBefore, payoutId, `Payout completed: Tx ${txHash}`]
      );

      return { message: "Payout marked as completed", tx_hash: txHash };
    }

    const reason = input.rejectReason?.trim() || "Rejected by admin";
    const updatedReq = (await tx.unsafe(
      `UPDATE t2m_payout_requests SET
        status = 'rejected',
        reject_reason = $1,
        processed_at = NOW(),
        updated_at = NOW()
      WHERE id = $2 AND status IN ('pending', 'processing')
      RETURNING id`,
      [reason, payoutId]
    )) as unknown as Array<{ id: string }>;
    if (updatedReq.length !== 1) {
      throw new PayoutTxError(409, "INVALID_STATUS", "Payout status changed concurrently.");
    }

    const updatedBal = (await tx.unsafe(
      `UPDATE t2m_user_balances SET
        frozen_balance_usd = frozen_balance_usd - $1,
        available_balance_usd = available_balance_usd + $1,
        updated_at = NOW()
      WHERE user_id = $2 AND frozen_balance_usd >= $1
      RETURNING available_balance_usd`,
      [poAmount, po.user_id]
    )) as unknown as Array<{ available_balance_usd: string | number }>;
    if (updatedBal.length !== 1) {
      throw new PayoutTxError(409, "INVALID_FROZEN_BALANCE", "Failed to unfreeze balance.");
    }

    const availAfter = Number(updatedBal[0].available_balance_usd);
    await tx.unsafe(
      `INSERT INTO t2m_payout_ledger (
        id, user_id, type, amount_usd, balance_before_usd, balance_after_usd, reference_id, note, created_at
      ) VALUES ($1, $2, 'payout_reject_unfreeze', $3, $4, $5, $6, $7, NOW())`,
      [uid("ldg"), po.user_id, poAmount, availBefore, availAfter, payoutId, `Payout rejected: ${reason}`]
    );

    return { message: "Payout rejected and balance unfrozen" };
  });
}
