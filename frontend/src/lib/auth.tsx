import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch, getToken, setToken } from './api';

export type UserRole = 'CONTRACTOR' | 'ENGINEER' | 'PM' | 'ADMIN';

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  companyId: number | null;
  companyName?: string | null;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    apiFetch<{
      user: {
        id: number;
        name: string;
        email: string;
        role: UserRole;
        company_id: number | null;
        company_name?: string | null;
      };
    }>('/auth/me')
      .then((res) => {
        setUser({
          id: res.user.id,
          name: res.user.name,
          email: res.user.email,
          role: res.user.role,
          companyId: res.user.company_id,
          companyName: res.user.company_name,
        });
      })
      .catch(() => {
        setToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(res.token);
    setUser(res.user);
    return res.user;
  };

  const logout = () => {
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
