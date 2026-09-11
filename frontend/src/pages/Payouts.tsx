import React, { useEffect, useState } from 'react';
import { api, UserBalance, PayoutRequest, UserWallet, PayoutLedger } from '../services/api';
import { Modal } from '../components/Modal';
import { 
  CreditCard, 
  DollarSign, 
  ArrowUpRight, 
  Clock, 
  CheckCircle2, 
  XCircle, 
  RefreshCw, 
  ExternalLink, 
  AlertCircle,
  ShieldAlert,
  Wallet
} from 'lucide-react';

interface PayoutsProps {
  onNavigate: (page: string) => void;
}

export const Payouts: React.FC<PayoutsProps> = ({ onNavigate }) => {
  const [balance, setBalance] = useState<UserBalance | null>(null);
  const [requests, setRequests] = useState<PayoutRequest[]>([]);
  const [wallets, setWallets] = useState<UserWallet[]>([]);
  const [ledger, setLedger] = useState<PayoutLedger[]>([]);
  const [minPayout, setMinPayout] = useState(5.0);
  const [networkFees, setNetworkFees] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  // Modal State
  const [isRequestOpen, setIsRequestOpen] = useState(false);
  const [amountUsd, setAmountUsd] = useState('');
  const [selectedWalletId, setSelectedWalletId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [balRes, reqRes, wltRes, ldgRes] = await Promise.all([
        api.getBalance(),
        api.getPayoutRequests(),
        api.getWallets(),
        api.getPayoutLedger(),
      ]);

      if (balRes.ok) {
        setBalance(balRes.balance);
        setMinPayout(balRes.min_payout_usd);
        setNetworkFees(balRes.network_fees);
      }
      if (reqRes.ok) setRequests(reqRes.requests);
      if (wltRes.ok) {
        setWallets(wltRes.wallets);
        const primary = wltRes.wallets.find((w) => w.is_primary);
        if (primary) setSelectedWalletId(primary.id);
        else if (wltRes.wallets.length > 0) setSelectedWalletId(wltRes.wallets[0].id);
      }
      if (ldgRes.ok) setLedger(ldgRes.ledger);
    } catch (err) {
      console.error('Failed to load payout data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const selectedWallet = wallets.find((w) => w.id === selectedWalletId);
  const fee = selectedWallet ? networkFees[selectedWallet.network] || 0.5 : 0.5;
  const numAmount = parseFloat(amountUsd) || 0;
  const netAmount = Math.max(0, numAmount - fee);

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (numAmount < minPayout) {
      setFormError(`Minimum withdrawal amount is $${minPayout.toFixed(2)} USD`);
      return;
    }
    if (numAmount > Number(balance?.available_balance_usd || 0)) {
      setFormError('Requested amount exceeds available balance');
      return;
    }
    if (!selectedWalletId) {
      setFormError('Please select a payout wallet');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.requestPayout({
        amount_usd: numAmount,
        wallet_id: selectedWalletId,
      });
      if (res.ok) {
        setIsRequestOpen(false);
        setAmountUsd('');
        await loadData();
      }
    } catch (err: any) {
      setFormError(err.message || 'Withdrawal request failed');
    } finally {
      setSubmitting(false);
    }
  };

  const getExplorerLink = (network: string, txHash: string) => {
    if (!txHash) return null;
    if (network.includes('TRC20')) return `https://tronscan.org/#/transaction/${txHash}`;
    if (network.includes('ERC20')) return `https://etherscan.io/tx/${txHash}`;
    if (network.includes('POLYGON')) return `https://polygonscan.com/tx/${txHash}`;
    if (network.includes('SOL')) return `https://solscan.io/tx/${txHash}`;
    return null;
  };

  return (
    <div className="space-y-8 p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">Withdrawals & Payouts</h1>
          <p className="text-xs text-slate-400 mt-1">
            Convert your API key token contributions into cryptocurrency transferred directly to your wallet.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={loadData}
            className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white transition"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={() => {
              if (wallets.length === 0) {
                alert('Please add a crypto wallet first.');
                onNavigate('wallets');
                return;
              }
              setIsRequestOpen(true);
            }}
            disabled={Number(balance?.available_balance_usd || 0) < minPayout}
            className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:opacity-95 disabled:opacity-50 transition shadow-lg shadow-emerald-500/20"
          >
            <ArrowUpRight className="h-4 w-4" />
            Request Payout
          </button>
        </div>
      </div>

      {/* Balances Overview Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-5 shadow-lg">
          <div className="text-xs font-semibold uppercase text-emerald-400">Available Balance</div>
          <div className="mt-2 font-mono text-2xl font-black text-emerald-400">
            $${Number(balance?.available_balance_usd || 0).toFixed(4)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Ready for instant payout</div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-lg">
          <div className="text-xs font-semibold uppercase text-slate-400">Pending / Processing</div>
          <div className="mt-2 font-mono text-2xl font-black text-amber-400">
            $${Number(balance?.frozen_balance_usd || 0).toFixed(4)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">In withdrawal transit</div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-lg">
          <div className="text-xs font-semibold uppercase text-slate-400">Total Paid Out</div>
          <div className="mt-2 font-mono text-2xl font-black text-white">
            $${Number(balance?.withdrawn_usd || 0).toFixed(4)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">Completed on-chain</div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-lg">
          <div className="text-xs font-semibold uppercase text-slate-400">Lifetime Generated</div>
          <div className="mt-2 font-mono text-2xl font-black text-teal-400">
            $${Number(balance?.total_earned_usd || 0).toFixed(4)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">100% Contributor share</div>
        </div>
      </div>

      {/* Payout Requests History */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-white tracking-tight">Withdrawal Requests History</h2>
        
        <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/60 shadow-xl backdrop-blur-md">
          {requests.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-400">
              No withdrawal requests recorded yet. Once your available balance reaches $${minPayout.toFixed(2)}, click Request Payout above.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-950/50 font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-3.5 px-4">Date</th>
                    <th className="py-3.5 px-4">Amount (USD)</th>
                    <th className="py-3.5 px-4">Network Fee</th>
                    <th className="py-3.5 px-4">Net Crypto Receive</th>
                    <th className="py-3.5 px-4">Destination Wallet</th>
                    <th className="py-3.5 px-4">Status</th>
                    <th className="py-3.5 px-4 text-right">Blockchain Tx</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {requests.map((r) => {
                    const explorer = getExplorerLink(r.network, r.tx_hash);
                    return (
                      <tr key={r.id} className="transition hover:bg-slate-850/50">
                        <td className="py-3.5 px-4 font-mono text-slate-400 whitespace-nowrap">
                          {new Date(r.created_at).toLocaleString()}
                        </td>

                        <td className="py-3.5 px-4 font-mono font-bold text-white">
                          $${Number(r.amount_usd).toFixed(2)}
                        </td>

                        <td className="py-3.5 px-4 font-mono text-slate-400">
                          $${Number(r.fee_usd).toFixed(2)}
                        </td>

                        <td className="py-3.5 px-4 font-mono font-extrabold text-emerald-400">
                          {r.crypto_amount || `${Number(r.net_amount_usd).toFixed(2)} USDT`}
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-mono text-slate-300 truncate max-w-xs">{r.address}</div>
                          <div className="text-[10px] text-slate-500 uppercase">{r.network}</div>
                        </td>

                        <td className="py-3.5 px-4">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            r.status === 'completed'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                              : r.status === 'pending' || r.status === 'processing'
                              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                              : 'bg-red-500/10 text-red-400 border border-red-500/20'
                          }`}>
                            {r.status === 'completed' ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : r.status === 'rejected' ? (
                              <XCircle className="h-3 w-3" />
                            ) : (
                              <Clock className="h-3 w-3 animate-spin" />
                            )}
                            <span className="capitalize">{r.status}</span>
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          {r.tx_hash ? (
                            explorer ? (
                              <a
                                href={explorer}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400 hover:underline"
                              >
                                {r.tx_hash.slice(0, 8)}... <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="font-mono text-[11px] text-slate-400">{r.tx_hash.slice(0, 8)}...</span>
                            )
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Financial Ledger Audit Trail */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-white tracking-tight">Financial Ledger Audit Trail</h2>
        
        <div className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900/60 shadow-xl backdrop-blur-md">
          {ledger.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">No ledger transactions yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-950/50 font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">Transaction Type</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Before / After Balance</th>
                    <th className="py-3 px-4">Reference Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {ledger.map((l) => (
                    <tr key={l.id} className="transition hover:bg-slate-850/50">
                      <td className="py-2.5 px-4 text-slate-400 whitespace-nowrap">
                        {new Date(l.created_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4">
                        <span className={`rounded px-1.5 py-0.5 text-[10px] uppercase font-bold ${
                          l.type === 'earning' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-blue-500/10 text-blue-400'
                        }`}>
                          {l.type}
                        </span>
                      </td>
                      <td className={`py-2.5 px-4 font-bold ${Number(l.amount_usd) >= 0 ? 'text-emerald-400' : 'text-amber-400'}`}>
                        {Number(l.amount_usd) >= 0 ? '+' : ''}$${Number(l.amount_usd).toFixed(4)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-400">
                        $${Number(l.balance_before_usd).toFixed(2)} → $${Number(l.balance_after_usd).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-4 text-slate-300 truncate max-w-sm">
                        {l.note || l.reference_id}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Payout Request Modal */}
      <Modal isOpen={isRequestOpen} onClose={() => setIsRequestOpen(false)} title="Submit Withdrawal Request">
        <form onSubmit={handleRequestSubmit} className="space-y-4">
          {formError && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1.5">Select Destination Wallet</label>
            <select
              value={selectedWalletId}
              onChange={(e) => setSelectedWalletId(e.target.value)}
              className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white focus:border-emerald-500 focus:outline-none"
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label} ({w.network}) - {w.address.slice(0, 10)}...{w.address.slice(-6)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex justify-between items-center text-xs font-semibold text-slate-300 mb-1.5">
              <span>Withdrawal Amount (USD)</span>
              <span className="text-slate-400">
                Available: <span className="text-emerald-400 font-mono">$${Number(balance?.available_balance_usd || 0).toFixed(4)}</span>
              </span>
            </div>
            <div className="relative">
              <span className="absolute left-3.5 top-2.5 text-sm font-bold text-slate-500">$</span>
              <input
                type="number"
                step="0.01"
                min={minPayout}
                max={Number(balance?.available_balance_usd || 0)}
                required
                value={amountUsd}
                onChange={(e) => setAmountUsd(e.target.value)}
                placeholder={`Min $${minPayout.toFixed(2)}`}
                className="w-full rounded-xl border border-slate-800 bg-slate-900 pl-8 pr-16 py-2.5 font-mono text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setAmountUsd(Number(balance?.available_balance_usd || 0).toFixed(2))}
                className="absolute right-2.5 top-2 rounded-lg bg-slate-800 px-2 py-1 text-[10px] font-bold text-emerald-400 hover:bg-slate-700 transition"
              >
                MAX
              </button>
            </div>
          </div>

          {/* Breakdown calculation */}
          <div className="rounded-2xl border border-slate-800 bg-slate-850 p-4 space-y-2 text-xs">
            <div className="flex justify-between text-slate-400">
              <span>Withdrawal Amount:</span>
              <span className="font-mono text-white">$${numAmount.toFixed(2)} USD</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Network Gas / Processing Fee:</span>
              <span className="font-mono text-amber-400">-$${fee.toFixed(2)} USD</span>
            </div>
            <div className="border-t border-slate-800 pt-2 flex justify-between font-bold text-emerald-400">
              <span>You Will Receive:</span>
              <span className="font-mono text-sm">{netAmount.toFixed(2)} {selectedWallet?.network.split('-')[0] || 'USDT'}</span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800">
            <button
              type="submit"
              disabled={submitting || numAmount < minPayout || numAmount > Number(balance?.available_balance_usd || 0)}
              className="w-full rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 py-3 text-xs font-bold text-slate-950 hover:opacity-90 disabled:opacity-50 transition shadow-lg shadow-emerald-500/20"
            >
              {submitting ? 'Submitting Withdrawal...' : 'Confirm & Request Payout'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
