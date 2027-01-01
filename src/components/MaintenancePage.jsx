import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';

const UPGRADE_ITEMS = [
  {
    icon: Sparkles,
    title: 'Portal & Ledger Upgrades',
    desc: 'Refining fee calculations, receipt parsing, and claim sheet generation for upcoming updates.',
  },
  {
    icon: Lock,
    title: 'Your Data Is Safe',
    desc: 'All submitted claims, parsed receipts, and bank details remain securely stored in Firestore.',
  },
  {
    icon: ShieldCheck,
    title: 'No Action Required Now',
    desc: 'Once maintenance finishes, sign back in with your Roll Number and password as usual.',
  },
];

export function MaintenancePage({
  message = 'Under Development or repairing',
  isAdmin = false,
  onOpenAdmin,
  onStatusRefresh,
  onAdminAccess,
} = {}) {
  const [checking, setChecking] = useState(false);
  const [statusNote, setStatusNote] = useState('');

  const handleCheckStatus = async () => {
    if (checking) return;
    setChecking(true);
    setStatusNote('');

    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('maintenance') === '1') {
        url.searchParams.delete('maintenance');
        window.location.href = url.toString();
        return;
      }
      const res = await fetch('/api/maintenance', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (!data.enabled) {
          if (typeof onStatusRefresh === 'function') {
            onStatusRefresh(data);
          } else {
            window.location.reload();
          }
          return;
        }
      }
    } catch {
      // Ignore network errors and show status note
    } finally {
      setChecking(false);
    }

    setStatusNote(
      `Checked at ${new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      })} — maintenance is still in progress. Please check back shortly.`
    );
  };

  return (
    <div data-enter className="w-full flex items-center justify-center">
      <div className="max-w-2xl w-full">
        {/* Main Maintenance Hero Card */}
        <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0c101a]/95 p-5 sm:p-7 shadow-xl">
          {/* Subtle top shimmer bar */}
          <div className="absolute inset-x-0 top-0 h-1 bg-slate-200/70 dark:bg-slate-800/80 overflow-hidden">
            <div className="maint-shimmer h-full w-1/2 bg-gradient-to-r from-transparent via-saffron-500 to-transparent" />
          </div>

          {/* Status Pill */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-saffron-500/10 text-saffron-600 dark:text-saffron-400 border border-saffron-500/25">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-saffron-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-saffron-500" />
              </span>
              Scheduled Maintenance
            </span>

            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Clock className="w-3.5 h-3.5 text-saffron-500" />
              <span>We&apos;ll be back shortly</span>
            </span>
          </div>

          {/* Icon + Headline */}
          <div className="flex flex-col sm:flex-row sm:items-start gap-5">
            <div className="maint-float relative w-14 h-14 rounded-2xl bg-saffron-500/10 border border-saffron-500/25 flex items-center justify-center shrink-0 group">
              <Wrench className="w-6 h-6 text-saffron-500 transition-transform duration-300 group-hover:-rotate-12" />
            </div>

            <div className="space-y-2">
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                {message || 'Under Development or repairing'}
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                We are rolling out major improvements to the{' '}
                <strong className="text-slate-900 dark:text-white">
                  Excess Fee Refund &amp; Settlement Portal
                </strong>{' '}
                before the next release. Access is temporarily paused so no submissions are
                affected mid-update.
              </p>
            </div>
          </div>

          {/* Reassurance & Info Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
            {UPGRADE_ITEMS.map(({ icon: Icon, title, desc }) => (
              <div
                key={title}
                className="card-lift rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#07080d]/80 p-3.5 hover:border-saffron-500/40"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white mb-1">
                  <Icon className="w-3.5 h-3.5 text-saffron-500 shrink-0" />
                  <span>{title}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {desc}
                </p>
              </div>
            ))}
          </div>

          {/* Interactive Actions */}
          <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleCheckStatus}
                disabled={checking}
                className="btn-press inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                {checking ? 'Checking Status...' : 'Check Portal Status'}
              </button>

              <a
                href="https://vakalatnama.co.in/portal"
                target="_blank"
                rel="noreferrer"
                className="btn-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span>Visit Vakalatnama Portal</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>Submitted claims preserved</span>
              </div>
              {isAdmin && typeof onOpenAdmin === 'function' ? (
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="text-xs font-semibold text-saffron-600 dark:text-saffron-400 hover:underline"
                >
                  Return to Admin Panel
                </button>
              ) : typeof onAdminAccess === 'function' ? (
                <button
                  type="button"
                  onClick={onAdminAccess}
                  className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 underline"
                >
                  Admin Access
                </button>
              ) : null}
            </div>
          </div>

          {statusNote && (
            <div
              data-enter
              className="mt-4 px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 tabular-nums"
            >
              {statusNote}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
