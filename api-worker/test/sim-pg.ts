import assert from "node:assert/strict";

export interface BalanceRow {
  user_id: string;
  available_balance_usd: number;
  frozen_balance_usd: number;
  withdrawn_usd: number;
}

export interface PayoutRow {
  id: string;
  user_id: string;
  wallet_id: string;
  network: string;
  address: string;
  amount_usd: number;
  fee_usd: number;
  net_amount_usd: number;
  crypto_amount: string;
  tx_hash: string;
  status: string;
  reject_reason: string;
  idempotency_key: string | null;
}

export interface LedgerRow {
  id: string;
  user_id: string;
  type: string;
  amount_usd: number;
  balance_before_usd: number;
  balance_after_usd: number;
  reference_id: string;
}

export class SimulatedTxPg {
  users = [
    { id: "u_1", role: "user", status: "active" },
    { id: "u_admin", role: "admin", status: "active" },
  ];
  wallets = [
    {
      id: "wlt_1",
      user_id: "u_1",
      network: "USDT-TRC20",
      address: "T9yD14Nj9j7xAB4dbGeiX9h8unkKHxuWwb",
      is_primary: true,
      status: "active",
    },
  ];
  balances = new Map<string, BalanceRow>([
    ["u_1", { user_id: "u_1", available_balance_usd: 10, frozen_balance_usd: 0, withdrawn_usd: 0 }],
  ]);
  payouts: PayoutRow[] = [];
  ledger: LedgerRow[] = [];
  failOnLedgerInsert = false;

  private lockQueue = Promise.resolve();

  private async runQuery(sql: string, params: any[], heldLock: boolean): Promise<any[]> {
    // Artificial async delay to expose race conditions if FOR UPDATE / tx isolation is missing
    await new Promise((r) => setTimeout(r, 5));

    if (sql.includes("FROM t2m_users WHERE id =")) {
      const id = String(params[0]);
      return this.users.filter((u) => u.id === id);
    }
    if (sql.includes("FROM t2m_user_balances WHERE user_id =")) {
      assert.equal(heldLock, true, "Balance read for payout must run inside transaction");
      const row = this.balances.get(String(params[0]));
      return row ? [{ ...row }] : [];
    }
    if (sql.includes("FROM t2m_payout_requests WHERE user_id = $1 AND idempotency_key = $2")) {
      const [uid, idem] = params;
      return this.payouts.filter((p) => p.user_id === uid && p.idempotency_key === idem).map((p) => ({ ...p }));
    }
    if (sql.includes("FROM t2m_user_wallets")) {
      const uid = params.length === 2 ? params[1] : params[0];
      const wid = params.length === 2 ? params[0] : null;
      return this.wallets.filter((w) => w.user_id === uid && w.status === "active" && (!wid || w.id === wid));
    }
    if (sql.includes("UPDATE t2m_user_balances SET") && sql.includes("available_balance_usd >= $1")) {
      const [amt, uid] = [Number(params[0]), String(params[1])];
      const row = this.balances.get(uid);
      if (!row || row.available_balance_usd < amt) return [];
      const nextAvail = Number((row.available_balance_usd - amt).toFixed(6));
      if (nextAvail < 0) throw new Error("CHECK violation: negative available_balance_usd");
      row.available_balance_usd = nextAvail;
      row.frozen_balance_usd = Number((row.frozen_balance_usd + amt).toFixed(6));
      return [{ available_balance_usd: row.available_balance_usd }];
    }
    if (sql.includes("INSERT INTO t2m_payout_requests")) {
      const [id, user_id, wallet_id, network, address, amount_usd, fee_usd, net_amount_usd, crypto_amount, idempotency_key] = params;
      if (idempotency_key) {
        const dup = this.payouts.find((p) => p.user_id === user_id && p.idempotency_key === idempotency_key);
        if (dup) {
          const err: any = new Error("duplicate key");
          err.code = "23505";
          throw err;
        }
      }
      const row: PayoutRow = {
        id,
        user_id,
        wallet_id,
        network,
        address,
        amount_usd: Number(amount_usd),
        fee_usd: Number(fee_usd),
        net_amount_usd: Number(net_amount_usd),
        crypto_amount,
        tx_hash: "",
        status: "pending",
        reject_reason: "",
        idempotency_key: idempotency_key ?? null,
      };
      this.payouts.push(row);
      return [{ ...row }];
    }
    if (sql.includes("INSERT INTO t2m_payout_ledger")) {
      if (this.failOnLedgerInsert) {
        throw new Error("Simulated DB ledger write failure");
      }
      if (sql.includes("'payout_success'")) {
        const [id, user_id, avail, reference_id] = params;
        this.ledger.push({
          id,
          user_id,
          type: "payout_success",
          amount_usd: 0,
          balance_before_usd: Number(avail),
          balance_after_usd: Number(avail),
          reference_id: String(reference_id),
        });
      } else {
        const [id, user_id, amount_usd, balance_before_usd, balance_after_usd, reference_id] = params;
        this.ledger.push({
          id,
          user_id,
          type: sql.includes("'payout_freeze'") ? "payout_freeze" : "payout_reject_unfreeze",
          amount_usd: Number(amount_usd),
          balance_before_usd: Number(balance_before_usd),
          balance_after_usd: Number(balance_after_usd),
          reference_id: String(reference_id),
        });
      }
      return [];
    }
    if (sql.includes("FROM t2m_payout_requests WHERE id = $1 FOR UPDATE")) {
      return this.payouts.filter((p) => p.id === String(params[0])).map((p) => ({ ...p }));
    }
    if (sql.includes("UPDATE t2m_payout_requests SET") && sql.includes("status = 'completed'")) {
      const [txHash, id] = params;
      const po = this.payouts.find((p) => p.id === id && (p.status === "pending" || p.status === "processing"));
      if (!po) return [];
      po.status = "completed";
      po.tx_hash = String(txHash);
      return [{ id: po.id }];
    }
    if (sql.includes("UPDATE t2m_payout_requests SET") && sql.includes("status = 'rejected'")) {
      const [reason, id] = params;
      const po = this.payouts.find((p) => p.id === id && (p.status === "pending" || p.status === "processing"));
      if (!po) return [];
      po.status = "rejected";
      po.reject_reason = String(reason);
      return [{ id: po.id }];
    }
    if (sql.includes("UPDATE t2m_user_balances SET") && sql.includes("withdrawn_usd = withdrawn_usd + $1")) {
      const [amt, uid] = [Number(params[0]), String(params[1])];
      const row = this.balances.get(uid);
      if (!row || row.frozen_balance_usd < amt) return [];
      row.frozen_balance_usd = Number((row.frozen_balance_usd - amt).toFixed(6));
      row.withdrawn_usd = Number((row.withdrawn_usd + amt).toFixed(6));
      return [{ available_balance_usd: row.available_balance_usd }];
    }
    if (sql.includes("UPDATE t2m_user_balances SET") && sql.includes("available_balance_usd = available_balance_usd + $1")) {
      const [amt, uid] = [Number(params[0]), String(params[1])];
      const row = this.balances.get(uid);
      if (!row || row.frozen_balance_usd < amt) return [];
      row.frozen_balance_usd = Number((row.frozen_balance_usd - amt).toFixed(6));
      row.available_balance_usd = Number((row.available_balance_usd + amt).toFixed(6));
      return [{ available_balance_usd: row.available_balance_usd }];
    }
    return [];
  }

  asPgDb() {
    const fn: any = async (strings: TemplateStringsArray, ...values: unknown[]) =>
      this.runQuery(strings.join("?"), values, false);
    fn.unsafe = async (sql: string, params: any[] = []) => this.runQuery(sql, params, false);
    fn.begin = async (cb: (tx: any) => Promise<any>) => {
      let release!: () => void;
      const prev = this.lockQueue;
      this.lockQueue = new Promise<void>((r) => {
        release = r;
      });
      await prev;

      const snapBalances = new Map(Array.from(this.balances.entries(), ([k, v]) => [k, { ...v }]));
      const snapPayouts = this.payouts.map((p) => ({ ...p }));
      const snapLedger = this.ledger.map((l) => ({ ...l }));

      const tx: any = {
        unsafe: async (sql: string, params: any[] = []) => this.runQuery(sql, params, true),
      };
      try {
        return await cb(tx);
      } catch (err) {
        this.balances = snapBalances;
        this.payouts = snapPayouts;
        this.ledger = snapLedger;
        throw err;
      } finally {
        release();
      }
    };
    return fn;
  }
}
