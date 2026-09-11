-- Token2Money.com (ms-token2money) PostgreSQL Migration 0001
-- Multi-user API Key pooling, contributor crypto wallet settlement, and payout ledger.

-- 1. Users table (Open registration, no SSO required)
CREATE TABLE IF NOT EXISTS t2m_users (
    id             VARCHAR(32) PRIMARY KEY,
    email          VARCHAR(128) NOT NULL UNIQUE,
    password_hash  TEXT NOT NULL,
    salt           TEXT NOT NULL,
    nickname       VARCHAR(64) NOT NULL DEFAULT '',
    role           VARCHAR(20) NOT NULL DEFAULT 'user',
    status         VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS t2m_users_email_idx ON t2m_users (email);

-- 2. User Crypto Wallets
CREATE TABLE IF NOT EXISTS t2m_user_wallets (
    id             VARCHAR(32) PRIMARY KEY,
    user_id        VARCHAR(32) NOT NULL REFERENCES t2m_users(id) ON DELETE CASCADE,
    network        VARCHAR(32) NOT NULL, -- e.g. USDT-TRC20, USDT-ERC20, USDC-ERC20, USDT-POLYGON, SOL, TON, BTC
    address        VARCHAR(256) NOT NULL,
    memo           VARCHAR(128) NOT NULL DEFAULT '',
    label          VARCHAR(64) NOT NULL DEFAULT '',
    is_primary     BOOLEAN NOT NULL DEFAULT TRUE,
    status         VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS t2m_user_wallets_user_idx ON t2m_user_wallets (user_id);

-- 3. Contributed Provider Keys
CREATE TABLE IF NOT EXISTS t2m_provider_keys (
    id                     VARCHAR(32) PRIMARY KEY,
    user_id                VARCHAR(32) NOT NULL REFERENCES t2m_users(id) ON DELETE CASCADE,
    provider               VARCHAR(32) NOT NULL, -- 'openai', 'anthropic', 'deepseek', 'gemini', 'openrouter', 'groq', 'custom'
    key_name               VARCHAR(64) NOT NULL DEFAULT '',
    api_key                TEXT NOT NULL,
    key_mask               VARCHAR(32) NOT NULL,
    base_url               TEXT NOT NULL DEFAULT '',
    models_supported       JSONB NOT NULL DEFAULT '[]'::jsonb,
    weight                 INTEGER NOT NULL DEFAULT 10,
    status                 VARCHAR(20) NOT NULL DEFAULT 'active', -- 'active', 'paused', 'exhausted', 'invalid', 'rate_limited'
    balance_checked_at     TIMESTAMPTZ,
    quota_limit_usd        NUMERIC(12, 4) NOT NULL DEFAULT 0,
    quota_used_usd         NUMERIC(12, 4) NOT NULL DEFAULT 0,
    last_used_at           TIMESTAMPTZ,
    last_error             TEXT NOT NULL DEFAULT '',
    total_requests         BIGINT NOT NULL DEFAULT 0,
    total_prompt_tokens    BIGINT NOT NULL DEFAULT 0,
    total_completion_tokens BIGINT NOT NULL DEFAULT 0,
    total_tokens           BIGINT NOT NULL DEFAULT 0,
    total_earned_usd       NUMERIC(14, 6) NOT NULL DEFAULT 0,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS t2m_provider_keys_user_idx ON t2m_provider_keys (user_id);
CREATE INDEX IF NOT EXISTS t2m_provider_keys_provider_status_idx ON t2m_provider_keys (provider, status);

-- 4. Pricing / Contributor Reward Rules per Model
CREATE TABLE IF NOT EXISTS t2m_pricing_rules (
    id                       VARCHAR(32) PRIMARY KEY,
    provider                 VARCHAR(32) NOT NULL,
    model                    VARCHAR(64) NOT NULL,
    display_name             VARCHAR(64) NOT NULL DEFAULT '',
    prompt_rate_per_1m_usd   NUMERIC(12, 4) NOT NULL DEFAULT 0,
    completion_rate_per_1m_usd NUMERIC(12, 4) NOT NULL DEFAULT 0,
    status                   VARCHAR(20) NOT NULL DEFAULT 'active',
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT t2m_pricing_provider_model_unique UNIQUE (provider, model)
);

-- 5. Usage & Revenue Logs
CREATE TABLE IF NOT EXISTS t2m_usage_logs (
    id                 VARCHAR(32) PRIMARY KEY,
    user_id            VARCHAR(32) NOT NULL REFERENCES t2m_users(id),
    key_id             VARCHAR(32) NOT NULL REFERENCES t2m_provider_keys(id),
    provider           VARCHAR(32) NOT NULL,
    model              VARCHAR(64) NOT NULL,
    prompt_tokens      INTEGER NOT NULL DEFAULT 0,
    completion_tokens  INTEGER NOT NULL DEFAULT 0,
    total_tokens       INTEGER NOT NULL DEFAULT 0,
    earned_usd         NUMERIC(14, 8) NOT NULL DEFAULT 0,
    status_code        INTEGER NOT NULL DEFAULT 200,
    latency_ms         INTEGER NOT NULL DEFAULT 0,
    request_time       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS t2m_usage_logs_user_time_idx ON t2m_usage_logs (user_id, request_time DESC);
CREATE INDEX IF NOT EXISTS t2m_usage_logs_key_time_idx ON t2m_usage_logs (key_id, request_time DESC);

-- 6. User Financial Balances
CREATE TABLE IF NOT EXISTS t2m_user_balances (
    user_id               VARCHAR(32) PRIMARY KEY REFERENCES t2m_users(id) ON DELETE CASCADE,
    total_earned_usd      NUMERIC(14, 6) NOT NULL DEFAULT 0,
    available_balance_usd NUMERIC(14, 6) NOT NULL DEFAULT 0,
    frozen_balance_usd    NUMERIC(14, 6) NOT NULL DEFAULT 0,
    withdrawn_usd         NUMERIC(14, 6) NOT NULL DEFAULT 0,
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Payout Requests (Withdrawals)
CREATE TABLE IF NOT EXISTS t2m_payout_requests (
    id             VARCHAR(32) PRIMARY KEY,
    user_id        VARCHAR(32) NOT NULL REFERENCES t2m_users(id),
    wallet_id      VARCHAR(32) REFERENCES t2m_user_wallets(id),
    network        VARCHAR(32) NOT NULL,
    address        VARCHAR(256) NOT NULL,
    amount_usd     NUMERIC(14, 6) NOT NULL,
    fee_usd        NUMERIC(14, 6) NOT NULL DEFAULT 0,
    net_amount_usd NUMERIC(14, 6) NOT NULL,
    crypto_amount  VARCHAR(64) NOT NULL DEFAULT '',
    tx_hash        VARCHAR(256) NOT NULL DEFAULT '',
    status         VARCHAR(20) NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'processing', 'completed', 'rejected'
    reject_reason  TEXT NOT NULL DEFAULT '',
    processed_at   TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS t2m_payout_requests_user_idx ON t2m_payout_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS t2m_payout_requests_status_idx ON t2m_payout_requests (status);

-- 8. Payout Ledger (Financial audit trail)
CREATE TABLE IF NOT EXISTS t2m_payout_ledger (
    id                 VARCHAR(32) PRIMARY KEY,
    user_id            VARCHAR(32) NOT NULL REFERENCES t2m_users(id),
    type               VARCHAR(32) NOT NULL, -- 'earning', 'payout_freeze', 'payout_success', 'payout_reject_unfreeze', 'adjustment'
    amount_usd         NUMERIC(14, 6) NOT NULL,
    balance_before_usd NUMERIC(14, 6) NOT NULL,
    balance_after_usd  NUMERIC(14, 6) NOT NULL,
    reference_id       VARCHAR(64) NOT NULL DEFAULT '',
    note               TEXT NOT NULL DEFAULT '',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS t2m_payout_ledger_user_idx ON t2m_payout_ledger (user_id, created_at DESC);

-- Seed Initial Model Pricing Rules (Contributor USD rewards per 1M tokens)
INSERT INTO t2m_pricing_rules (id, provider, model, display_name, prompt_rate_per_1m_usd, completion_rate_per_1m_usd)
VALUES
    ('pr_gpt4o', 'openai', 'gpt-4o', 'GPT-4o (Omni)', 2.00, 8.00),
    ('pr_gpt4o_mini', 'openai', 'gpt-4o-mini', 'GPT-4o Mini', 0.12, 0.48),
    ('pr_o1', 'openai', 'o1', 'OpenAI o1', 12.00, 48.00),
    ('pr_o3_mini', 'openai', 'o3-mini', 'OpenAI o3-mini', 0.90, 3.60),
    ('pr_claude35_sonnet', 'anthropic', 'claude-3-5-sonnet-20241022', 'Claude 3.5 Sonnet', 2.40, 12.00),
    ('pr_claude35_haiku', 'anthropic', 'claude-3-5-haiku-20241022', 'Claude 3.5 Haiku', 0.80, 4.00),
    ('pr_deepseek_chat', 'deepseek', 'deepseek-chat', 'DeepSeek V3', 0.10, 0.20),
    ('pr_deepseek_reasoner', 'deepseek', 'deepseek-reasoner', 'DeepSeek R1', 0.40, 1.80),
    ('pr_gemini_flash', 'gemini', 'gemini-2.0-flash', 'Gemini 2.0 Flash', 0.08, 0.32),
    ('pr_gemini_pro', 'gemini', 'gemini-1.5-pro', 'Gemini 1.5 Pro', 1.00, 4.00)
ON CONFLICT (provider, model) DO UPDATE SET
    display_name = EXCLUDED.display_name,
    prompt_rate_per_1m_usd = EXCLUDED.prompt_rate_per_1m_usd,
    completion_rate_per_1m_usd = EXCLUDED.completion_rate_per_1m_usd,
    updated_at = NOW();
