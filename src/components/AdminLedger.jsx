import React, { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search, Trash2 } from 'lucide-react';
import { auth } from '../firebase.js';

const STATUS_OPTIONS = ['PENDING', 'ADJUSTED', 'REFUNDED', 'DISPUTED'];
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

export function AdminLedger() {
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [queryText, setQueryText] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  const fetchClaims = async () => {
    setLoading(true);
    setError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/admin/claims', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load claims.');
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

  const updateStatus = async (uid, adjustmentStatus) => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/admin/claims', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ uid, adjustmentStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setClaims((prev) =>
        prev.map((c) => (c.uid === uid ? { ...c, adjustmentStatus } : c))
      );
    } catch (err) {
      alert(err.message);
    }
  };

  const deleteClaim = async (uid, name) => {
    if (!window.confirm(`Reset & delete claim for ${name || uid}? They will be able to re-upload receipts and submit again.`)) {
      return;
    }
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/admin/claims', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ uid }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      setClaims((prev) => prev.filter((c) => c.uid !== uid));
    } catch (err) {
      alert(err.message);
    }
  };

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return claims.filter((c) => {
      if (statusFilter !== 'ALL' && c.adjustmentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.universityRoll || '').toLowerCase().includes(q) ||
        String(c.collegeRoll || '').toLowerCase().includes(q) ||
        String(c.department || '').toLowerCase().includes(q)
      );
    });
  }, [claims, queryText, statusFilter]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, c) => {
        acc.gross += Number(c.grossRefundable || 0);
        acc.adjusted += Number(c.adjustedForSeventhSem || 0);
        acc.net += Number(c.netCashRefundDue || 0);
        if (c.adjustmentStatus === 'ADJUSTED' || c.adjustmentStatus === 'REFUNDED') acc.settled += 1;
        return acc;
      },
      { gross: 0, adjusted: 0, net: 0, settled: 0 }
    );
  }, [filtered]);

  const exportCsv = () => {
    const headers = [
      'Name',
      'University Roll',
      'College Roll',
      'Department',
      'Stream Group',
      'Gross Refundable',
      '7th Sem Adjusted',
      'Net Cash Refund',
      'Adjustment Status',
      'Account Holder Name',
      'Account Number',
      'IFSC',
      'Bank Name',
      'Branch',
      'Account Type',
      'Edited After Parse',
      'Edit Reason',
    ];
    const q = (v) => `"${String(v || '').replace(/"/g, '""')}"`;
    const rows = filtered.map((c) => [
      q(c.name),
      c.universityRoll || '',
      c.collegeRoll || '',
      q(c.department),
      c.branchGroup || '',
      c.grossRefundable || 0,
      c.adjustedForSeventhSem || 0,
      c.netCashRefundDue || 0,
      c.adjustmentStatus || 'PENDING',
      q(c.bankDetails?.accountName),
      q(c.bankDetails?.accountNumber),
      q(c.bankDetails?.ifsc),
      q(c.bankDetails?.bankName),
      q(c.bankDetails?.branch),
      q(c.bankDetails?.accountType),
      c.wasEdited ? 'YES' : 'NO',
      q(c.editReason),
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
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs text-slate-500">Claims Shown</div>
          <div className="text-xl font-bold mt-1">{filtered.length}</div>
        </div>
        <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs text-slate-500">Settled / Adjusted</div>
          <div className="text-xl font-bold text-emerald-500 mt-1">{totals.settled}</div>
        </div>
        <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs text-slate-500">Total 7th Sem Adjusted</div>
          <div className="text-xl font-bold mt-1">{inr(totals.adjusted)}</div>
        </div>
        <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="text-xs text-slate-500">Total Net Cash Refund</div>
          <div className="text-xl font-bold text-saffron-500 mt-1">{inr(totals.net)}</div>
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
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-sm"
          >
            <option value="ALL">All Statuses</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchClaims}
            className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-4 h-4" /> Refresh
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="px-3.5 py-2 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-sm font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-sm">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 dark:bg-navy-900 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Petitioner</th>
              <th className="px-4 py-3">Roll No.</th>
              <th className="px-4 py-3">Branch</th>
              <th className="px-4 py-3">Gross</th>
              <th className="px-4 py-3">Next Sem Adj.</th>
              <th className="px-4 py-3">Net Cash</th>
              <th className="px-4 py-3">Adjustment Status</th>
              <th className="px-4 py-3 text-right">Reset</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                  Loading claims...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                  No claims found.
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.uid}>
                  <td className="px-4 py-3 font-medium">
                    <div>{c.name}</div>
                    <div className="text-xs text-slate-500">{c.email}</div>
                    {c.wasEdited && (
                      <div className="text-[11px] text-amber-500 mt-0.5" title={c.editReason}>
                        Edited: {c.editReason}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div>Uni: {c.universityRoll || '-'}</div>
                    <div className="text-slate-500">Col: {c.collegeRoll || '-'}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">{c.department || c.branchGroup}</td>
                  <td className="px-4 py-3 font-medium">{inr(c.grossRefundable)}</td>
                  <td className="px-4 py-3">{inr(c.adjustedForSeventhSem)}</td>
                  <td className="px-4 py-3 font-bold text-saffron-500">{inr(c.netCashRefundDue)}</td>
                  <td className="px-4 py-3">
                    <select
                      value={c.adjustmentStatus || 'PENDING'}
                      onChange={(e) => updateStatus(c.uid, e.target.value)}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right">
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
    </div>
  );
}
