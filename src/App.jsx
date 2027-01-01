import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { LogOut, Moon, Sun, Scale, Shield, Calculator, AlertTriangle, RefreshCw } from 'lucide-react';
import { auth, isFirebaseConfigured } from './firebase.js';
import {
  evaluatePetitionerEligibility,
  fetchExistingClaim,
  loadPetitionerProfile,
  resolveAdminRole,
} from './services/vakalatnamaService.js';
import { LoginCard, EligibilityBanner } from './components/AuthGate.jsx';
import { RefundCalculator } from './components/RefundCalculator.jsx';
import { AdminLedger } from './components/AdminLedger.jsx';
import { MaintenancePage } from './components/MaintenancePage.jsx';

export default function App() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [authLoading, setAuthLoading] = useState(true);
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [petitioner, setPetitioner] = useState(null);
  const [eligibility, setEligibility] = useState(null);
  const [existingClaim, setExistingClaim] = useState(null);
  const [receiptBypass, setReceiptBypass] = useState({ bypassed: false, reason: '' });
  const [customFeeProfile, setCustomFeeProfile] = useState(null);
  const [statusCheckError, setStatusCheckError] = useState('');
  const [retryingStatus, setRetryingStatus] = useState(false);
  const [tab, setTab] = useState('calculator');
  const [adminVisited, setAdminVisited] = useState(false);
  const claimNeedsRefreshRef = React.useRef(false);
  const [maintenanceLoading, setMaintenanceLoading] = useState(true);
  const [remoteMaintenance, setRemoteMaintenance] = useState({
    enabled: false,
    message: 'Under Development or repairing',
  });
  const [allowAdminLogin, setAllowAdminLogin] = useState(() =>
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('admin') === '1'
  );

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('theme', next ? 'dark' : 'light');
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', next ? '#07080d' : '#ffffff');
    });
  };

  const fetchOverrideStatus = async (user, baseEval) => {
    const token = await user.getIdToken();
    const res = await fetch('/api/claims/whitelist-status', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error('Could not verify your custom fee / override status with the server.');
    }
    const wl = await res.json();
    let nextEval = baseEval;
    if (!baseEval.eligible && wl.whitelisted) {
      nextEval = {
        ...baseEval,
        eligible: true,
        whitelisted: true,
        whitelistReason: wl.entry?.reason || '',
      };
    }
    const bypassInfo = wl.receiptBypass
      ? { bypassed: true, reason: wl.receiptBypassEntry?.reason || '' }
      : { bypassed: false, reason: '' };
    const customFeeInfo = wl.customFeeProfile || null;
    return { nextEval, bypassInfo, customFeeInfo };
  };

  const handleRetryStatusCheck = async () => {
    if (!firebaseUser || retryingStatus) return;
    setRetryingStatus(true);
    setStatusCheckError('');
    try {
      const baseEval = evaluatePetitionerEligibility(petitioner);
      const { nextEval, bypassInfo, customFeeInfo } = await fetchOverrideStatus(firebaseUser, baseEval);
      setEligibility(nextEval);
      setReceiptBypass(bypassInfo);
      setCustomFeeProfile(customFeeInfo);
    } catch (err) {
      setStatusCheckError(err?.message || 'Could not verify override status. Please retry.');
    } finally {
      setRetryingStatus(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/maintenance', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setRemoteMaintenance({
          enabled: Boolean(data.enabled),
          message: data.message || 'Under Development or repairing',
        });
      })
      .catch(() => {})
      .finally(() => {
        if (active) setMaintenanceLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthLoading(false);
      return;
    }
    return onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setStatusCheckError('');
      if (!user) {
        setTab('calculator');
        setAdminVisited(false);
        claimNeedsRefreshRef.current = false;
        setPetitioner(null);
        setEligibility(null);
        setExistingClaim(null);
        setReceiptBypass({ bypassed: false, reason: '' });
        setCustomFeeProfile(null);
        setAuthLoading(false);
        return;
      }
      setAuthLoading(true);
      try {
        const profile = await loadPetitionerProfile(user);
        setPetitioner(profile);
        let evalResult = evaluatePetitionerEligibility(profile);
        const claim = await fetchExistingClaim(user.uid);
        let bypassInfo = { bypassed: false, reason: '' };
        let customFeeInfo = null;
        if (!evalResult.eligible || !claim || claim.hasCustomFees) {
          try {
            const status = await fetchOverrideStatus(user, evalResult);
            evalResult = status.nextEval;
            bypassInfo = status.bypassInfo;
            customFeeInfo = status.customFeeInfo;
          } catch (err) {
            setStatusCheckError(
              err?.message || 'Could not verify your custom fee / override status. Please retry before submitting.'
            );
          }
        }
        setEligibility(evalResult);
        setReceiptBypass(bypassInfo);
        setCustomFeeProfile(customFeeInfo);
        setExistingClaim(claim);
      } finally {
        setAuthLoading(false);
      }
    });
  }, []);

  const envOrQueryMaintenance =
    import.meta.env.VITE_MAINTENANCE_MODE === 'true' ||
    (typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('maintenance') === '1');

  const role = resolveAdminRole(petitioner, firebaseUser);
  const isAdmin = role === 'founder' || role === 'admin';
  const isMaintenance =
    envOrQueryMaintenance ||
    (remoteMaintenance.enabled &&
      !(isAdmin && tab === 'admin') &&
      !(!firebaseUser && allowAdminLogin));
  const isAdminView = Boolean(firebaseUser && !envOrQueryMaintenance && tab === 'admin' && isAdmin);
  const containerWidthClass = isAdminView ? 'max-w-[1400px]' : 'max-w-5xl';

  return (
    <div className="min-h-screen min-h-[100dvh] flex flex-col">
      {/* Header matching vakalatnama.co.in */}
      <header className="no-print sticky top-0 z-30 pt-[env(safe-area-inset-top)] backdrop-blur-md bg-white/90 dark:bg-[#07080d]/90 border-b border-slate-200 dark:border-slate-800/80">
        <div className={`${containerWidthClass} mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-saffron-500 text-white flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="font-extrabold text-sm sm:text-base tracking-tight text-slate-900 dark:text-white leading-none">
                  FeeLedger
                </span>
                <span className="hidden sm:inline text-[11px] font-medium text-saffron-600 dark:text-saffron-400">
                  वकालतनामा
                </span>
              </div>
              <div className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5 truncate">
                <span className="sm:hidden">SWAB · 2023–27</span>
                <span className="hidden sm:inline">Students Welfare Association of Bengal · 2023–27</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isAdmin && !envOrQueryMaintenance && (
              <div className="flex items-center bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setTab('calculator');
                    if (firebaseUser && claimNeedsRefreshRef.current) {
                      claimNeedsRefreshRef.current = false;
                      fetchExistingClaim(firebaseUser.uid)
                        .then((c) => setExistingClaim(c))
                        .catch(() => {});
                    }
                  }}
                  className={`btn-press px-2 sm:px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 ${
                    tab === 'calculator'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Ledger</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminVisited(true);
                    setTab('admin');
                  }}
                  className={`btn-press px-2 sm:px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 ${
                    tab === 'admin'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Admin</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="btn-press p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {firebaseUser && !envOrQueryMaintenance && (
              <button
                type="button"
                onClick={() => signOut(auth)}
                aria-label="Sign out"
                className="btn-press px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-red-500 hover:border-red-500/40 inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main
        className={`flex-1 ${containerWidthClass} w-full mx-auto px-4 ${
          isMaintenance ? 'py-3 sm:py-4 flex items-center justify-center' : 'py-8'
        }`}
      >
        {isMaintenance ? (
          <MaintenancePage
            message={remoteMaintenance.message}
            isAdmin={isAdmin}
            onOpenAdmin={() => setTab('admin')}
            onStatusRefresh={(data) =>
              setRemoteMaintenance({
                enabled: Boolean(data?.enabled),
                message: data?.message || 'Under Development or repairing',
              })
            }
            onAdminAccess={!envOrQueryMaintenance ? () => setAllowAdminLogin(true) : undefined}
          />
        ) : !isFirebaseConfigured ? (
          <div className="max-w-lg mx-auto mt-10 p-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-sm">
            <h2 className="font-bold text-base mb-1">Firebase Config Missing</h2>
            <p className="text-slate-600 dark:text-slate-300">
              Set <code>VITE_FIREBASE_API_KEY</code>, <code>VITE_FIREBASE_MESSAGING_SENDER_ID</code>, and{' '}
              <code>VITE_FIREBASE_APP_ID</code> in your <code>.env</code> or Vercel Environment Variables.
            </p>
          </div>
        ) : authLoading || maintenanceLoading ? (
          <div className="space-y-4 animate-pulse" aria-label="Loading session">
            <div className="h-16 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            <div className="h-20 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            <div className="h-64 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
          </div>
        ) : !firebaseUser ? (
          <>
            {remoteMaintenance.enabled && allowAdminLogin && (
              <div className="max-w-md mx-auto mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                <span>Maintenance Window is ON — Admin sign-in only</span>
                <button
                  type="button"
                  onClick={() => setAllowAdminLogin(false)}
                  className="font-semibold underline shrink-0"
                >
                  Back
                </button>
              </div>
            )}
            <LoginCard />
          </>
        ) : (
          <>
            {isAdmin && (adminVisited || tab === 'admin') && (
              <div className={tab === 'admin' ? '' : 'hidden'}>
                <AdminLedger
                  isFounder={role === 'founder'}
                  maintenanceEnabled={remoteMaintenance.enabled}
                  onMaintenanceChange={(enabled, message) =>
                    setRemoteMaintenance({
                      enabled: Boolean(enabled),
                      message: message || 'Under Development or repairing',
                    })
                  }
                  onClaimsMutated={() => {
                    claimNeedsRefreshRef.current = true;
                  }}
                />
              </div>
            )}
            <div className={tab === 'admin' && isAdmin ? 'hidden' : ''}>
              {statusCheckError && (
                <div className="no-print mb-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-2.5 text-amber-800 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <span>{statusCheckError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleRetryStatusCheck}
                    disabled={retryingStatus}
                    className="btn-press px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${retryingStatus ? 'animate-spin' : ''}`} />
                    {retryingStatus ? 'Retrying...' : 'Retry Check'}
                  </button>
                </div>
              )}
              <EligibilityBanner eligibility={eligibility} />
              {eligibility?.eligible && petitioner && (
                <RefundCalculator
                  petitioner={petitioner}
                  eligibility={eligibility}
                  existingClaim={existingClaim}
                  receiptBypass={receiptBypass.bypassed}
                  receiptBypassReason={receiptBypass.reason}
                  customFeeProfile={customFeeProfile}
                  statusCheckError={statusCheckError}
                  onClaimSaved={(claim) => setExistingClaim(claim)}
                />
              )}
            </div>
          </>
        )}
      </main>

      <footer className="no-print border-t border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-[#07080d]/70">
        <div className={`${containerWidthClass} mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400`}>
          <span>
            Students Welfare Association of Bengal (वकालतनामा) · 2023–2027 Cohort
          </span>
          <span className="tabular-nums">
            SC 2026 INSC 1120 (14.10.2026) · Cal HC MAT 268/2026 (23.03.2026)
          </span>
        </div>
      </footer>
    </div>
  );
}
