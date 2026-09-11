import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './pages/Dashboard';
import { Keys } from './pages/Keys';
import { Wallets } from './pages/Wallets';
import { Earnings } from './pages/Earnings';
import { Payouts } from './pages/Payouts';
import { Pricing } from './pages/Pricing';
import { PoolDocs } from './pages/PoolDocs';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Zap } from 'lucide-react';

function getInitialPage(): string {
  const path = window.location.pathname.replace(/^\//, '') || 'dashboard';
  const validPages = ['dashboard', 'keys', 'wallets', 'earnings', 'payouts', 'pricing', 'docs'];
  return validPages.includes(path) ? path : 'dashboard';
}

const MainLayout: React.FC = () => {
  const { user, loading } = useAuth();
  const [currentPage, setCurrentPage] = useState<string>(getInitialPage());
  const [authView, setAuthView] = useState<'login' | 'register'>('login');

  const navigateTo = (page: string) => {
    setCurrentPage(page);
    window.history.pushState({}, '', `/${page === 'dashboard' ? '' : page}`);
  };

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPage(getInitialPage());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0a0e17]">
        <div className="flex flex-col items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950 shadow-xl shadow-emerald-500/20 animate-pulse">
            <Zap className="h-6 w-6 fill-slate-950 stroke-none" />
          </div>
          <span className="font-mono text-xs text-emerald-400">Loading Token2Money...</span>
        </div>
      </div>
    );
  }

  // Not logged in: Show Login / Register views
  if (!user) {
    return (
      <div className="min-h-screen bg-[#080c14] flex flex-col justify-between">
        <header className="flex h-16 w-full items-center justify-between border-b border-slate-800/80 bg-[#0c121e]/80 px-6 backdrop-blur-md">
          <div className="flex items-center gap-2.5 font-bold tracking-tight text-white">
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

          <div className="flex items-center gap-3">
            <button
              onClick={() => setAuthView('login')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                authView === 'login'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              onClick={() => setAuthView('register')}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                authView === 'register'
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-lg shadow-emerald-500/20'
                  : 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500 hover:text-slate-950'
              }`}
            >
              Register
            </button>
          </div>
        </header>

        <main className="flex-1">
          {authView === 'login' ? (
            <Login onSwitchToRegister={() => setAuthView('register')} />
          ) : (
            <Register onSwitchToLogin={() => setAuthView('login')} />
          )}
        </main>

        <footer className="border-t border-slate-800/80 py-4 text-center text-xs text-slate-500">
          Token2Money.com · Open AI Key Monetization Platform · Instant Crypto USD Payouts
        </footer>
      </div>
    );
  }

  // Logged in user shell
  return (
    <div className="min-h-screen bg-[#080c14] flex flex-col">
      <Navbar onNavigate={navigateTo} />

      <div className="flex flex-1">
        <Sidebar currentPage={currentPage} onNavigate={navigateTo} />

        <main className="flex-1 overflow-y-auto pb-12">
          {currentPage === 'dashboard' && <Dashboard onNavigate={navigateTo} />}
          {currentPage === 'keys' && <Keys />}
          {currentPage === 'wallets' && <Wallets />}
          {currentPage === 'earnings' && <Earnings />}
          {currentPage === 'payouts' && <Payouts onNavigate={navigateTo} />}
          {currentPage === 'pricing' && <Pricing />}
          {currentPage === 'docs' && <PoolDocs />}
        </main>
      </div>
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <MainLayout />
    </AuthProvider>
  );
}
