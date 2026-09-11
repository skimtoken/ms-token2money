// Frontend API Client for Token2Money

export interface User {
  id: string;
  email: string;
  nickname: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  created_at: string;
}

export interface UserBalance {
  total_earned_usd: number;
  available_balance_usd: number;
  frozen_balance_usd: number;
  withdrawn_usd: number;
}

export interface UserWallet {
  id: string;
  user_id: string;
  network: string;
  address: string;
  memo: string;
  label: string;
  is_primary: boolean;
  status: 'active' | 'inactive';
  created_at: string;
}

export interface ProviderKey {
  id: string;
  user_id: string;
  provider: 'openai' | 'anthropic' | 'deepseek' | 'gemini' | 'openrouter' | 'groq' | 'custom';
  key_name: string;
  key_mask: string;
  base_url: string;
  models_supported: string[];
  weight: number;
  status: 'active' | 'paused' | 'exhausted' | 'invalid' | 'rate_limited';
  balance_checked_at?: string | null;
  last_used_at?: string | null;
  last_error: string;
  total_requests: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  total_earned_usd: number;
  created_at: string;
}

export interface PricingRule {
  id: string;
  provider: string;
  model: string;
  display_name: string;
  prompt_rate_per_1m_usd: number;
  completion_rate_per_1m_usd: number;
  status: string;
}

export interface UsageLog {
  id: string;
  user_id: string;
  key_id: string;
  key_name?: string;
  key_mask?: string;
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
  processed_at?: string | null;
  created_at: string;
}

export interface PayoutLedger {
  id: string;
  user_id: string;
  type: string;
  amount_usd: number;
  balance_before_usd: number;
  balance_after_usd: number;
  reference_id: string;
  note: string;
  created_at: string;
}

export interface DashboardStats {
  balance: UserBalance;
  key_summary: {
    total_keys: number;
    active_keys: number;
    invalid_keys: number;
    total_requests: number;
    total_tokens: number;
  };
  recent_summary: {
    earned_24h: number;
    earned_7d: number;
    tokens_24h: number;
    requests_24h: number;
  };
  top_keys: ProviderKey[];
  model_distribution: Array<{
    model: string;
    provider: string;
    call_count: number;
    total_tokens: number;
    total_earned: number;
  }>;
}

const TOKEN_KEY = 't2m_jwt_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function removeStoredToken() {
  localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(endpoint, {
    ...options,
    headers,
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }

  return data as T;
}

export const api = {
  // Auth
  register: (body: { email: string; password: string; nickname?: string }) =>
    request<{ ok: boolean; token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    request<{ ok: boolean; token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getMe: () =>
    request<{
      ok: boolean;
      user: User;
      balance: UserBalance;
      wallets_count: number;
      keys_count: number;
      active_keys_count: number;
    }>('/api/auth/me'),

  logout: () =>
    request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  updateProfile: (body: { nickname?: string; currentPassword?: string; newPassword?: string }) =>
    request<{ ok: boolean }>('/api/auth/profile', { method: 'PUT', body: JSON.stringify(body) }),

  // Wallets
  getWallets: () =>
    request<{ ok: boolean; wallets: UserWallet[]; supported_networks: string[] }>('/api/wallets'),

  addWallet: (body: { network: string; address: string; memo?: string; label?: string; is_primary?: boolean }) =>
    request<{ ok: boolean; wallet: UserWallet }>('/api/wallets', { method: 'POST', body: JSON.stringify(body) }),

  setPrimaryWallet: (id: string) =>
    request<{ ok: boolean; wallet: UserWallet }>(`/api/wallets/${id}/set-primary`, { method: 'POST' }),

  deleteWallet: (id: string) =>
    request<{ ok: boolean; deleted_id: string }>(`/api/wallets/${id}`, { method: 'DELETE' }),

  // Provider Keys
  getKeys: () =>
    request<{
      ok: boolean;
      keys: ProviderKey[];
      supported_providers: Array<{ id: string; name: string; defaultModels: string[] }>;
    }>('/api/keys'),

  testKey: (body: { provider: string; api_key: string; base_url?: string }) =>
    request<{ ok: boolean; message: string; models?: string[]; latencyMs?: number }>('/api/keys/test', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  addKey: (body: {
    provider: string;
    api_key: string;
    key_name?: string;
    base_url?: string;
    models_supported?: string[];
    weight?: number;
    verify_now?: boolean;
  }) =>
    request<{ ok: boolean; key: ProviderKey; verified: boolean }>('/api/keys', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  toggleKey: (id: string) =>
    request<{ ok: boolean; key: { id: string; status: string } }>(`/api/keys/${id}/toggle`, { method: 'POST' }),

  updateKey: (id: string, body: { key_name?: string; weight?: number; base_url?: string; models_supported?: string[] }) =>
    request<{ ok: boolean; key: ProviderKey }>(`/api/keys/${id}`, { method: 'PUT', body: JSON.stringify(body) }),

  deleteKey: (id: string) =>
    request<{ ok: boolean; deleted_id: string }>(`/api/keys/${id}`, { method: 'DELETE' }),

  // Stats & Analytics
  getDashboardStats: () =>
    request<{ ok: boolean } & DashboardStats>('/api/stats/dashboard'),

  getUsageLogs: (page = 1, limit = 20) =>
    request<{
      ok: boolean;
      logs: UsageLog[];
      pagination: { page: number; limit: number; total: number; total_pages: number };
    }>(`/api/stats/usage-logs?page=${page}&limit=${limit}`),

  getChartSeries: (days = 14) =>
    request<{
      ok: boolean;
      days: number;
      series: Array<{ date: string; earned_usd: number; total_tokens: number; total_requests: number }>;
    }>(`/api/stats/chart?days=${days}`),

  // Payouts & Balance
  getBalance: () =>
    request<{
      ok: boolean;
      balance: UserBalance;
      min_payout_usd: number;
      network_fees: Record<string, number>;
    }>('/api/payouts/balance'),

  getPayoutRequests: () =>
    request<{ ok: boolean; requests: PayoutRequest[] }>('/api/payouts/requests'),

  requestPayout: (body: { amount_usd: number; wallet_id?: string }) =>
    request<{ ok: boolean; payout: PayoutRequest; message: string }>('/api/payouts/request', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getPayoutLedger: () =>
    request<{ ok: boolean; ledger: PayoutLedger[] }>('/api/payouts/ledger'),

  // Pricing
  getPricingRules: () =>
    request<{ ok: boolean; rules: PricingRule[] }>('/api/pricing'),
};
