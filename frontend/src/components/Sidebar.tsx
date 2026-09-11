import React from 'react';
import { 
  LayoutDashboard, 
  KeyRound, 
  Wallet, 
  TrendingUp, 
  CreditCard, 
  Coins, 
  FileCode2 
} from 'lucide-react';

interface SidebarProps {
  currentPage: string;
  onNavigate: (page: string) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentPage, onNavigate }) => {
  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'keys', label: 'Contributed Keys', icon: KeyRound, badge: 'Pool' },
    { id: 'wallets', label: 'Crypto Wallets', icon: Wallet },
    { id: 'earnings', label: 'Earnings & Logs', icon: TrendingUp },
    { id: 'payouts', label: 'Withdrawals', icon: CreditCard },
    { id: 'pricing', label: 'Reward Rates', icon: Coins },
    { id: 'docs', label: 'API Gateway Docs', icon: FileCode2 },
  ];

  return (
    <aside className="w-64 shrink-0 border-r border-slate-800/80 bg-[#090d16]/90 p-4 flex flex-col justify-between hidden md:flex min-h-[calc(100vh-4rem)]">
      <div className="space-y-1">
        <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Management
        </div>
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentPage === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                isActive
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-semibold shadow-sm shadow-emerald-500/10'
                  : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon className={`h-4 w-4 ${isActive ? 'text-emerald-400' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </div>
              {item.badge && (
                <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Contributor Yield Tip */}
      <div className="rounded-2xl border border-emerald-500/20 bg-gradient-to-b from-emerald-950/30 to-slate-900/50 p-4 text-xs text-slate-300">
        <div className="flex items-center gap-2 font-semibold text-emerald-400 mb-1">
          <span>💡 High Yield Tip</span>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          OpenAI official Tier 4/5 keys and Claude 3.5 Sonnet keys earn up to <span className="text-emerald-300 font-semibold">$12.00/1M tokens</span> with instant crypto settlement.
        </p>
      </div>
    </aside>
  );
};
