import React, { useEffect, useState } from 'react';
import { api, UserWallet } from '../services/api';
import { Modal } from '../components/Modal';
import { 
  Wallet, 
  Plus, 
  CheckCircle2, 
  Trash2, 
  ShieldCheck, 
  Star, 
  RefreshCw, 
  AlertCircle,
  Coins
} from 'lucide-react';

export const Wallets: React.FC = () => {
  const [wallets, setWallets] = useState<UserWallet[]>([]);
  const [networks, setNetworks] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAddOpen, setIsAddOpen] = useState(false);

  // Form State
  const [network, setNetwork] = useState('USDT-TRC20');
  const [address, setAddress] = useState('');
  const [memo, setMemo] = useState('');
  const [label, setLabel] = useState('');
  const [isPrimary, setIsPrimary] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const loadWallets = async () => {
    setLoading(true);
    try {
      const res = await api.getWallets();
      if (res.ok) {
        setWallets(res.wallets);
        setNetworks(res.supported_networks);
      }
    } catch (err) {
      console.error('Failed to load wallets:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWallets();
  }, []);

  const handleAddWallet = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!address) {
      setFormError('Wallet address is required');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.addWallet({
        network,
        address,
        memo,
        label,
        is_primary: isPrimary,
      });
      if (res.ok) {
        setIsAddOpen(false);
        setAddress('');
        setMemo('');
        setLabel('');
        await loadWallets();
      }
    } catch (err: any) {
      setFormError(err.message || 'Failed to add wallet');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetPrimary = async (id: string) => {
    try {
      await api.setPrimaryWallet(id);
      await loadWallets();
    } catch (err) {
      console.error('Failed to set primary wallet:', err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to remove this payout wallet?')) return;
    try {
      await api.deleteWallet(id);
      await loadWallets();
    } catch (err: any) {
      alert(err.message || 'Failed to delete wallet');
    }
  };

  return (
    <div className="space-y-6 p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">Crypto Payout Wallets</h1>
          <p className="text-xs text-slate-400 mt-1">
            Register your cryptocurrency wallet addresses for automated or on-demand USD withdrawals.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={loadWallets}
            className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => setIsAddOpen(true)}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:opacity-95 transition shadow-lg shadow-emerald-500/20"
          >
            <Plus className="h-4 w-4" />
            Add Wallet
          </button>
        </div>
      </div>

      {/* Network Tips */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-950/20 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 mb-1">
            <Coins className="h-4 w-4" /> USDT (TRC20 / Polygon)
          </div>
          <p className="text-[11px] text-slate-400">
            Recommended for lowest network fees ($0.20 - $0.50) and fast 30-second blockchain settlement.
          </p>
        </div>

        <div className="rounded-2xl border border-blue-500/20 bg-blue-950/20 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-blue-400 mb-1">
            <ShieldCheck className="h-4 w-4" /> Direct Exchange Deposits
          </div>
          <p className="text-[11px] text-slate-400">
            You can directly bind your Binance, OKX, Bybit, or Coinbase deposit addresses (memo/tag supported).
          </p>
        </div>

        <div className="rounded-2xl border border-purple-500/20 bg-purple-950/20 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-purple-400 mb-1">
            <Wallet className="h-4 w-4" /> 1:1 USD Stablecoin Peg
          </div>
          <p className="text-[11px] text-slate-400">
            All API token output is calculated in USD and paid 1:1 in USDT/USDC directly to your registered wallet.
          </p>
        </div>
      </div>

      {/* Wallets List */}
      <div className="space-y-3">
        {wallets.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-slate-800 bg-slate-900/60 p-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-800/80 text-emerald-400 mb-3">
              <Wallet className="h-7 w-7" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">No Wallets Registered</h3>
            <p className="text-xs text-slate-400 max-w-md mb-6">
              Add a crypto wallet to receive your earnings. Supported networks: USDT TRC20, ERC20, USDC, Polygon, Solana, Bitcoin.
            </p>
            <button
              onClick={() => setIsAddOpen(true)}
              className="flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
            >
              <Plus className="h-4 w-4" /> Add Crypto Wallet
            </button>
          </div>
        ) : (
          wallets.map((w) => (
            <div
              key={w.id}
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border p-4 transition shadow-lg ${
                w.is_primary
                  ? 'border-emerald-500/40 bg-slate-900/80 shadow-emerald-500/5'
                  : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
              }`}
            >
              <div className="flex items-start sm:items-center gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 font-bold text-xs">
                  {w.network.split('-')[0]}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white">{w.label || w.network}</span>
                    <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                      {w.network}
                    </span>
                    {w.is_primary && (
                      <span className="flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                        <CheckCircle2 className="h-3 w-3" /> Primary Payout
                      </span>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-xs text-slate-300 break-all select-all">
                    {w.address}
                  </div>
                  {w.memo && (
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      Tag / Memo: <span className="font-mono text-slate-300">{w.memo}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                {!w.is_primary && (
                  <button
                    onClick={() => handleSetPrimary(w.id)}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition"
                  >
                    <Star className="h-3.5 w-3.5 text-amber-400" />
                    Set Primary
                  </button>
                )}
                <button
                  onClick={() => handleDelete(w.id)}
                  title="Delete Wallet"
                  className="rounded-xl border border-slate-800 bg-slate-900 p-2 text-slate-500 hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400 transition"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Add Wallet Modal */}
      <Modal isOpen={isAddOpen} onClose={() => setIsAddOpen(false)} title="Register Crypto Wallet">
        <form onSubmit={handleAddWallet} className="space-y-4">
          {formError && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Network / Coin</label>
            <select
              value={network}
              onChange={(e) => setNetwork(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
            >
              <option value="USDT-TRC20">USDT (TRC20 - TRON, Low Fee ~$0.50)</option>
              <option value="USDT-POLYGON">USDT (Polygon Network, Fee ~$0.20)</option>
              <option value="SOL">Solana (SOL / USDT-SPL, Fee ~$0.20)</option>
              <option value="USDT-ERC20">USDT (ERC20 - Ethereum, Fee ~$2.00)</option>
              <option value="USDC-ERC20">USDC (ERC20 - Ethereum, Fee ~$2.00)</option>
              <option value="TON">TON (The Open Network, Fee ~$0.30)</option>
              <option value="BTC">Bitcoin (BTC Network, Fee ~$3.00)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Wallet Address</label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value.trim())}
              placeholder="e.g. TXyz... (TRC20) or 0x... (ERC20)"
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Optional Tag / Memo (TON / Exchange)</label>
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value.trim())}
              placeholder="Leave empty if not required"
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Wallet Label (Optional)</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. My Binance TRC20"
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              id="isPrimary"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="h-4 w-4 rounded border-slate-800 bg-slate-900 text-emerald-500 accent-emerald-500"
            />
            <label htmlFor="isPrimary" className="text-xs text-slate-300">
              Set as primary payout destination
            </label>
          </div>

          <div className="pt-3 border-t border-slate-800">
            <button
              type="submit"
              disabled={submitting || !address}
              className="w-full rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 py-2.5 text-xs font-bold text-slate-950 hover:opacity-90 disabled:opacity-50 transition shadow-lg shadow-emerald-500/20"
            >
              {submitting ? 'Saving...' : 'Register Wallet'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
