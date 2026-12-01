import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';

const DEMO_USERS = [
  { label: 'Contractor · ABC (PKG1)', email: 'contractor@abc.com' },
  { label: 'Contractor · XYZ (PKG2)', email: 'contractor@xyz.com' },
  { label: 'Engineer 1 (PKG1)', email: 'eng1@demo.com' },
  { label: 'Engineer 2 (PKG1)', email: 'eng2@demo.com' },
  { label: 'Engineer 3 (PKG2)', email: 'eng3@demo.com' },
  { label: 'Project Manager', email: 'pm@demo.com' },
  { label: 'Admin', email: 'admin@demo.com' },
];

const PAVEMENT_LAYERS = [
  { code: 'BC', name: 'Bituminous Concrete', thickness: '40 mm', fill: '#2D2C28', text: '#F2F0EA' },
  { code: 'DBM', name: 'Dense Bituminous Macadam', thickness: '100 mm', fill: '#47453E', text: '#F2F0EA' },
  { code: 'WMM', name: 'Wet Mix Macadam', thickness: '250 mm', fill: '#7C786E', text: '#FFFFFF' },
  { code: 'GSB', name: 'Granular Sub-Base', thickness: '200 mm', fill: '#A8A295', text: '#1A1916' },
  { code: 'SG', name: 'Subgrade (CBR ≥ 8%)', thickness: '500 mm', fill: '#C7B89E', text: '#1A1916' },
  { code: 'EMB', name: 'Embankment', thickness: 'Variable', fill: '#D9CDB8', text: '#1A1916' },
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
      setError(err instanceof ApiError ? err.message : 'Sign-in failed. Check credentials and retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleLogin(email, password);
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-canvas text-ink-primary">
      {/* Left: Technical Road Cross-Section Illustration */}
      <div className="hidden lg:flex flex-col justify-between bg-[var(--bg-sidebar)] text-[var(--text-sidebar)] p-10 border-r border-[var(--border-sidebar)]">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-3 h-3 rounded-[2px] bg-accent" />
            <span className="font-mono text-[12px] uppercase tracking-widest text-[var(--text-sidebar-muted)]">
              NH-44 Corridor · Control Room
            </span>
          </div>
          <h1 className="mt-5 text-[24px] font-semibold tracking-tight text-white max-w-md">
            Highway Pavement RFI &amp; Layer Progress System
          </h1>
          <p className="mt-2 text-[14px] text-[var(--text-sidebar-muted)] max-w-md">
            Chainage-locked inspection workflow across six sequential pavement layers with
            non-overlapping approval stretches and curing-time enforcement.
          </p>
        </div>

        {/* Technical Cross-Section SVG */}
        <div className="my-6">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-sidebar-muted)] mb-2">
            FIG 1.0 — TYPICAL FLEXIBLE PAVEMENT CROSS-SECTION (CH 0+000 TO 20+000)
          </div>
          <svg
            viewBox="0 0 560 300"
            className="w-full h-auto border border-[#302e28] rounded-sm bg-[#161512]"
            role="img"
            aria-label="Road cross-section showing six pavement layers from Embankment up to Bituminous Concrete"
          >
            {/* Datum grid */}
            <line x1="20" y1="20" x2="540" y2="20" stroke="#2c2a24" strokeDasharray="3 3" />
            <text x="20" y="15" fill="#8c887d" fontSize="9" fontFamily="IBM Plex Mono, monospace">
              CL / FINISHED ROAD LEVEL (FRL)
            </text>

            {PAVEMENT_LAYERS.map((layer, idx) => {
              const y = 34 + idx * 38;
              const inset = (5 - idx) * 14;
              const x = 36 + inset;
              const w = 488 - inset * 2;
              return (
                <g key={layer.code}>
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={32}
                    fill={layer.fill}
                    stroke="#1c1b18"
                    strokeWidth="1"
                  />
                  <text
                    x={x + 12}
                    y={y + 20}
                    fill={layer.text}
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {layer.code}
                  </text>
                  <text
                    x={x + 52}
                    y={y + 20}
                    fill={layer.text}
                    fontSize="11"
                    fontFamily="IBM Plex Sans, sans-serif"
                  >
                    {layer.name}
                  </text>
                  <text
                    x={x + w - 10}
                    y={y + 20}
                    fill={layer.text}
                    fontSize="10"
                    textAnchor="end"
                    fontFamily="IBM Plex Mono, monospace"
                    opacity="0.85"
                  >
                    {layer.thickness}
                  </text>
                </g>
              );
            })}

            {/* Chainage scale bar */}
            <line x1="36" y1="274" x2="524" y2="274" stroke="#E8A317" strokeWidth="1.5" />
            {[0, 5, 10, 15, 20].map((km, i) => {
              const tx = 36 + (i * 488) / 4;
              return (
                <g key={km}>
                  <line x1={tx} y1="269" x2={tx} y2="279" stroke="#E8A317" strokeWidth="1.5" />
                  <text
                    x={tx}
                    y="292"
                    fill="#e5e2d9"
                    fontSize="10"
                    textAnchor={i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {String(km).padStart(2, '0')}+000
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex items-center justify-between text-[12px] font-mono text-[var(--text-sidebar-muted)] border-t border-[var(--border-sidebar)] pt-4">
          <span>SEQUENCE: EMB → SG → GSB → WMM → DBM → BC</span>
          <span>TZ: IST (UTC+05:30)</span>
        </div>
      </div>

      {/* Right: Login Form */}
      <div className="flex items-center justify-center p-6 sm:p-10 bg-surface">
        <div className="w-full max-w-[380px]">
          <div className="lg:hidden flex items-center gap-2 mb-6">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-accent" />
            <span className="font-mono text-[12px] font-semibold uppercase tracking-wider text-ink-secondary">
              RFI Control Room
            </span>
          </div>

          <h2 className="text-[20px] font-semibold text-ink-primary">Sign in</h2>
          <p className="text-[13px] text-ink-secondary mt-1">
            Enter your project credentials to access the inspection register and strip view.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-sm bg-[var(--status-rejected-bg)] border border-[var(--status-rejected-border)] text-[var(--status-rejected-fg)] text-[13px]"
            >
              {error}
            </div>
          )}

          <form onSubmit={onSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-[12px] font-medium text-ink-secondary mb-1">
                Work Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-2 text-[14px] text-ink-primary placeholder:text-ink-muted focus:border-accent"
                placeholder="engineer@demo.com"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="block text-[12px] font-medium text-ink-secondary mb-1">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-sm border border-line-strong bg-elevated px-3 py-2 text-[14px] text-ink-primary placeholder:text-ink-muted focus:border-accent"
                placeholder="••••••••"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 px-4 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[14px] font-semibold transition-colors disabled:opacity-50"
            >
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          {import.meta.env.DEV && (
            <div className="mt-6 pt-5 border-t border-line-subtle">
              <div className="text-[11px] font-mono uppercase tracking-wider text-ink-muted mb-2.5">
                Dev Quick Login (password123)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {DEMO_USERS.map((u) => (
                  <button
                    key={u.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleLogin(u.email, 'password123')}
                    className="px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] text-ink-primary font-medium transition-colors"
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
