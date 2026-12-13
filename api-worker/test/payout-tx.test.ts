import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import worker from "../index";
import { signJwt } from "../src/auth/crypto";
import type { Env } from "../src/types";
import { SimulatedTxPg } from "./sim-pg";

const REAL_SECRET = "prod_secret_9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d";
const CTX = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

describe("W2A-P1-06: Payout Transaction Atomicity, Idempotency & Race Prevention", () => {
  let sim: SimulatedTxPg;
  const env: Env = { DB: "mock", JWT_SECRET: REAL_SECRET };

  beforeEach(() => {
    sim = new SimulatedTxPg();
    (globalThis as any).__T2M_TEST_PGDB__ = () => sim.asPgDb();
  });

  async function userToken(sub = "u_1", role = "user") {
    return signJwt(
      { sub, email: `${sub}@token2money.com`, role, exp: Math.floor(Date.now() / 1000) + 3600, iat: 1 },
      REAL_SECRET
    );
  }

  it("serializes concurrent payout requests via sql.begin + FOR UPDATE and prevents double-spend", async () => {
    const token = await userToken("u_1");
    const responses = await Promise.all(
      Array.from({ length: 5 }, () =>
        worker.fetch(
          new Request("https://token2money.com/api/payouts/request", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ amount_usd: 8, wallet_id: "wlt_1" }),
          }),
          env,
          CTX
        )
      )
    );

    const statuses = responses.map((r) => r.status);
    assert.equal(statuses.filter((s) => s === 200).length, 1);
    assert.equal(statuses.filter((s) => s === 400).length, 4);

    const bal = sim.balances.get("u_1")!;
    assert.equal(bal.available_balance_usd, 2);
    assert.equal(bal.frozen_balance_usd, 8);
    assert.equal(sim.payouts.length, 1);
    assert.equal(sim.ledger.length, 1);
    assert.equal(sim.ledger[0].balance_before_usd, 10);
    assert.equal(sim.ledger[0].balance_after_usd, 2);
  });

  it("handles concurrent identical Idempotency-Key retries safely and rejects parameter conflicts with 409", async () => {
    const token = await userToken("u_1");
    const retries = await Promise.all(
      Array.from({ length: 3 }, () =>
        worker.fetch(
          new Request("https://token2money.com/api/payouts/request", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
              "Idempotency-Key": "idem-withdraw-001",
            },
            body: JSON.stringify({ amount_usd: 10, wallet_id: "wlt_1" }),
          }),
          env,
          CTX
        )
      )
    );

    assert.deepEqual(
      retries.map((r) => r.status),
      [200, 200, 200]
    );
    const bodies = (await Promise.all(retries.map((r) => r.json()))) as Array<{ payout: { id: string } }>;
    assert.equal(new Set(bodies.map((b) => b.payout.id)).size, 1);
    assert.equal(sim.payouts.length, 1);
    assert.equal(sim.balances.get("u_1")!.available_balance_usd, 0);
    assert.equal(sim.balances.get("u_1")!.frozen_balance_usd, 10);

    const conflict = await worker.fetch(
      new Request("https://token2money.com/api/payouts/request", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "Idempotency-Key": "idem-withdraw-001",
        },
        body: JSON.stringify({ amount_usd: 6, wallet_id: "wlt_1" }),
      }),
      env,
      CTX
    );
    assert.equal(conflict.status, 409);
  });

  it("rolls back balance freeze and payout insert completely on mid-transaction failure", async () => {
    const token = await userToken("u_1");
    sim.failOnLedgerInsert = true;

    const res = await worker.fetch(
      new Request("https://token2money.com/api/payouts/request", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ amount_usd: 6, wallet_id: "wlt_1" }),
      }),
      env,
      CTX
    );
    assert.equal(res.status, 500);
    assert.equal(sim.balances.get("u_1")!.available_balance_usd, 10);
    assert.equal(sim.balances.get("u_1")!.frozen_balance_usd, 0);
    assert.equal(sim.payouts.length, 0);
  });

  it("rejects non-finite and out-of-range withdrawal amounts and enforces transactional admin settlement", async () => {
    const token = await userToken("u_1");
    for (const badAmount of [null, "Infinity", -5, 4.99, 2_000_000]) {
      const badRes = await worker.fetch(
        new Request("https://token2money.com/api/payouts/request", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ amount_usd: badAmount, wallet_id: "wlt_1" }),
        }),
        env,
        CTX
      );
      assert.equal(badRes.status, 400);
    }

    const createRes = await worker.fetch(
      new Request("https://token2money.com/api/payouts/request", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ amount_usd: 7, wallet_id: "wlt_1" }),
      }),
      env,
      CTX
    );
    assert.equal(createRes.status, 200);
    const { payout } = (await createRes.json()) as { payout: { id: string } };

    const adminToken = await userToken("u_admin", "admin");
    const [r1, r2] = await Promise.all([
      worker.fetch(
        new Request("https://token2money.com/api/payouts/admin/process", {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ payout_id: payout.id, action: "reject", reject_reason: "test" }),
        }),
        env,
        CTX
      ),
      worker.fetch(
        new Request("https://token2money.com/api/payouts/admin/process", {
          method: "POST",
          headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" },
          body: JSON.stringify({ payout_id: payout.id, action: "complete" }),
        }),
        env,
        CTX
      ),
    ]);

    assert.deepEqual([r1.status, r2.status].sort(), [200, 400]);
    assert.equal(sim.balances.get("u_1")!.available_balance_usd, 10);
    assert.equal(sim.balances.get("u_1")!.frozen_balance_usd, 0);
  });
});
