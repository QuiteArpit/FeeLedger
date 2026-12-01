import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, RefreshCw, Search, Trash2, X, Landmark } from 'lucide-react';
import { auth } from '../firebase.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

async function apiFetch(url, options = {}) {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('API returned non-JSON response. Make sure the API server is running.');
  }
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

export function AdminLedger() {
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [queryText, setQueryText] = useState('');
  const [editFilter, setEditFilter] = useState('ALL');
  const [selectedClaim, setSelectedClaim] = useState(null);

  const fetchClaims = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/api/admin/claims');
      setClaims(data.claims || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchClaims();
  }, []);

  const deleteClaim = async (uid, name) => {
    if (!window.confirm(`Reset & delete claim for ${name || uid}? They will be able to re-upload receipts and submit again.`)) {
      return;
    }
    try {
      await apiFetch('/api/admin/claims', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid }),
      });
      setClaims((prev) => prev.filter((c) => c.uid !== uid));
    } catch (err) {
      alert(err.message);
    }
  };

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return claims.filter((c) => {
      if (editFilter === 'EDITED' && !c.wasEdited) return false;
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.universityRoll || '').toLowerCase().includes(q) ||
        String(c.collegeRoll || '').toLowerCase().includes(q) ||
        String(c.department || '').toLowerCase().includes(q)
      );
    });
  }, [claims, queryText, editFilter]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, c) => {
        acc.gross += Number(c.grossRefundable || 0);
        acc.adjusted += Number(c.adjustedForSeventhSem || 0);
        acc.net += Number(c.netCashRefundDue || 0);
        if (c.wasEdited) acc.edited += 1;
        return acc;
      },
      { gross: 0, adjusted: 0, net: 0, edited: 0 }
    );
  }, [filtered]);

  const exportCsv = () => {
    const headers = [
      'Name',
      'University Roll',
      'College Roll',
      'Department',
      'Stream Group',
      'Gross Excess',
      'Next Sem Adjusted',
      'Net Remainder / Balance',
      'Account Holder Name',
      'Account Number',
      'IFSC',
      'Bank Name',
      'Branch',
      'Account Type',
      'Edited After Parse',
      'Edit Reason',
      'Edited Fields Diff',
      'Submitted At',
    ];
    const q = (v) => {
      const str = String(v || '');
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const formatDiff = (diff = []) =>
      diff
        .map(
          (d) =>
            `Sem ${d.sem}: ${d.changes.map((ch) => `${ch.field} ${ch.from}->${ch.to}`).join(', ')}`
        )
        .join(' | ');
    const rows = filtered.map((c) => [
      q(c.name),
      c.universityRoll || '',
      c.collegeRoll || '',
      q(c.department),
      `${c.branchGroup || ''}${c.isTfw ? ' (TFW)' : ''}`,
      c.grossRefundable || 0,
      c.adjustedForSeventhSem || 0,
      c.netCashRefundDue || 0,
      q(c.bankDetails?.accountName),
      q(c.bankDetails?.accountNumber),
      q(c.bankDetails?.ifsc),
      q(c.bankDetails?.bankName),
      q(c.bankDetails?.branch),
      q(c.bankDetails?.accountType),
      c.wasEdited ? 'YES' : 'NO',
      q(c.editReason),
      q(formatDiff(c.editDiff)),
      q(c.submittedAt),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `feeledger-claims-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Claims Shown</div>
          <div className="tabular-nums text-xl font-bold mt-1">{filtered.length}</div>
        </div>
        <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Manually Edited</div>
          <div className="tabular-nums text-xl font-bold text-amber-500 mt-1">{totals.edited}</div>
        </div>
        <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Next Sem Adj.</div>
          <div className="tabular-nums text-xl font-bold mt-1">{inr(totals.adjusted)}</div>
        </div>
        <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Net Remainder</div>
          <div className="tabular-nums text-xl font-bold text-saffron-500 mt-1">{inr(totals.net)}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search name, roll no, branch..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-sm"
            />
          </div>
          <select
            value={editFilter}
            onChange={(e) => setEditFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-sm"
          >
            <option value="ALL">All Claims</option>
            <option value="EDITED">Edited Only</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchClaims}
            disabled={loading}
            className="btn-press px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="btn-press px-3.5 py-2 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-sm">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-navy-900 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Petitioner</th>
              <th className="px-4 py-3">Roll No.</th>
              <th className="px-4 py-3">Branch</th>
              <th className="px-4 py-3">Gross Excess</th>
              <th className="px-4 py-3">Next Sem Adj.</th>
              <th className="px-4 py-3">Net Remainder / Balance</th>
              <th className="px-4 py-3 text-right">Reset</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="animate-pulse">
                  <td colSpan={7} className="px-4 py-3.5">
                    <div className="h-4 rounded bg-slate-200 dark:bg-slate-800 w-full" />
                  </td>
                </tr>
              ))
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-slate-500 text-sm">
                  <p>No claims match the current filter.</p>
                  {(queryText || editFilter !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setQueryText('');
                        setEditFilter('ALL');
                      }}
                      className="mt-2 text-xs font-semibold text-saffron-500 hover:underline"
                    >
                      Clear filters
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr
                  key={c.uid}
                  onClick={() => setSelectedClaim(c)}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                >
                  <td className="px-4 py-3 font-medium">
                    <div className="text-slate-900 dark:text-white hover:text-saffron-500 transition-colors">
                      {c.name}
                    </div>
                    <div className="text-xs text-slate-500">{c.email}</div>
                    {c.wasEdited && (
                      <div className="text-[11px] text-amber-500 mt-0.5" title={c.editReason}>
                        Edited: {c.editReason}
                        {Array.isArray(c.editDiff) && c.editDiff.length > 0 && (
                          <span className="block text-[10px] text-amber-400/90">
                            {c.editDiff
                              .map(
                                (d) =>
                                  `Sem ${d.sem} (${d.changes
                                    .map((ch) => `${ch.field}: ${ch.from}→${ch.to}`)
                                    .join(', ')})`
                              )
                              .join(' · ')}
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="tabular-nums px-4 py-3 text-xs">
                    <div>Uni: {c.universityRoll || '-'}</div>
                    <div className="text-slate-500">Col: {c.collegeRoll || '-'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {c.department || c.branchGroup}
                    {c.isTfw && (
                      <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                        TFW
                      </span>
                    )}
                  </td>
                  <td className="tabular-nums px-4 py-3 font-bold text-saffron-500">{inr(c.grossRefundable)}</td>
                  <td className="tabular-nums px-4 py-3">{inr(c.adjustedForSeventhSem)}</td>
                  <td className="tabular-nums px-4 py-3 font-semibold text-slate-900 dark:text-white">{inr(c.netCashRefundDue)}</td>
                  <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => deleteClaim(c.uid, c.name)}
                      title="Delete & reset claim so petitioner can re-submit"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Petitioner Full Detail Modal */}
      {selectedClaim &&
        createPortal(
          <div
            onClick={() => setSelectedClaim(null)}
            className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="modal-enter max-w-3xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-2xl space-y-5"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    {selectedClaim.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {selectedClaim.email} · {selectedClaim.department || '-'} ({selectedClaim.branchGroupLabel || selectedClaim.branchGroup})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedClaim(null)}
                  aria-label="Close modal"
                  className="btn-press p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Metadata Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 dark:bg-[#07080d] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div>
                  <span className="block text-slate-500">University Roll</span>
                  <span className="tabular-nums font-semibold text-slate-900 dark:text-white">{selectedClaim.universityRoll || '-'}</span>
                </div>
                <div>
                  <span className="block text-slate-500">College Roll</span>
                  <span className="tabular-nums font-semibold text-slate-900 dark:text-white">{selectedClaim.collegeRoll || '-'}</span>
                </div>
                <div>
                  <span className="block text-slate-500">Fee Stream</span>
                  <span className="font-semibold text-slate-900 dark:text-white">{selectedClaim.branchGroup || '-'}</span>
                </div>
                <div>
                  <span className="block text-slate-500">Submitted</span>
                  <span className="tabular-nums font-semibold text-slate-900 dark:text-white">
                    {selectedClaim.submittedAt ? new Date(selectedClaim.submittedAt).toLocaleDateString('en-IN') : '-'}
                  </span>
                </div>
              </div>

              {/* Settlement Totals */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl bg-saffron-600 text-white p-3.5">
                  <div className="text-saffron-100">Total Excess Amount</div>
                  <div className="tabular-nums text-lg font-extrabold mt-0.5">{inr(selectedClaim.grossRefundable)}</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                  <div className="text-slate-500">
                    {selectedClaim.adjustedSem ? `${selectedClaim.adjustedSem}th Sem Adjustment` : 'Next Sem Adjustment'}
                  </div>
                  <div className="tabular-nums text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {inr(selectedClaim.adjustedForSeventhSem)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                  <div className="text-slate-500">Net Remainder / Balance</div>
                  <div className="tabular-nums text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                    {inr(selectedClaim.netCashRefundDue)}
                  </div>
                </div>
              </div>

              {/* Edit Audit Notice */}
              {selectedClaim.wasEdited && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs space-y-1">
                  <div className="font-bold text-amber-600 dark:text-amber-400">
                    Edited After PDF Parse — Reason: {selectedClaim.editReason || 'Not specified'}
                  </div>
                  {Array.isArray(selectedClaim.editDiff) && selectedClaim.editDiff.length > 0 && (
                    <div className="text-slate-700 dark:text-slate-300 tabular-nums">
                      {selectedClaim.editDiff
                        .map((d) => `Sem ${d.sem}: ${d.changes.map((ch) => `${ch.field} ${ch.from} → ${ch.to}`).join(', ')}`)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Semester-Wise Breakdown */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-navy-900 uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Sem</th>
                      <th className="px-3 py-2">Original</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Paid</th>
                      <th className="px-3 py-2">Fine</th>
                      <th className="px-3 py-2">Arrear</th>
                      <th className="px-3 py-2 text-right">Excess</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(selectedClaim.breakdown || []).map((b) => (
                      <tr key={b.sem}>
                        <td className="px-3 py-2 font-semibold">{b.label}</td>
                        <td className="tabular-nums px-3 py-2">{inr(b.originalFee)}</td>
                        <td className="px-3 py-2">{String(b.status || '').replace('_', ' ')}</td>
                        <td className="tabular-nums px-3 py-2">{inr(b.actualPaid)}</td>
                        <td className="tabular-nums px-3 py-2">{inr(b.finePaid)}</td>
                        <td className="tabular-nums px-3 py-2">{inr(b.arrearPaid || 0)}</td>
                        <td className="tabular-nums px-3 py-2 text-right font-bold text-saffron-500">
                          {inr(b.totalRefundable)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Bank Account Details */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-3">
                  <Landmark className="w-3.5 h-3.5 text-saffron-500" />
                  Bank Disbursement Details
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="block text-slate-500">Account Holder</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{selectedClaim.bankDetails?.accountName || '-'}</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Account Number</span>
                    <span className="tabular-nums font-semibold text-slate-900 dark:text-white">{selectedClaim.bankDetails?.accountNumber || '-'}</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">IFSC Code</span>
                    <span className="tabular-nums font-semibold text-slate-900 dark:text-white">{selectedClaim.bankDetails?.ifsc || '-'}</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Bank Name</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{selectedClaim.bankDetails?.bankName || '-'}</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Branch</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{selectedClaim.bankDetails?.branch || '-'}</span>
                  </div>
                  <div>
                    <span className="block text-slate-500">Account Type</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{selectedClaim.bankDetails?.accountType || '-'}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
