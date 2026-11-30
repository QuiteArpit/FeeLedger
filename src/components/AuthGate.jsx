import React, { useState } from 'react';
import { ShieldCheck, AlertTriangle, LogIn, CheckCircle2, XCircle, Eye, EyeOff } from 'lucide-react';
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
    <div data-enter className="max-w-5xl mx-auto mt-4 sm:mt-10 grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
      {/* Left: Case Mandate & Verified Fee Snapshot */}
      <div className="md:col-span-7 space-y-5 pt-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
          BCREC Fee Refund &amp; Semester Adjustment Ledger
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
          Official claim portal for B.Tech 2023–2027 petitioners pursuant to the Supreme Court judgment in{' '}
          <span className="font-semibold text-slate-900 dark:text-white">2026 INSC 1120</span> (14.10.2026) and Calcutta High Court{' '}
          <span className="font-semibold text-slate-900 dark:text-white">MAT 268/2026</span> (23.03.2026).
        </p>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-3 text-sm">
          <div className="flex items-start gap-3">
            <span className="tabular-nums font-bold text-saffron-500 mt-0.5">1.</span>
            <p className="text-slate-600 dark:text-slate-300">
              Sign in with your <span className="font-semibold text-slate-900 dark:text-white">vakalatnama.co.in</span> Roll Number and password to verify contribution clearance.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <span className="tabular-nums font-bold text-saffron-500 mt-0.5">2.</span>
            <p className="text-slate-600 dark:text-slate-300">
              Upload your downloaded BCREC Money Receipt PDFs (2nd–6th Sem required; 7th &amp; 8th if paid). Hostel fees are stripped automatically; fines and arrears are separated.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <span className="tabular-nums font-bold text-saffron-500 mt-0.5">3.</span>
            <p className="text-slate-600 dark:text-slate-300">
              Confirm your bank account details, lock your claim, and print your official Claim Sheet for accounts reconciliation.
            </p>
          </div>
        </div>

        {/* Verified Supreme Court Rate Preview (Real Product Data on First Screen) */}
        <div className="card-lift bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-bold text-slate-900 dark:text-white">
              Verified Academic Excess Range (2nd – 8th Sem)
            </span>
            <span className="text-slate-500 dark:text-slate-400">Without Hostel</span>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Group A · CSE / IT / ECE
              </span>
              <span className="tabular-nums font-bold text-saffron-600 dark:text-saffron-400">
                ₹22,275 – ₹25,575 / sem
              </span>
            </div>
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Group B · EE / ME / CE / CSD / AIML / DS
              </span>
              <span className="tabular-nums font-bold text-saffron-600 dark:text-saffron-400">
                ₹20,250 – ₹23,250 / sem
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Sign-In Form */}
      <div className="md:col-span-5 bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-sm">
        <div className="mb-5">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Petitioner Sign In</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Uses your existing Vakalatnama portal credentials
          </p>
        </div>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              College or University Roll No.
            </label>
            <input
              type="text"
              required
              value={roll}
              onChange={(e) => setRoll(e.target.value)}
              placeholder="e.g. 2303115 or 12000123045"
              className="tabular-nums w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
              Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your portal password"
                className="w-full pl-3 pr-10 py-2 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-press w-full py-2.5 px-4 rounded-lg bg-saffron-500 hover:bg-saffron-600 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <LogIn className="w-4 h-4" />
            {loading ? 'Verifying Credentials...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function EligibilityBanner({ eligibility }) {
  if (!eligibility) return null;

  return (
    <div
      className={`rounded-xl border p-4 mb-5 print-card ${
        eligibility.eligible
          ? 'bg-emerald-500/[0.06] border-emerald-500/30'
          : 'bg-red-500/[0.08] border-red-500/30'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          {eligibility.eligible ? (
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          )}
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">
              {eligibility.eligible
                ? 'Non-Defaulter Petitioner Verified'
                : 'Calculator Locked — Pending Contribution Dues'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {eligibility.eligible
                ? 'All required legal contribution phases on vakalatnama.co.in are cleared.'
                : eligibility.reason || 'Clear your pending dues on vakalatnama.co.in to unlock.'}
            </p>
          </div>
        </div>

        {!eligibility.eligible && (
          <a
            href="https://vakalatnama.co.in/portal"
            target="_blank"
            rel="noreferrer"
            className="no-print btn-press inline-flex items-center justify-center px-3.5 py-2 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold shrink-0"
          >
            Clear Dues on Vakalatnama
          </a>
        )}
      </div>

      {eligibility.phases.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {eligibility.phases.map((p) => (
            <span
              key={p.id}
              className={`tabular-nums inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium border ${
                p.cleared
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300'
              }`}
            >
              {p.cleared ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : (
                <XCircle className="w-3 h-3" />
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
