// Token2Money Type Definitions

export interface Env {
  DB: string | Record<string, unknown>;
  DB_CACHE?: string | Record<string, unknown>;
  JWT_SECRET?: string;
  GATEWAY_API_KEY?: string;
  CORS_ALLOWED_ORIGINS?: string;
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
}

export interface User {
  id: string;
  email: string;
  password_hash?: string;
  salt?: string;
  nickname: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended' | 'unverified';
  created_at: string;
  updated_at: string;
}

export interface UserWallet {
  id: string;
  user_id: string;
  network: string; // 'USDT-TRC20', 'USDT-ERC20', 'USDC-ERC20', 'USDT-POLYGON', 'SOL', 'BTC', etc.
  address: string;
  memo: string;
  label: string;
  is_primary: boolean;
  status: 'active' | 'inactive';
  created_at: string;
  updated_at: string;
}

export interface ProviderKey {
  id: string;
  user_id: string;
  provider: 'openai' | 'anthropic' | 'deepseek' | 'gemini' | 'openrouter' | 'groq' | 'custom';
  key_name: string;
  api_key?: string;
  key_mask: string;
  base_url: string;
  models_supported: string[];
  weight: number;
  status: 'active' | 'paused' | 'exhausted' | 'invalid' | 'rate_limited';
  balance_checked_at?: string | null;
  quota_limit_usd: number;
  quota_used_usd: number;
  last_used_at?: string | null;
  last_error: string;
  total_requests: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  total_earned_usd: number;
  created_at: string;
  updated_at: string;
}

export interface PricingRule {
  id: string;
  provider: string;
  model: string;
  display_name: string;
  prompt_rate_per_1m_usd: number;
  completion_rate_per_1m_usd: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface UsageLog {
  id: string;
  user_id: string;
  key_id: string;
  provider: string;
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  earned_usd: number;
  status_code: number;
  latency_ms: number;
  request_time: string;
}

export interface UserBalance {
  user_id: string;
  total_earned_usd: number;
  available_balance_usd: number;
  frozen_balance_usd: number;
  withdrawn_usd: number;
  updated_at: string;
}

export interface PayoutRequest {
  id: string;
  user_id: string;
  wallet_id?: string;
  network: string;
  address: string;
  amount_usd: number;
  fee_usd: number;
  net_amount_usd: number;
  crypto_amount: string;
  tx_hash: string;
  status: 'pending' | 'approved' | 'processing' | 'completed' | 'rejected';
  reject_reason: string;
  idempotency_key?: string | null;
  processed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PayoutLedger {
  id: string;
  user_id: string;
  type: 'earning' | 'payout_freeze' | 'payout_success' | 'payout_reject_unfreeze' | 'adjustment';
  amount_usd: number;
  balance_before_usd: number;
  balance_after_usd: number;
  reference_id: string;
  note: string;
  created_at: string;
}

export interface AuthClaims {
  sub: string; // user_id
  email: string;
  role: string;
  exp: number;
  iat: number;
}
