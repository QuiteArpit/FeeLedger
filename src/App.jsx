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

export default function App() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [authLoading, setAuthLoading] = useState(true);
  const [firebaseUser, setFirebaseUser] = useState(null);
  const [petitioner, setPetitioner] = useState(null);
  const [eligibility, setEligibility] = useState(null);
  const [existingClaim, setExistingClaim] = useState(null);
  const [tab, setTab] = useState('calculator');

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('theme', next ? 'dark' : 'light');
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
        setAuthLoading(false);
        return;
      }
      setAuthLoading(true);
      try {
        const profile = await loadPetitionerProfile(user);
        setPetitioner(profile);
        setEligibility(evaluatePetitionerEligibility(profile));
        const claim = await fetchExistingClaim(user.uid);
        setExistingClaim(claim);
      } finally {
        setAuthLoading(false);
      }
    });
  }, []);

  const role = resolveAdminRole(petitioner);
  const isAdmin = role === 'founder' || role === 'admin';

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header matching vakalatnama.co.in */}
      <header className="no-print sticky top-0 z-30 backdrop-blur-md bg-white/80 dark:bg-[#07080d]/85 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-saffron-500 to-saffron-600 text-white flex items-center justify-center shadow">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <div className="font-display font-bold text-base sm:text-lg tracking-wide text-slate-900 dark:text-white leading-tight">
                FeeLedger
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Students Welfare Association of Bengal · BCREC 2023–27
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <div className="flex items-center bg-slate-100 dark:bg-navy-900 rounded-xl p-1 mr-1">
                <button
                  type="button"
                  onClick={() => setTab('calculator')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                    tab === 'calculator'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" /> Calculator
                </button>
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                    tab === 'admin'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" /> Admin Ledger
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-navy-900"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {firebaseUser && (
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-red-500 inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-8">
        {!isFirebaseConfigured ? (
          <div className="max-w-lg mx-auto mt-10 p-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-sm">
            <h2 className="font-bold text-base mb-1">Firebase Config Missing</h2>
            <p className="text-slate-600 dark:text-slate-300">
              Set <code>VITE_FIREBASE_API_KEY</code>, <code>VITE_FIREBASE_MESSAGING_SENDER_ID</code>, and{' '}
              <code>VITE_FIREBASE_APP_ID</code> in your <code>.env</code> or Vercel Environment Variables.
            </p>
          </div>
        ) : authLoading ? (
          <div className="text-center py-20 text-slate-500 text-sm">
            Verifying your Vakalatnama session...
          </div>
        ) : !firebaseUser ? (
          <LoginCard />
        ) : tab === 'admin' && isAdmin ? (
          <AdminLedger />
        ) : (
          <>
            <EligibilityBanner eligibility={eligibility} />
            {eligibility?.eligible && petitioner && (
              <RefundCalculator
                petitioner={petitioner}
                existingClaim={existingClaim}
                onClaimSaved={(claim) => setExistingClaim(claim)}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
