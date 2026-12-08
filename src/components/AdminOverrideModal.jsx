import React from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Search, X } from 'lucide-react';

/**
 * Shared portal modal shell + two-tab switcher for Admin override tools
 * (Whitelist Defaulters, Receipt Bypass, and Custom Fee Concessions).
 */
export function AdminOverrideModal({
  open,
  onClose,
  title,
  subtitle,
  icon: Icon,
  iconClassName = 'text-saffron-500',
  activeTab,
  onTabChange,
  tabs = [],
  loading = false,
  loadingText = 'Loading petitioners from registry...',
  error = '',
  children,
}) {
  if (!open) return null;

  return createPortal(
    <div
      onClick={onClose}
      className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-enter max-w-3xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              {Icon && <Icon className={`w-4 h-4 ${iconClassName}`} />}
              <span>{title}</span>
            </h3>
            {subtitle && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="btn-press p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {tabs.length > 0 && (
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs font-semibold">
            {tabs.map(({ id, label, icon: TabIcon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${
                  activeTab === id
                    ? 'bg-saffron-500 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {TabIcon && <TabIcon className="w-3.5 h-3.5" />}
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> {loadingText}
          </div>
        ) : (
          children
        )}
      </div>
    </div>,
    document.body
  );
}

/**
 * Shared search input used inside AdminOverrideModal.
 */
export function PetitionerSearchInput({ value, onChange, placeholder }) {
  return (
    <div className="relative flex-1 min-w-[200px]">
      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm"
      />
    </div>
  );
}
