import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { LogOut, Moon, Sun, Scale, Shield, Calculator } from 'lucide-react';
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
  const [tab, setTab] = useState('calculator');

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('theme', next ? 'dark' : 'light');
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute('content', next ? '#07080d' : '#ffffff');
    });
  };

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthLoading(false);
      return;
    }
    return onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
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
            const token = await user.getIdToken();
            const res = await fetch('/api/claims/whitelist-status', {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (res.ok) {
              const wl = await res.json();
              if (!evalResult.eligible && wl.whitelisted) {
                evalResult = {
                  ...evalResult,
                  eligible: true,
                  whitelisted: true,
                  whitelistReason: wl.entry?.reason || '',
                };
              }
              if (wl.receiptBypass) {
                bypassInfo = {
                  bypassed: true,
                  reason: wl.receiptBypassEntry?.reason || '',
                };
              }
              if (wl.customFeeProfile) {
                customFeeInfo = wl.customFeeProfile;
              }
            }
          } catch {
            // keep defaults if status check fails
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

  const isMaintenance =
    import.meta.env.VITE_MAINTENANCE_MODE === 'true' ||
    (typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('maintenance') === '1');

  const role = resolveAdminRole(petitioner);
  const isAdmin = role === 'founder' || role === 'admin';

  return (
    <div className="min-h-screen min-h-[100dvh] flex flex-col">
      {/* Header matching vakalatnama.co.in */}
      <header className="no-print sticky top-0 z-30 pt-[env(safe-area-inset-top)] backdrop-blur-md bg-white/90 dark:bg-[#07080d]/90 border-b border-slate-200 dark:border-slate-800/80">
        <div className="max-w-5xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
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
                <span className="sm:hidden">SWAB · BCREC 2023–27</span>
                <span className="hidden sm:inline">Students Welfare Association of Bengal · BCREC 2023–27</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {isAdmin && !isMaintenance && (
              <div className="flex items-center bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setTab('calculator')}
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
                  onClick={() => setTab('admin')}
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

            {firebaseUser && !isMaintenance && (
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
        className={`flex-1 max-w-5xl w-full mx-auto px-4 ${
          isMaintenance ? 'py-3 sm:py-4 flex items-center justify-center' : 'py-8'
        }`}
      >
        {isMaintenance ? (
          <MaintenancePage />
        ) : !isFirebaseConfigured ? (
          <div className="max-w-lg mx-auto mt-10 p-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-sm">
            <h2 className="font-bold text-base mb-1">Firebase Config Missing</h2>
            <p className="text-slate-600 dark:text-slate-300">
              Set <code>VITE_FIREBASE_API_KEY</code>, <code>VITE_FIREBASE_MESSAGING_SENDER_ID</code>, and{' '}
              <code>VITE_FIREBASE_APP_ID</code> in your <code>.env</code> or Vercel Environment Variables.
            </p>
          </div>
        ) : authLoading ? (
          <div className="space-y-4 animate-pulse" aria-label="Loading session">
            <div className="h-16 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            <div className="h-20 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
            <div className="h-64 rounded-xl bg-slate-200/70 dark:bg-slate-800/60" />
          </div>
        ) : !firebaseUser ? (
          <LoginCard />
        ) : tab === 'admin' && isAdmin ? (
          <AdminLedger isFounder={role === 'founder'} />
        ) : (
          <>
            <EligibilityBanner eligibility={eligibility} />
            {eligibility?.eligible && petitioner && (
              <RefundCalculator
                petitioner={petitioner}
                eligibility={eligibility}
                existingClaim={existingClaim}
                receiptBypass={receiptBypass.bypassed}
                receiptBypassReason={receiptBypass.reason}
                customFeeProfile={customFeeProfile}
                onClaimSaved={(claim) => setExistingClaim(claim)}
              />
            )}
          </>
        )}
      </main>

      <footer className="no-print border-t border-slate-200 dark:border-slate-800/80 bg-white/70 dark:bg-[#07080d]/70">
        <div className="max-w-5xl mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            Students Welfare Association of Bengal (वकालतनामा) · BCREC 2023–2027 Cohort
          </span>
          <span className="tabular-nums">
            SC 2026 INSC 1120 (14.10.2026) · Cal HC MAT 268/2026 (23.03.2026)
          </span>
        </div>
      </footer>
    </div>
  );
}
