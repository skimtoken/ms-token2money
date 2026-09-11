import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, User, UserBalance, getStoredToken, setStoredToken, removeStoredToken } from '../services/api';

interface AuthContextType {
  user: User | null;
  balance: UserBalance | null;
  loading: boolean;
  login: (email: string, pass: string) => Promise<void>;
  register: (email: string, pass: string, nickname?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [balance, setBalance] = useState<UserBalance | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = async () => {
    try {
      const res = await api.getMe();
      if (res.ok) {
        setUser(res.user);
        setBalance(res.balance);
      }
    } catch {
      setUser(null);
      setBalance(null);
      removeStoredToken();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const token = getStoredToken();
    if (token) {
      refreshProfile();
    } else {
      setLoading(false);
    }
  }, []);

  const login = async (email: string, pass: string) => {
    const res = await api.login({ email, password: pass });
    if (res.ok) {
      setStoredToken(res.token);
      setUser(res.user);
      await refreshProfile();
    }
  };

  const register = async (email: string, pass: string, nickname?: string) => {
    const res = await api.register({ email, password: pass, nickname });
    if (res.ok) {
      setStoredToken(res.token);
      setUser(res.user);
      await refreshProfile();
    }
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    removeStoredToken();
    setUser(null);
    setBalance(null);
  };

  return (
    <AuthContext.Provider value={{ user, balance, loading, login, register, logout, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
