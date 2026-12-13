import type { PgDb } from "@skimtoken/shared-worker-kit/db/pgdb";
import { PayoutRequest, UserWallet } from "../types";
import { uid } from "../utils";

export const MIN_PAYOUT_USD = 5.0;
export const MAX_PAYOUT_USD = 1_000_000.0;
export const NETWORK_FEES: Record<string, number> = {
  "USDT-TRC20": 0.5,
  "USDT-POLYGON": 0.2,
  "SOL": 0.2,
  "USDT-ERC20": 2.0,
  "USDC-ERC20": 2.0,
  "TON": 0.3,
  "BTC": 3.0,
};

export class PayoutTxError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PayoutTxError";
    this.status = status;
    this.code = code;
  }
}

export interface RequestPayoutInput {
  userId: string;
  amountUsd: number;
  walletId?: string;
  idempotencyKey?: string;
}

export interface RequestPayoutResult {
  payout: PayoutRequest;
  idempotent: boolean;
}

function assertSameIdempotentRequest(
  prev: PayoutRequest,
  amountUsd: number,
  walletId?: string
): void {
  const prevAmt = Math.round(Number(prev.amount_usd) * 1e6) / 1e6;
  if (prevAmt !== amountUsd || (walletId && prev.wallet_id !== walletId)) {
    throw new PayoutTxError(
      409,
      "IDEMPOTENCY_CONFLICT",
      "Idempotency-Key already used with different withdrawal parameters."
    );
  }
}

/**
 * Atomically lock user balance, verify funds, freeze balance, create payout request, and append ledger.
 */
export async function requestPayoutTx(
  sql: PgDb,
  input: RequestPayoutInput
): Promise<RequestPayoutResult> {
  const { userId, walletId, idempotencyKey } = input;
  const amountUsd = Math.round(input.amountUsd * 1e6) / 1e6;

  if (!Number.isFinite(amountUsd) || amountUsd < MIN_PAYOUT_USD) {
    throw new PayoutTxError(
      400,
      "INVALID_AMOUNT",
      `Minimum withdrawal amount is $${MIN_PAYOUT_USD.toFixed(2)} USD.`
    );
  }
  if (amountUsd > MAX_PAYOUT_USD) {
    throw new PayoutTxError(400, "INVALID_AMOUNT", "Withdrawal amount exceeds maximum limit.");
  }

  try {
    return await sql.begin(async (tx) => {
      // Lock balance row first so concurrent withdrawal attempts for this user serialize strictly
      const balRows = (await tx.unsafe(
        "SELECT available_balance_usd, frozen_balance_usd FROM t2m_user_balances WHERE user_id = $1 FOR UPDATE",
        [userId]
      )) as unknown as Array<{ available_balance_usd: string | number; frozen_balance_usd: string | number }>;

      if (idempotencyKey) {
        const existing = (await tx.unsafe(
          "SELECT * FROM t2m_payout_requests WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1",
          [userId, idempotencyKey]
        )) as unknown as PayoutRequest[];
        if (existing.length > 0) {
          assertSameIdempotentRequest(existing[0], amountUsd, walletId);
          return { payout: existing[0], idempotent: true };
        }
      }

      const walletRows = walletId
        ? ((await tx.unsafe(
            "SELECT * FROM t2m_user_wallets WHERE id = $1 AND user_id = $2 AND status = 'active' LIMIT 1",
            [walletId, userId]
          )) as unknown as UserWallet[])
        : ((await tx.unsafe(
            "SELECT * FROM t2m_user_wallets WHERE user_id = $1 AND status = 'active' ORDER BY is_primary DESC, created_at ASC LIMIT 1",
            [userId]
          )) as unknown as UserWallet[]);

      if (walletRows.length === 0) {
        throw new PayoutTxError(400, "NO_WALLET", "Please register a crypto wallet before requesting a payout.");
      }
      const wallet = walletRows[0];

      const available = balRows.length > 0 ? Number(balRows[0].available_balance_usd) : 0;
      if (!Number.isFinite(available) || available < amountUsd) {
        throw new PayoutTxError(
          400,
          "INSUFFICIENT_BALANCE",
          `Insufficient available balance. You have $${Math.max(0, available).toFixed(2)} USD available.`
        );
      }

      const fee = NETWORK_FEES[wallet.network] ?? 0.5;
      const netAmount = Number((amountUsd - fee).toFixed(6));
      if (!Number.isFinite(netAmount) || netAmount <= 0) {
        throw new PayoutTxError(400, "AMOUNT_TOO_SMALL", "Withdrawal amount must exceed network fee.");
      }
      const cryptoAmount = `${netAmount.toFixed(2)} ${wallet.network.split("-")[0]}`;

      const updatedBal = (await tx.unsafe(
        `UPDATE t2m_user_balances SET
          available_balance_usd = available_balance_usd - $1,
          frozen_balance_usd = frozen_balance_usd + $1,
          updated_at = NOW()
        WHERE user_id = $2
          AND available_balance_usd >= $1
        RETURNING available_balance_usd`,
        [amountUsd, userId]
      )) as unknown as Array<{ available_balance_usd: string | number }>;

      if (updatedBal.length !== 1) {
        throw new PayoutTxError(400, "INSUFFICIENT_BALANCE", "Insufficient available balance.");
      }

      const balanceAfter = Number(updatedBal[0].available_balance_usd);
      if (!Number.isFinite(balanceAfter) || balanceAfter < 0) {
        throw new PayoutTxError(400, "NEGATIVE_BALANCE", "Balance invariant violated.");
      }
      const balanceBefore = Number((balanceAfter + amountUsd).toFixed(6));

      const payoutId = uid("po");
      const ledgerId = uid("ldg");

      const createdRows = (await tx.unsafe(
        `INSERT INTO t2m_payout_requests (
          id, user_id, wallet_id, network, address, amount_usd, fee_usd, net_amount_usd,
          crypto_amount, tx_hash, status, idempotency_key, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, '', 'pending', $10, NOW(), NOW()
        ) RETURNING *`,
        [
          payoutId,
          userId,
          wallet.id,
          wallet.network,
          wallet.address,
          amountUsd,
          fee,
          netAmount,
          cryptoAmount,
          idempotencyKey || null,
        ]
      )) as unknown as PayoutRequest[];

      await tx.unsafe(
        `INSERT INTO t2m_payout_ledger (
          id, user_id, type, amount_usd, balance_before_usd, balance_after_usd, reference_id, note, created_at
        ) VALUES (
          $1, $2, 'payout_freeze', $3,
          $4, $5, $6,
          $7, NOW()
        )`,
        [
          ledgerId,
          userId,
          -amountUsd,
          balanceBefore,
          balanceAfter,
          payoutId,
          `Withdrawal to ${wallet.network} (${wallet.address.slice(0, 8)}...)`,
        ]
      );

      return { payout: createdRows[0], idempotent: false };
    });
  } catch (err: any) {
    if (err instanceof PayoutTxError) throw err;
    if (idempotencyKey && err?.code === "23505") {
      const existing = (await sql.unsafe(
        "SELECT * FROM t2m_payout_requests WHERE user_id = $1 AND idempotency_key = $2 LIMIT 1",
        [userId, idempotencyKey]
      )) as unknown as PayoutRequest[];
      if (existing.length > 0) {
        assertSameIdempotentRequest(existing[0], amountUsd, walletId);
        return { payout: existing[0], idempotent: true };
      }
    }
    throw err;
  }
}
