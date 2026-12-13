-- Token2Money PostgreSQL Migration 0002
-- W2A-P1-06: Payout request idempotency key & non-negative balance / positive payout constraints

ALTER TABLE t2m_payout_requests
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128);

CREATE UNIQUE INDEX IF NOT EXISTS t2m_payout_requests_user_idem_uniq
    ON t2m_payout_requests (user_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL AND idempotency_key <> '';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_t2m_user_balances_non_negative'
          AND conrelid = 't2m_user_balances'::regclass
    ) THEN
        ALTER TABLE t2m_user_balances
            ADD CONSTRAINT chk_t2m_user_balances_non_negative
            CHECK (
                total_earned_usd >= 0
                AND available_balance_usd >= 0
                AND frozen_balance_usd >= 0
                AND withdrawn_usd >= 0
            );
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_t2m_payout_requests_positive_amounts'
          AND conrelid = 't2m_payout_requests'::regclass
    ) THEN
        ALTER TABLE t2m_payout_requests
            ADD CONSTRAINT chk_t2m_payout_requests_positive_amounts
            CHECK (
                amount_usd > 0
                AND fee_usd >= 0
                AND net_amount_usd >= 0
            );
    END IF;
END $$;
