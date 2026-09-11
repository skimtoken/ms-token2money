import React, { useEffect, useState } from 'react';
import { api, PricingRule } from '../services/api';
import { Coins, Calculator, Zap, CheckCircle, RefreshCw } from 'lucide-react';

export const Pricing: React.FC = () => {
  const [rules, setRules] = useState<PricingRule[]>([]);
  const [loading, setLoading] = useState(true);

  // Profit Calculator State
  const [selectedModel, setSelectedModel] = useState('gpt-4o');
  const [monthlyTokensMillions, setMonthlyTokensMillions] = useState(50);

  const loadRules = async () => {
    setLoading(true);
    try {
      const res = await api.getPricingRules();
      if (res.ok) setRules(res.rules);
    } catch (err) {
      console.error('Failed to load pricing:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRules();
  }, []);

  const activeRule = rules.find((r) => r.model === selectedModel) || rules[0];
  const promptRate = activeRule ? Number(activeRule.prompt_rate_per_1m_usd) : 2.0;
  const completionRate = activeRule ? Number(activeRule.completion_rate_per_1m_usd) : 8.0;

  // Assuming 40% prompt, 60% completion blend
  const blendedRate = promptRate * 0.4 + completionRate * 0.6;
  const estimatedMonthlyUsd = monthlyTokensMillions * blendedRate;

  return (
    <div className="space-y-8 p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">Contributor Reward Rates</h1>
          <p className="text-xs text-slate-400 mt-1">
            Standard compensation paid directly to key contributors per 1,000,000 processed tokens.
          </p>
        </div>

        <button
          onClick={loadRules}
          className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Rates
        </button>
      </div>

      {/* Yield Calculator */}
      <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-[#0c1b18] via-[#0d1624] to-[#090e17] p-6 shadow-2xl">
        <div className="flex items-center gap-2 font-bold text-emerald-400 text-sm mb-4">
          <Calculator className="h-5 w-5" /> Contributor Earnings Estimator
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Select Model</label>
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
            >
              {rules.map((r) => (
                <option key={r.id} value={r.model}>
                  {r.display_name || r.model} ({r.provider})
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex justify-between items-center text-xs font-semibold text-slate-300 mb-1.5">
              <span>Estimated Monthly Token Volume:</span>
              <span className="font-mono text-emerald-400 font-bold">{monthlyTokensMillions}M Tokens</span>
            </div>
            <input
              type="range"
              min="1"
              max="500"
              value={monthlyTokensMillions}
              onChange={(e) => setMonthlyTokensMillions(Number(e.target.value))}
              className="w-full accent-emerald-500 cursor-pointer mt-2"
            />
            <div className="flex justify-between text-[10px] text-slate-500 mt-1 font-mono">
              <span>1M</span>
              <span>100M</span>
              <span>250M</span>
              <span>500M</span>
            </div>
          </div>

          <div className="flex flex-col justify-center rounded-2xl border border-emerald-500/40 bg-emerald-950/40 p-4 text-center">
            <span className="text-xs font-semibold text-emerald-300">Estimated Monthly Revenue</span>
            <span className="mt-1 font-mono text-3xl font-black text-emerald-400">
              $${estimatedMonthlyUsd.toFixed(2)} USD
            </span>
            <span className="text-[10px] text-slate-400 mt-1">Paid 1:1 in USDT/USDC to your wallet</span>
          </div>
        </div>
      </div>

      {/* Pricing Rules Table */}
      <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/60 shadow-xl backdrop-blur-md">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/50 font-semibold uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-3.5 px-4">Provider</th>
                <th className="py-3.5 px-4">Model Name</th>
                <th className="py-3.5 px-4">Prompt Reward (/1M tokens)</th>
                <th className="py-3.5 px-4">Completion Reward (/1M tokens)</th>
                <th className="py-3.5 px-4">Avg Contributor Revenue</th>
                <th className="py-3.5 px-4 text-right">Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {rules.map((r) => {
                const pRate = Number(r.prompt_rate_per_1m_usd);
                const cRate = Number(r.completion_rate_per_1m_usd);
                const avg = (pRate * 0.4 + cRate * 0.6).toFixed(2);
                return (
                  <tr key={r.id} className="transition hover:bg-slate-850/50">
                    <td className="py-3.5 px-4 font-bold uppercase text-emerald-400">
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px]">
                        {r.provider}
                      </span>
                    </td>

                    <td className="py-3.5 px-4 font-bold text-white">
                      <div>{r.display_name || r.model}</div>
                      <div className="font-mono text-[10px] text-slate-400">{r.model}</div>
                    </td>

                    <td className="py-3.5 px-4 font-mono text-slate-200">
                      $${pRate.toFixed(2)} USD
                    </td>

                    <td className="py-3.5 px-4 font-mono text-slate-200">
                      $${cRate.toFixed(2)} USD
                    </td>

                    <td className="py-3.5 px-4 font-mono font-bold text-emerald-400">
                      ~$${avg} / 1M
                    </td>

                    <td className="py-3.5 px-4 text-right">
                      <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400 border border-emerald-500/20">
                        Instant USD
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
