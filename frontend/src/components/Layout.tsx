import React from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  if (!user) return <>{children}</>;

  const navItems: { to: string; label: string }[] = [];
  if (user.role === 'CONTRACTOR') {
    navItems.push({ to: '/rfis', label: 'My RFIs' });
    navItems.push({ to: '/rfis/new', label: 'New RFI' });
    navItems.push({ to: '/dashboard', label: 'Progress Dashboard' });
  } else if (user.role === 'ENGINEER') {
    navItems.push({ to: '/rfis', label: 'Inspection Queue' });
    navItems.push({ to: '/dashboard', label: 'Progress Dashboard' });
  } else if (user.role === 'PM') {
    navItems.push({ to: '/dashboard', label: 'Progress Dashboard' });
    navItems.push({ to: '/rfis', label: 'All RFIs' });
    navItems.push({ to: '/plans', label: 'Upload Plans' });
  } else if (user.role === 'ADMIN') {
    navItems.push({ to: '/dashboard', label: 'Progress Dashboard' });
    navItems.push({ to: '/rfis', label: 'All RFIs' });
    navItems.push({ to: '/plans', label: 'Upload Plans' });
    navItems.push({ to: '/admin', label: 'Admin' });
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="bg-slate-900 text-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link to="/" className="font-bold text-base tracking-tight text-white">
              RFI &amp; Layer Monitor
            </Link>
            <nav className="flex items-center gap-1 overflow-x-auto">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/rfis'}
                  className={({ isActive }) =>
                    `px-3 py-1.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-300 hover:text-white hover:bg-slate-800'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <div className="hidden sm:block text-right leading-tight">
              <div className="font-medium text-white">{user.name}</div>
              <div className="text-xs text-slate-400">
                {user.role}
                {user.companyName ? ` · ${user.companyName}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              className="px-3 py-1.5 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">{children}</main>
    </div>
  );
}
