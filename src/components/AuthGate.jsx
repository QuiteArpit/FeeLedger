import React, { useState } from 'react';
import { Lock, ShieldCheck, AlertTriangle, LogIn, CheckCircle2, XCircle, Eye, EyeOff } from 'lucide-react';
import { loginWithRollAndPassword } from '../services/vakalatnamaService.js';

export function LoginCard({ onSuccess }) {
  const [roll, setRoll] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const result = await loginWithRollAndPassword(roll, password);
      onSuccess?.(result);
    } catch (err) {
      const msg = err?.message || 'Login failed.';
      setError(
        msg.includes('auth/') || msg.includes('invalid-credential')
          ? 'Invalid Roll Number or Password.'
          : msg
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-10 bg-white dark:bg-navy-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-6 sm:p-8">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-11 h-11 rounded-xl bg-saffron-500/15 text-saffron-500 flex items-center justify-center">
          <Lock className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Petitioner Sign In</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Use your <span className="text-saffron-500 font-semibold">vakalatnama.co.in</span> credentials
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
            College or University Roll No.
          </label>
          <input
            type="text"
            required
            value={roll}
            onChange={(e) => setRoll(e.target.value)}
            placeholder="e.g. 2303115 or 12000123045"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-saffron-500"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
            Password
          </label>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your portal password"
              className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-saffron-500"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 px-4 rounded-xl bg-saffron-500 hover:bg-saffron-600 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 transition-colors shadow-lg shadow-saffron-500/20"
        >
          <LogIn className="w-4 h-4" />
          {loading ? 'Verifying Credentials...' : 'Sign In with Vakalatnama'}
        </button>
      </form>
    </div>
  );
}

export function EligibilityBanner({ eligibility }) {
  if (!eligibility) return null;

  return (
    <div
      className={`rounded-2xl border p-4 sm:p-5 mb-6 print-card ${
        eligibility.eligible
          ? 'bg-emerald-500/5 border-emerald-500/30'
          : 'bg-red-500/10 border-red-500/30'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2.5">
          {eligibility.eligible ? (
            <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
          )}
          <div>
            <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
              {eligibility.eligible
                ? 'Eligibility Verified — Non-Defaulter Petitioner'
                : 'Calculator Locked — Pending Contribution Dues'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {eligibility.eligible
                ? 'All required legal contribution phases are cleared. Your refund ledger is unlocked.'
                : eligibility.reason || 'Clear your pending dues on vakalatnama.co.in to unlock.'}
            </p>
          </div>
        </div>
        {!eligibility.eligible && (
          <a
            href="https://vakalatnama.co.in/portal"
            target="_blank"
            rel="noreferrer"
            className="no-print inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold shrink-0"
          >
            Clear Dues on Vakalatnama
          </a>
        )}
      </div>

      {eligibility.phases.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {eligibility.phases.map((p) => (
            <span
              key={p.id}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                p.cleared
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300'
              }`}
            >
              {p.cleared ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <XCircle className="w-3.5 h-3.5" />
              )}
              <span>{p.label}</span>
              {!p.cleared && <span>(Due: ₹{p.due.toLocaleString('en-IN')})</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
