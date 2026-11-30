import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Droplets, KeyRound, ShieldCheck, UserCheck, Wrench, ArrowLeft } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { UserRole } from '../types/drainwatch';

type AuthTab = 'login' | 'register' | 'forgot' | 'admin_setup';

export const AuthPage: React.FC = () => {
  const { user, login, register, demoLogin, bootstrapAdmin, apiFetch } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const [tab, setTab] = useState<AuthTab>('login');
  const [adminStatus, setAdminStatus] = useState<{ hasLiveAdmin: boolean; hasEnvPasscode: boolean }>({
    hasLiveAdmin: true,
    hasEnvPasscode: false,
  });

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [area, setArea] = useState('');
  const [passcode, setPasscode] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    fetch('/api/auth/admin-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setAdminStatus(data);
      })
      .catch(() => {});
  }, []);

  const redirectByRole = (role: UserRole) => {
    if (role === 'admin') navigate('/admin');
    else if (role === 'staff') navigate('/maintenance');
    else navigate('/dashboard');
  };

  useEffect(() => {
    if (user) redirectByRole(user.role);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (tab === 'login') {
        const u = await login(email, password);
        notify('Signed in', `Welcome back, ${u.full_name}`, 'success');
        redirectByRole(u.role);
      } else if (tab === 'register') {
        const u = await register({ full_name: fullName, email, phone, area, password });
        notify('Account created', 'Registered with Citizen permissions.', 'success');
        redirectByRole(u.role);
      } else if (tab === 'admin_setup') {
        const u = await bootstrapAdmin({ full_name: fullName, email, password, passcode });
        notify('Administrator Initialized', 'Live municipal administrator session active.', 'success');
        redirectByRole(u.role);
      } else if (tab === 'forgot') {
        if (resetToken.trim() && newPassword.trim()) {
          await apiFetch('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({ token: resetToken.trim(), new_password: newPassword }),
          });
          notify('Password updated', 'Please sign in with your new password.', 'success');
          setTab('login');
        } else {
          const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email }),
          });
          notify('Recovery Requested', res.message, 'info');
        }
      }
    } catch (err) {
      notify('Authentication Failed', err instanceof Error ? err.message : 'Please check your details.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async (role: UserRole) => {
    setSubmitting(true);
    try {
      const u = await demoLogin(role);
      notify('Demo Sandbox Active', `Signed in as ${u.full_name} (DEMO DATA mode).`, 'info');
      redirectByRole(u.role);
    } catch (err) {
      notify('Demo Launch Failed', err instanceof Error ? err.message : 'Unable to launch demo.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] overflow-x-clip bg-slate-50 dark:bg-[#070D1A] text-slate-900 dark:text-slate-100 flex flex-col justify-center py-6 sm:py-10 px-4">
      <div className="mx-auto w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left: Live Account Auth */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1324] p-4 sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <Link to="/" className="inline-flex min-h-[36px] items-center gap-2 text-xs font-medium text-slate-500 hover:text-cyan-500">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>
            <div className="flex items-center gap-2">
              <Droplets className="h-4 w-4 text-cyan-500" />
              <span className="font-display text-sm font-bold">DrainWatch AI</span>
            </div>
          </div>

          <h1 className="mt-5 font-display text-2xl font-bold text-slate-900 dark:text-white">
            {tab === 'login' && 'Sign in to Live Workspace'}
            {tab === 'register' && 'Create Citizen Account'}
            {tab === 'forgot' && 'Password Recovery'}
            {tab === 'admin_setup' && 'Claim Live Administrator Access'}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {tab === 'register'
              ? 'Public registration grants Citizen permissions only. Role elevations require administrator verification.'
              : tab === 'admin_setup'
              ? 'Initialize the primary administrator account for live municipal operations.'
              : 'Authenticate securely using scrypt-hashed credentials and signed sessions.'}
          </p>

          <div className="mt-6 grid grid-cols-2 sm:flex sm:flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
            {[
              { id: 'login', label: 'Sign In' },
              { id: 'register', label: 'Citizen Sign Up' },
              { id: 'forgot', label: 'Reset Password' },
              ...(!adminStatus.hasLiveAdmin || adminStatus.hasEnvPasscode
                ? [{ id: 'admin_setup', label: 'Admin Setup' }]
                : []),
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as AuthTab)}
                className={`min-h-[40px] flex-1 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  tab === item.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {(tab === 'register' || tab === 'admin_setup') && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Ananya Sharma"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@domain.com"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
              />
            </div>

            {tab === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Phone (Optional)
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98..."
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Neighborhood / Ward
                  </label>
                  <input
                    type="text"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="e.g. Ward 14 Central"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {tab !== 'forgot' && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Password (min. 8 characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>
            )}

            {tab === 'admin_setup' && adminStatus.hasEnvPasscode && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Server Admin Passcode
                </label>
                <input
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter configured ADMIN_PASSCODE"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-base sm:text-sm focus:border-cyan-500 focus:outline-none"
                />
              </div>
            )}

            {tab === 'forgot' && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Already have a recovery token? Enter it below to set a new password.
                </p>
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Recovery token (optional)"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-base sm:text-sm"
                />
                {resetToken.trim() && (
                  <input
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min. 8 chars)"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-base sm:text-sm"
                  />
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 transition-colors"
            >
              {submitting
                ? 'Authenticating...'
                : tab === 'login'
                ? 'Sign In'
                : tab === 'register'
                ? 'Create Citizen Account'
                : tab === 'admin_setup'
                ? 'Initialize Administrator'
                : resetToken.trim()
                ? 'Update Password'
                : 'Request Recovery'}
            </button>
          </form>
        </div>

        {/* Right: Separate Demo Sandbox Evaluation Mode */}
        <div className="lg:col-span-5 rounded-2xl border border-amber-500/30 bg-white dark:bg-[#0B1324] p-4 sm:p-8 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Engineering Evaluation Sandbox
            </h2>
            <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-300">
              DEMO DATA
            </span>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Evaluate every DrainWatch AI workflow instantly using isolated demonstration accounts. Demo submissions and
            assignments remain strictly separated from live citizen complaints.
          </p>

          <div className="space-y-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleDemo('citizen')}
              className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 text-left hover:border-cyan-500/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <UserCheck className="h-5 w-5 text-cyan-500 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">Demo Citizen</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Submit reports, track status, view AI triage</p>
                </div>
              </div>
              <span className="text-xs font-medium text-cyan-600 dark:text-cyan-400">Launch</span>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => handleDemo('staff')}
              className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 text-left hover:border-cyan-500/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <Wrench className="h-5 w-5 text-amber-500 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">Demo Maintenance Crew</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Inspect assigned sites &amp; upload completion photos</p>
                </div>
              </div>
              <span className="text-xs font-medium text-cyan-600 dark:text-cyan-400">Launch</span>
            </button>

            <button
              type="button"
              disabled={submitting}
              onClick={() => handleDemo('admin')}
              className="w-full flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-4 text-left hover:border-cyan-500/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <ShieldCheck className="h-5 w-5 text-emerald-500 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">Demo Administrator</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Command center, dispatch crews, review before/after</p>
                </div>
              </div>
              <span className="text-xs font-medium text-cyan-600 dark:text-cyan-400">Launch</span>
            </button>
          </div>

          {!adminStatus.hasLiveAdmin && (
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/5 p-3.5 flex items-start gap-2.5 text-xs text-cyan-800 dark:text-cyan-200">
              <KeyRound className="h-4 w-4 shrink-0 mt-0.5 text-cyan-500" />
              <span>
                No live administrator has been claimed yet. Select <strong>Admin Setup</strong> on the left to initialize
                the primary live admin credentials.
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
