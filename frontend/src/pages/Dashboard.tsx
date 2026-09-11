import React, { useEffect, useState } from 'react';
import { api, DashboardStats } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { StatCard } from '../components/StatCard';
import { 
  DollarSign, 
  KeyRound, 
  Activity, 
  Zap, 
  TrendingUp, 
  ArrowUpRight, 
  Plus, 
  ShieldCheck, 
  RefreshCw 
} from 'lucide-react';

interface DashboardProps {
  onNavigate: (page: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [chartData, setChartData] = useState<Array<{ date: string; earned_usd: number; total_tokens: number }>>([]);
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const [dashRes, chartRes] = await Promise.all([
        api.getDashboardStats(),
        api.getChartSeries(14),
      ]);
      if (dashRes.ok) setStats(dashRes);
      if (chartRes.ok) setChartData(chartRes.series);
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const availableUsd = Number(stats?.balance?.available_balance_usd || 0);
  const totalEarnedUsd = Number(stats?.balance?.total_earned_usd || 0);
  const withdrawnUsd = Number(stats?.balance?.withdrawn_usd || 0);
  const activeKeys = stats?.key_summary?.active_keys || 0;
  const totalKeys = stats?.key_summary?.total_keys || 0;
  const earned24h = Number(stats?.recent_summary?.earned_24h || 0);
  const tokens24h = stats?.recent_summary?.tokens_24h || 0;

  const maxBar = Math.max(...chartData.map((c) => Number(c.earned_usd)), 0.01);

  return (
    <div className="space-y-8 p-6 max-w-7xl mx-auto">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-slate-800 bg-gradient-to-r from-[#0d1627] via-[#0b121e] to-[#071d18] p-6 shadow-xl md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1">
            <ShieldCheck className="h-4 w-4" /> Real-time Account Overview
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Welcome back, {user?.nickname || user?.email}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Your contributed AI keys are actively routing requests and accruing crypto USD rewards.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={loadData}
            title="Refresh statistics"
            className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => onNavigate('keys')}
            className="flex items-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2.5 text-xs font-semibold text-white transition shadow"
          >
            <Plus className="h-4 w-4 text-emerald-400" />
            Contribute Key
          </button>
          <button
            onClick={() => onNavigate('payouts')}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:opacity-95 transition shadow-lg shadow-emerald-500/20"
          >
            <ArrowUpRight className="h-4 w-4" />
            Withdraw Funds
          </button>
        </div>
      </div>

      {/* Metric Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Available Balance"
          value={`$${availableUsd.toFixed(4)}`}
          subtitle={`Withdrawn: $${withdrawnUsd.toFixed(2)}`}
          icon={DollarSign}
          badge="Ready to Payout"
          badgeColor="emerald"
        />
        <StatCard
          title="Total Lifetime Earned"
          value={`$${totalEarnedUsd.toFixed(4)}`}
          subtitle={`Lifetime payout rate: 100%`}
          icon={TrendingUp}
          badge="Cumulative"
          badgeColor="blue"
        />
        <StatCard
          title="Active Pool Keys"
          value={`${activeKeys} / ${totalKeys}`}
          subtitle={`${totalKeys - activeKeys} paused or invalid`}
          icon={KeyRound}
          badge="In Pool"
          badgeColor={activeKeys > 0 ? "emerald" : "amber"}
        />
        <StatCard
          title="24h Yield & Tokens"
          value={`+$${earned24h.toFixed(4)}`}
          subtitle={`${(tokens24h / 1000).toFixed(1)}k tokens (24h)`}
          icon={Activity}
          badge="24h Output"
          badgeColor="purple"
        />
      </div>

      {/* Chart & Quick Actions Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Earnings Chart (14 Days) */}
        <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md lg:col-span-2 shadow-lg">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-base font-bold text-white tracking-tight">14-Day Output & Revenue Chart</h2>
              <p className="text-xs text-slate-400">Daily USD earned from pooled key invocations</p>
            </div>
            <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-400 border border-emerald-500/20">
              USD Settlement
            </span>
          </div>

          {chartData.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center text-center text-xs text-slate-500">
              <Zap className="h-8 w-8 text-slate-600 mb-2" />
              <span>No calls recorded yet. Add your OpenAI/Claude key to start receiving pool traffic!</span>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex h-44 items-end gap-2 border-b border-slate-800 pb-2">
                {chartData.map((d, i) => {
                  const val = Number(d.earned_usd);
                  const heightPct = Math.max(8, Math.min(100, Math.round((val / maxBar) * 100)));
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1 group relative">
                      {/* Tooltip */}
                      <div className="absolute -top-10 opacity-0 group-hover:opacity-100 transition bg-slate-950 text-white text-[10px] font-mono px-2 py-1 rounded-md border border-slate-700 pointer-events-none z-10 whitespace-nowrap">
                        {d.date}: $${val.toFixed(4)} ({d.total_tokens} tokens)
                      </div>
                      <div 
                        className="w-full rounded-t-lg bg-gradient-to-t from-emerald-600 to-teal-400 group-hover:from-emerald-500 group-hover:to-teal-300 transition"
                        style={{ height: `${heightPct}%` }}
                      ></div>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                <span>{chartData[0]?.date}</span>
                <span>{chartData[Math.floor(chartData.length / 2)]?.date}</span>
                <span>{chartData[chartData.length - 1]?.date}</span>
              </div>
            </div>
          )}
        </div>

        {/* Getting Started Guide */}
        <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md flex flex-col justify-between shadow-lg">
          <div>
            <h2 className="text-base font-bold text-white tracking-tight mb-1">Monetization Workflow</h2>
            <p className="text-xs text-slate-400 mb-4">Three simple steps to generate crypto revenue:</p>

            <div className="space-y-3.5">
              <div 
                onClick={() => onNavigate('wallets')}
                className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-800 bg-slate-850 p-3.5 transition hover:border-slate-700 hover:bg-slate-800"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-500/10 text-blue-400 font-bold text-xs">
                  1
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Register Crypto Wallet</div>
                  <div className="text-[11px] text-slate-400">Bind USDT TRC20, ERC20, Polygon, or SOL address for instant payouts.</div>
                </div>
              </div>

              <div 
                onClick={() => onNavigate('keys')}
                className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-800 bg-slate-850 p-3.5 transition hover:border-slate-700 hover:bg-slate-850"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 font-bold text-xs">
                  2
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Contribute Official API Keys</div>
                  <div className="text-[11px] text-slate-400">Add OpenAI, Claude, DeepSeek, or Gemini keys into the shared pool.</div>
                </div>
              </div>

              <div 
                onClick={() => onNavigate('payouts')}
                className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-800 bg-slate-850 p-3.5 transition hover:border-slate-700 hover:bg-slate-850"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-purple-500/10 text-purple-400 font-bold text-xs">
                  3
                </div>
                <div>
                  <div className="text-xs font-bold text-white">Earn USD & Withdraw Crypto</div>
                  <div className="text-[11px] text-slate-400">Each API invocation is counted in real-time and paid directly in USD.</div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-800 flex justify-between items-center text-xs text-slate-400">
            <span>Pool Gateway:</span>
            <span className="font-mono text-emerald-400 font-semibold">https://token2money.com/v1</span>
          </div>
        </div>
      </div>

      {/* Top Performing Keys & Model Distribution */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Top Keys */}
        <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-white tracking-tight">Top Performing Contributed Keys</h2>
            <button 
              onClick={() => onNavigate('keys')}
              className="text-xs font-semibold text-emerald-400 hover:underline"
            >
              View All ({totalKeys})
            </button>
          </div>

          {(!stats?.top_keys || stats.top_keys.length === 0) ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No keys contributed yet.{' '}
              <button onClick={() => onNavigate('keys')} className="text-emerald-400 font-semibold underline">
                Add your first key
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats.top_keys.map((k) => (
                <div
                  key={k.id}
                  className="flex items-center justify-between rounded-2xl border border-slate-800/80 bg-slate-850 p-3.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 font-bold text-xs uppercase">
                      {k.provider.slice(0, 3)}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-2">
                        {k.key_name || 'API Key'}
                        <span className="font-mono text-[10px] text-slate-400">({k.key_mask})</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {k.total_requests} requests · {(k.total_tokens / 1000).toFixed(1)}k tokens
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="font-mono text-xs font-extrabold text-emerald-400">
                      +$${Number(k.total_earned_usd).toFixed(4)}
                    </div>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      k.status === 'active' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'
                    }`}>
                      {k.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Model Revenue Distribution */}
        <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md shadow-lg">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-white tracking-tight">Model Demand & Output Breakdown</h2>
            <button 
              onClick={() => onNavigate('pricing')}
              className="text-xs font-semibold text-emerald-400 hover:underline"
            >
              View Rates
            </button>
          </div>

          {(!stats?.model_distribution || stats.model_distribution.length === 0) ? (
            <div className="py-8 text-center text-xs text-slate-500">
              Usage breakdown will appear once your keys handle incoming traffic.
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats.model_distribution.map((m, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between rounded-2xl border border-slate-800/80 bg-slate-850 p-3.5"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-800 text-slate-300 font-mono text-xs font-bold">
                      #{idx + 1}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">{m.model}</div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {m.call_count} calls · {(m.total_tokens / 1000).toFixed(1)}k tokens
                      </div>
                    </div>
                  </div>

                  <div className="font-mono text-xs font-bold text-emerald-400">
                    +$${Number(m.total_earned).toFixed(4)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
