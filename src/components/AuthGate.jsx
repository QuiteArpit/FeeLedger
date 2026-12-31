import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  LogIn,
  CheckCircle2,
  XCircle,
  Eye,
  EyeOff,
  Globe,
  Mail,
  ExternalLink,
  Copy,
  Check,
  UserCheck,
  Hash,
  Lock,
  X,
  ArrowRight,
} from 'lucide-react';
import { loginWithRollAndPassword } from '../services/vakalatnamaService.js';

const SUPPORT_EMAILS = ['v-finance.wing@vakalatnama.co.in', 'core0.legal@vakalatnama.co.in'];

function CoreZeroBadge() {
  return (
    <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-[#0c101a]/80 shadow-sm">
      <img
        src="/logo/Admin.png"
        alt="Core 0 Team"
        className="w-6 h-6 rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-700"
      />
      <span className="text-[11px] font-semibold tracking-wider uppercase text-slate-600 dark:text-slate-300">
        AN INITIATIVE BY CORE 0 TEAM
      </span>
    </div>
  );
}

function SignInFormCard({
  roll,
  setRoll,
  password,
  setPassword,
  showPassword,
  setShowPassword,
  loading,
  error,
  onSubmit,
  onClose,
}) {
  return (
    <div className="bg-white/95 dark:bg-[#0c101a]/95 backdrop-blur-sm border border-slate-200/80 dark:border-slate-800 rounded-3xl p-5 sm:p-7 shadow-lg shadow-slate-900/[0.04] dark:shadow-black/30">
      <div className="flex items-start justify-between gap-3 mb-5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-2xl bg-saffron-500/10 border border-saffron-500/20 text-saffron-600 dark:text-saffron-400 flex items-center justify-center shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Student Sign In
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Uses your Vakalatnama portal credentials
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in"
            className="btn-press p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            College or University Roll No.
          </label>
          <div className="relative">
            <Hash className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              inputMode="numeric"
              autoCapitalize="none"
              autoCorrect="off"
              required
              value={roll}
              onChange={(e) => setRoll(e.target.value)}
              placeholder="e.g. 2303115 or 12000123045"
              className="tabular-nums w-full pl-9 pr-3.5 py-2.5 rounded-2xl bg-slate-50/90 dark:bg-[#07080d] border border-slate-200 dark:border-slate-700/80 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 transition-all duration-150 focus:outline-none focus:bg-white dark:focus:bg-[#090b12] focus:border-saffron-500 focus:ring-4 focus:ring-saffron-500/15"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
            Password
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Portal password"
              className="w-full pl-9 pr-10 py-2.5 rounded-2xl bg-slate-50/90 dark:bg-[#07080d] border border-slate-200 dark:border-slate-700/80 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 transition-all duration-150 focus:outline-none focus:bg-white dark:focus:bg-[#090b12] focus:border-saffron-500 focus:ring-4 focus:ring-saffron-500/15"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="btn-press w-full py-3 px-4 rounded-2xl bg-saffron-500 hover:bg-saffron-600 disabled:opacity-60 text-white text-sm font-semibold shadow-sm shadow-saffron-500/25 hover:shadow-md hover:shadow-saffron-500/30 transition-all flex items-center justify-center gap-2"
        >
          <LogIn className="w-4 h-4" />
          {loading ? 'Verifying Credentials...' : 'Sign In'}
        </button>
      </form>
    </div>
  );
}

export function LoginCard({ onSuccess }) {
  const [roll, setRoll] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copiedEmail, setCopiedEmail] = useState('');
  const [mobileAuthOpen, setMobileAuthOpen] = useState(false);

  useEffect(() => {
    if (!mobileAuthOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileAuthOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileAuthOpen]);

  const handleCopyEmail = async (email) => {
    try {
      await navigator.clipboard.writeText(email);
      setCopiedEmail(email);
      setTimeout(() => setCopiedEmail((prev) => (prev === email ? '' : prev)), 2000);
    } catch {
      // Fallback: mailto link remains directly clickable
    }
  };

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
    <div data-enter className="max-w-5xl mx-auto mt-1 sm:mt-10 grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-8 items-start">
      {/* Left: Case Mandate & Verified Fee Snapshot */}
      <div className="md:col-span-7 space-y-3.5 sm:space-y-5 pt-0.5 sm:pt-1 min-w-0">
        <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-snug sm:leading-tight">
          Fee Refund &amp; Semester Adjustment Ledger
        </h1>
        <p className="text-[13px] sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
          Claim portal for B.Tech 2023–2027 students pursuant to the Supreme Court judgment in{' '}
          <span className="font-semibold text-slate-900 dark:text-white">2026 INSC 1120</span> (14.10.2026) and Calcutta High Court{' '}
          <span className="font-semibold text-slate-900 dark:text-white">MAT 268/2026</span> (23.03.2026).
        </p>

        {/* Mobile Login CTA */}
        <div className="md:hidden pt-0.5">
          <button
            type="button"
            onClick={() => setMobileAuthOpen(true)}
            className="btn-press w-full py-3 px-4 rounded-2xl bg-saffron-500 hover:bg-saffron-600 text-white shadow-md shadow-saffron-500/25 flex items-center justify-between gap-3"
          >
            <span className="flex items-center gap-2 text-[13px] font-semibold">
              <LogIn className="w-4 h-4 shrink-0" />
              <span>Student Sign In</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-white/90">
              <span>Open Login</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-3.5 sm:pt-4 space-y-2.5 sm:space-y-3 text-[13px] sm:text-sm leading-relaxed">
          <div className="flex items-start gap-2.5 sm:gap-3">
            <span className="tabular-nums font-bold text-saffron-500 mt-0.5">1.</span>
            <p className="text-slate-600 dark:text-slate-300">
              Sign in with your <span className="font-semibold text-slate-900 dark:text-white">vakalatnama.co.in</span> Roll Number and password to verify contribution clearance.
            </p>
          </div>
          <div className="flex items-start gap-2.5 sm:gap-3">
            <span className="tabular-nums font-bold text-saffron-500 mt-0.5">2.</span>
            <p className="text-slate-600 dark:text-slate-300">
              Upload your downloaded Money Receipt PDFs (2nd–7th Sem required; &amp; 8th if paid). Hostel fees are stripped automatically; fines and arrears are separated.
            </p>
          </div>
          <div className="flex items-start gap-2.5 sm:gap-3">
            <span className="tabular-nums font-bold text-saffron-500 mt-0.5">3.</span>
            <p className="text-slate-600 dark:text-slate-300">
              Confirm your bank account details, lock your claim, and print your Claim Sheet for accounts reconciliation.
            </p>
          </div>
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#0c101a]/70 px-3.5 py-2.5 min-w-0">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300 min-w-0">
              <Globe className="w-3.5 h-3.5 text-saffron-500 shrink-0" />
              <span>For technical issues, please visit</span>
            </div>
            <a
              href="https://www.vakalatnama.co.in"
              target="_blank"
              rel="noreferrer"
              className="btn-press inline-flex items-center gap-1 font-semibold text-saffron-600 dark:text-saffron-400 hover:underline shrink-0"
            >
              <span>www.vakalatnama.co.in</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-[#0c101a]/70 px-3.5 py-2.5 space-y-2 min-w-0">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <Mail className="w-3.5 h-3.5 text-saffron-500 shrink-0" />
              <span>For queries, contact</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {SUPPORT_EMAILS.map((email) => {
                const isCopied = copiedEmail === email;
                return (
                  <div
                    key={email}
                    className="inline-flex items-center max-w-full min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#07080d] overflow-hidden"
                  >
                    <a
                      href={`mailto:${email}`}
                      className="px-2.5 py-1.5 text-slate-700 dark:text-slate-200 hover:text-saffron-600 dark:hover:text-saffron-400 font-medium transition-colors truncate"
                    >
                      {email}
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyEmail(email)}
                      title={`Copy ${email}`}
                      aria-label={`Copy ${email}`}
                      className="btn-press px-2.5 py-1.5 border-l border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors shrink-0"
                    >
                      {isCopied ? (
                        <Check className="w-3 h-3 text-emerald-500" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Mobile Core 0 Team tag */}
        <div className="md:hidden flex justify-center pt-1">
          <CoreZeroBadge />
        </div>
      </div>

      {/* Right: Desktop Sign-In Form */}
      <div className="hidden md:block md:col-span-5 space-y-4">
        <SignInFormCard
          roll={roll}
          setRoll={setRoll}
          password={password}
          setPassword={setPassword}
          showPassword={showPassword}
          setShowPassword={setShowPassword}
          loading={loading}
          error={error}
          onSubmit={handleSubmit}
        />

        <div className="flex justify-end">
          <CoreZeroBadge />
        </div>
      </div>

      {/* Mobile Auth Modal */}
      {mobileAuthOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Student Sign In"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileAuthOpen(false);
          }}
        >
          <div className="modal-enter w-full max-w-sm">
            <SignInFormCard
              roll={roll}
              setRoll={setRoll}
              password={password}
              setPassword={setPassword}
              showPassword={showPassword}
              setShowPassword={setShowPassword}
              loading={loading}
              error={error}
              onSubmit={handleSubmit}
              onClose={() => setMobileAuthOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function EligibilityBanner({ eligibility }) {
  if (!eligibility) return null;

  return (
    <div
      className={`no-print rounded-2xl border p-3.5 sm:p-4 mb-3.5 sm:mb-5 ${eligibility.eligible
          ? 'bg-emerald-500/[0.06] border-emerald-500/30'
          : 'bg-red-500/[0.08] border-red-500/30'
        }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-start gap-2.5">
          {eligibility.eligible ? (
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          )}
          <div className="min-w-0">
            <h3 className="font-bold text-[13px] sm:text-sm text-slate-900 dark:text-white">
              {eligibility.whitelisted
                ? 'Calculator Unlocked — Whitelist Override'
                : eligibility.eligible
                    ? 'Non-Defaulter Student Verified'
                    : 'Calculator Locked — Pending Dues'}
            </h3>
            <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {eligibility.whitelisted ? (
                `Access granted despite pending dues.${
                  eligibility.whitelistReason ? ` Note: ${eligibility.whitelistReason}` : ''
                }`
              ) : eligibility.eligible ? (
                'All required dues on vakalatnama.co.in are cleared.'
              ) : (
                <>
                  You have pending dues. Please clear the dues immediately to access this portal. Please visit{' '}
                  <a
                    href="https://www.vakalatnama.co.in"
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-saffron-600 dark:text-saffron-400 underline"
                  >
                    www.vakalatnama.co.in
                  </a>{' '}
                  to pay the remaining dues.
                </>
              )}
            </p>
          </div>
        </div>

        {!eligibility.eligible && (
          <a
            href="https://www.vakalatnama.co.in"
            target="_blank"
            rel="noreferrer"
            className="no-print btn-press inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold shrink-0"
          >
            Pay Dues on Vakalatnama
          </a>
        )}
      </div>
    </div>
  );
}
