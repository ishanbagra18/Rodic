import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

const DEMO_USERS = [
  { label: 'Contractor (ABC / PKG1)', email: 'contractor@abc.com' },
  { label: 'Contractor (XYZ / PKG2)', email: 'contractor@xyz.com' },
  { label: 'Engineer 1 (PKG1)', email: 'eng1@demo.com' },
  { label: 'Engineer 2 (PKG1)', email: 'eng2@demo.com' },
  { label: 'Engineer 3 (PKG2)', email: 'eng3@demo.com' },
  { label: 'Project Manager', email: 'pm@demo.com' },
  { label: 'Admin', email: 'admin@demo.com' },
];

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (targetEmail: string, targetPassword: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(targetEmail, targetPassword);
      if (user.role === 'PM' || user.role === 'ADMIN') {
        navigate('/dashboard');
      } else {
        navigate('/rfis');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleLogin(email, password);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100 p-4">
      <div className="bg-white rounded-xl shadow-md border border-slate-200 max-w-md w-full p-6">
        <h1 className="text-xl font-bold text-slate-900">RFI Workflow &amp; Layer Progress</h1>
        <p className="text-sm text-slate-500 mt-1">Sign in to manage inspections and progress.</p>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              placeholder="you@demo.com"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Password</label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900"
              placeholder="••••••••"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium disabled:opacity-50"
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        {import.meta.env.DEV && (
          <div className="mt-6 pt-5 border-t border-slate-200">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
              Dev Quick Login (password123)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {DEMO_USERS.map((u) => (
                <button
                  key={u.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleLogin(u.email, 'password123')}
                  className="text-left px-2.5 py-1.5 rounded-md border border-slate-200 hover:bg-slate-50 text-xs text-slate-700 font-medium"
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
