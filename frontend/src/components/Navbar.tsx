import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import { Wallet, DollarSign, LogOut, User as UserIcon, Zap, ArrowUpRight } from 'lucide-react';

interface NavbarProps {
  onNavigate: (page: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ onNavigate }) => {
  const { user, balance, logout } = useAuth();

  return (
    <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-slate-800/80 bg-[#0c121e]/80 px-6 backdrop-blur-md">
      <div className="flex items-center gap-3">
        <div 
          onClick={() => onNavigate('dashboard')}
          className="flex cursor-pointer items-center gap-2.5 font-bold tracking-tight text-white transition hover:opacity-90"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950 shadow-lg shadow-emerald-500/20">
            <Zap className="h-5 w-5 fill-slate-950 stroke-none" />
          </div>
          <div className="flex flex-col">
            <span className="text-lg font-extrabold bg-gradient-to-r from-white via-slate-100 to-slate-400 bg-clip-text text-transparent">
              Token2Money
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
              AI Key Pool Monetization
            </span>
          </div>
        </div>

        <div className="hidden items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400 md:flex">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
          Pool Active: 10+ Models Online
        </div>
      </div>

      <div className="flex items-center gap-4">
        {user && (
          <>
            {/* Quick Balance Pill */}
            <div 
              onClick={() => onNavigate('payouts')}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-1.5 shadow-inner transition hover:border-emerald-500/40 hover:bg-slate-850"
            >
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
                <span>Available:</span>
              </div>
              <span className="font-mono text-sm font-bold text-emerald-400">
                $${Number(balance?.available_balance_usd || 0).toFixed(4)}
              </span>
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigate('payouts');
                }}
                className="flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500 hover:text-slate-950 transition"
              >
                Withdraw <ArrowUpRight className="h-3 w-3" />
              </button>
            </div>

            {/* User Profile / Logout */}
            <div className="flex items-center gap-2 border-l border-slate-800 pl-4">
              <div className="hidden text-right md:block">
                <div className="text-xs font-semibold text-slate-200">{user.nickname || user.email}</div>
                <div className="text-[10px] text-slate-400">{user.email}</div>
              </div>
              <button
                onClick={logout}
                title="Logout"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 transition hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
      </div>
    </header>
  );
};
