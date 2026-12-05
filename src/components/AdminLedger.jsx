import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileCheck2,
  FileDown,
  Landmark,
  Layers,
  List,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { auth } from '../firebase.js';
import {
  SEMESTERS,
  STREAM_GROUPS,
  computeCustomSemesterFees,
  formatDepartmentAbbrev,
} from '../constants/feeTables.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const getClaimTotalFine = (c) =>
  (c?.breakdown || []).reduce((sum, b) => sum + Number(b?.finePaid || 0), 0);

const formatDiff = (diff = []) =>
  diff
    .map(
      (d) =>
        `Sem ${d.sem}: ${d.changes.map((ch) => `${ch.field} ${ch.from}->${ch.to}`).join(', ')}`
    )
    .join(' | ');

const CSV_COLUMNS = [
  { key: 'name', label: 'Name', group: 'Student Info', getValue: (c) => c.name || '' },
  { key: 'universityRoll', label: 'University Roll', group: 'Student Info', getValue: (c) => c.universityRoll || '' },
  { key: 'collegeRoll', label: 'College Roll', group: 'Student Info', getValue: (c) => c.collegeRoll || '' },
  { key: 'email', label: 'Email', group: 'Student Info', getValue: (c) => c.email || '' },
  { key: 'phone', label: 'Phone', group: 'Student Info', getValue: (c) => c.phone || '' },
  { key: 'department', label: 'Department', group: 'Student Info', getValue: (c) => c.department || '' },
  {
    key: 'branchGroup',
    label: 'Stream Group',
    group: 'Student Info',
    getValue: (c) =>
      `${STREAM_GROUPS[c.branchGroup]?.label || c.branchGroup || ''}${c.isTfw ? ' (TFW)' : ''}`,
  },
  { key: 'isTfw', label: 'TFW Status', group: 'Student Info', getValue: (c) => (c.isTfw ? 'Yes' : 'No') },
  { key: 'petitionGroup', label: 'WPA Group', group: 'Student Info', getValue: (c) => c.petitionGroup || '' },
  { key: 'caseSerialNumber', label: 'Case Serial', group: 'Student Info', getValue: (c) => c.caseSerialNumber || '' },
  { key: 'totalFine', label: 'Total Fine', group: 'Fee & Refund', getValue: (c) => getClaimTotalFine(c), numeric: true },
  { key: 'grossRefundable', label: 'Gross Excess', group: 'Fee & Refund', getValue: (c) => c.grossRefundable || 0, numeric: true },
  { key: 'adjustedForSeventhSem', label: 'Next Sem Adjusted', group: 'Fee & Refund', getValue: (c) => c.adjustedForSeventhSem || 0, numeric: true },
  { key: 'netCashRefundDue', label: 'Net Remainder / Balance', group: 'Fee & Refund', getValue: (c) => c.netCashRefundDue || 0, numeric: true },
  { key: 'accountName', label: 'Account Holder Name', group: 'Bank Details', getValue: (c) => c.bankDetails?.accountName || '' },
  { key: 'accountNumber', label: 'Account Number', group: 'Bank Details', getValue: (c) => c.bankDetails?.accountNumber || '' },
  { key: 'ifsc', label: 'IFSC', group: 'Bank Details', getValue: (c) => c.bankDetails?.ifsc || '' },
  { key: 'bankName', label: 'Bank Name', group: 'Bank Details', getValue: (c) => c.bankDetails?.bankName || '' },
  { key: 'branch', label: 'Branch', group: 'Bank Details', getValue: (c) => c.bankDetails?.branch || '' },
  { key: 'accountType', label: 'Account Type', group: 'Bank Details', getValue: (c) => c.bankDetails?.accountType || '' },
  { key: 'wasEdited', label: 'Edited After Parse', group: 'Audit & Meta', getValue: (c) => (c.wasEdited ? 'YES' : 'NO') },
  { key: 'editReason', label: 'Edit Reason', group: 'Audit & Meta', getValue: (c) => c.editReason || '' },
  { key: 'editDiff', label: 'Edited Fields Diff', group: 'Audit & Meta', getValue: (c) => formatDiff(c.editDiff) },
  { key: 'submittedAt', label: 'Submitted At', group: 'Audit & Meta', getValue: (c) => c.submittedAt || '' },
];

const DEFAULT_CSV_KEYS = CSV_COLUMNS.map((col) => col.key);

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

export function AdminLedger({ isFounder = false }) {
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [queryText, setQueryText] = useState('');
  const [editFilter, setEditFilter] = useState('ALL');
  const [phaseFilter, setPhaseFilter] = useState('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [tfwFilter, setTfwFilter] = useState('ALL');
  const [viewMode, setViewMode] = useState('LIST'); // 'LIST' | 'PHASE' | 'CATEGORY'
  const [expandedGroup, setExpandedGroup] = useState(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedClaim, setSelectedClaim] = useState(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [selectedCsvKeys, setSelectedCsvKeys] = useState(DEFAULT_CSV_KEYS);

  // Founder-only Defaulter Whitelist state
  const [showWhitelistModal, setShowWhitelistModal] = useState(false);
  const [wlLoading, setWlLoading] = useState(false);
  const [wlSaving, setWlSaving] = useState(false);
  const [wlError, setWlError] = useState('');
  const [wlTab, setWlTab] = useState('ADD'); // 'ADD' | 'LIST'
  const [wlSearch, setWlSearch] = useState('');
  const [wlReason, setWlReason] = useState('');
  const [defaulters, setDefaulters] = useState([]);
  const [whitelistEntries, setWhitelistEntries] = useState([]);
  const [selectedDefaulterIds, setSelectedDefaulterIds] = useState([]);

  // Admin & Founder Receipt Bypass state
  const [showBypassModal, setShowBypassModal] = useState(false);
  const [bpLoading, setBpLoading] = useState(false);
  const [bpSaving, setBpSaving] = useState(false);
  const [bpError, setBpError] = useState('');
  const [bpTab, setBpTab] = useState('ADD'); // 'ADD' | 'LIST'
  const [bpSearch, setBpSearch] = useState('');
  const [bpReason, setBpReason] = useState('');
  const [bpPetitioners, setBpPetitioners] = useState([]);
  const [bpEntries, setBpEntries] = useState([]);
  const [selectedBpIds, setSelectedBpIds] = useState([]);

  // Admin & Founder Custom Fees / Concession state
  const [showCustomFeeModal, setShowCustomFeeModal] = useState(false);
  const [cfLoading, setCfLoading] = useState(false);
  const [cfSaving, setCfSaving] = useState(false);
  const [cfError, setCfError] = useState('');
  const [cfTab, setCfTab] = useState('CONFIGURE'); // 'CONFIGURE' | 'LIST'
  const [cfSearch, setCfSearch] = useState('');
  const [cfPetitioners, setCfPetitioners] = useState([]);
  const [cfEntries, setCfEntries] = useState([]);
  const [cfSelectedPetitioner, setCfSelectedPetitioner] = useState(null);
  const [cfWaiverPct, setCfWaiverPct] = useState('0');
  const [cfFromSem, setCfFromSem] = useState(2);
  const [cfFlatDiscount, setCfFlatDiscount] = useState('0');
  const [cfDiscountScope, setCfDiscountScope] = useState('BOTH');
  const [cfSemOverrides, setCfSemOverrides] = useState({});
  const [cfNote, setCfNote] = useState('');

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

  const filterOptions = useMemo(() => {
    const phases = new Set();
    const depts = new Set();
    for (const c of claims) {
      phases.add(c.petitionGroup || 'Unassigned');
      depts.add(formatDepartmentAbbrev(c.department || c.branchGroup || '-'));
    }
    return {
      phases: Array.from(phases).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      depts: Array.from(depts).sort(),
    };
  }, [claims]);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return claims.filter((c) => {
      if (editFilter === 'EDITED' && !c.wasEdited) return false;
      const phase = c.petitionGroup || 'Unassigned';
      if (phaseFilter !== 'ALL' && phase !== phaseFilter) return false;
      const dept = formatDepartmentAbbrev(c.department || c.branchGroup || '-');
      if (deptFilter !== 'ALL' && dept !== deptFilter) return false;
      if (tfwFilter === 'TFW' && !c.isTfw) return false;
      if (tfwFilter === 'REGULAR' && c.isTfw) return false;
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.universityRoll || '').toLowerCase().includes(q) ||
        String(c.collegeRoll || '').toLowerCase().includes(q) ||
        String(c.department || '').toLowerCase().includes(q) ||
        String(c.petitionGroup || '').toLowerCase().includes(q)
      );
    });
  }, [claims, queryText, editFilter, phaseFilter, deptFilter, tfwFilter]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, c) => {
        acc.fine += getClaimTotalFine(c);
        acc.gross += Number(c.grossRefundable || 0);
        acc.adjusted += Number(c.adjustedForSeventhSem || 0);
        acc.net += Number(c.netCashRefundDue || 0);
        if (c.wasEdited) acc.edited += 1;
        return acc;
      },
      { fine: 0, gross: 0, adjusted: 0, net: 0, edited: 0 }
    );
  }, [filtered]);

  const groupedSummary = useMemo(() => {
    if (viewMode === 'LIST') return [];
    const map = new Map();
    for (const c of filtered) {
      const key =
        viewMode === 'PHASE'
          ? c.petitionGroup || 'Unassigned'
          : `${formatDepartmentAbbrev(c.department || c.branchGroup || '-')} · ${
              c.isTfw ? 'TFW' : 'Regular'
            }`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          claims: [],
          count: 0,
          edited: 0,
          tfwCount: 0,
          fine: 0,
          gross: 0,
          adjusted: 0,
          net: 0,
        });
      }
      const g = map.get(key);
      g.claims.push(c);
      g.count += 1;
      if (c.wasEdited) g.edited += 1;
      if (c.isTfw) g.tfwCount += 1;
      g.fine += getClaimTotalFine(c);
      g.gross += Number(c.grossRefundable || 0);
      g.adjusted += Number(c.adjustedForSeventhSem || 0);
      g.net += Number(c.netCashRefundDue || 0);
    }
    return Array.from(map.values()).sort((a, b) =>
      a.key.localeCompare(b.key, undefined, { numeric: true })
    );
  }, [filtered, viewMode]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  useEffect(() => {
    setPage(1);
    setExpandedGroup(null);
  }, [queryText, editFilter, phaseFilter, deptFilter, tfwFilter, pageSize, viewMode]);

  const hasActiveFilters =
    Boolean(queryText) ||
    editFilter !== 'ALL' ||
    phaseFilter !== 'ALL' ||
    deptFilter !== 'ALL' ||
    tfwFilter !== 'ALL';

  const clearAllFilters = () => {
    setQueryText('');
    setEditFilter('ALL');
    setPhaseFilter('ALL');
    setDeptFilter('ALL');
    setTfwFilter('ALL');
  };

  const handleDownloadClaimPdf = async (claim) => {
    if (!claim || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const { downloadOfficialClaimPdf } = await import('../utils/claimPdfGenerator.js');
      downloadOfficialClaimPdf({
        petitioner: claim,
        summary: claim,
        existingClaim: claim,
        bank: claim.bankDetails || {},
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const openWhitelistModal = async () => {
    setShowWhitelistModal(true);
    setWlError('');
    setWlLoading(true);
    try {
      const data = await apiFetch('/api/admin/whitelist?includeDefaulters=1');
      setWhitelistEntries(data.whitelist || []);
      setDefaulters(data.defaulters || []);
    } catch (err) {
      setWlError(err.message);
    } finally {
      setWlLoading(false);
    }
  };

  const filteredDefaulters = useMemo(() => {
    const q = wlSearch.trim().toLowerCase();
    return defaulters.filter((d) => {
      if (d.alreadyWhitelisted) return false;
      if (!q) return true;
      return (
        String(d.name || '').toLowerCase().includes(q) ||
        String(d.collegeRoll || '').toLowerCase().includes(q) ||
        String(d.universityRoll || '').toLowerCase().includes(q) ||
        String(d.email || '').toLowerCase().includes(q) ||
        String(d.department || '').toLowerCase().includes(q) ||
        String(d.petitionGroup || '').toLowerCase().includes(q)
      );
    });
  }, [defaulters, wlSearch]);

  const toggleDefaulterSelect = (id) => {
    setSelectedDefaulterIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleWhitelistSelected = async () => {
    const chosen = filteredDefaulters.filter((d) => selectedDefaulterIds.includes(d.id));
    if (chosen.length === 0 || wlSaving) return;
    setWlSaving(true);
    setWlError('');
    try {
      await apiFetch('/api/admin/whitelist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ petitioners: chosen, reason: wlReason.trim() }),
      });
      setSelectedDefaulterIds([]);
      setWlReason('');
      const refreshed = await apiFetch('/api/admin/whitelist?includeDefaulters=1');
      setWhitelistEntries(refreshed.whitelist || []);
      setDefaulters(refreshed.defaulters || []);
      setWlTab('LIST');
    } catch (err) {
      setWlError(err.message);
    } finally {
      setWlSaving(false);
    }
  };

  const handleRemoveWhitelist = async (id, name) => {
    if (!window.confirm(`Remove ${name || id} from the defaulter whitelist?`)) return;
    setWlError('');
    try {
      await apiFetch('/api/admin/whitelist', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const refreshed = await apiFetch('/api/admin/whitelist?includeDefaulters=1');
      setWhitelistEntries(refreshed.whitelist || []);
      setDefaulters(refreshed.defaulters || []);
    } catch (err) {
      setWlError(err.message);
    }
  };

  const openBypassModal = async () => {
    setShowBypassModal(true);
    setBpError('');
    setBpLoading(true);
    try {
      const data = await apiFetch('/api/admin/receipt-bypass?includePetitioners=1');
      setBpEntries(data.bypassList || []);
      setBpPetitioners(data.petitioners || []);
    } catch (err) {
      setBpError(err.message);
    } finally {
      setBpLoading(false);
    }
  };

  const filteredBpPetitioners = useMemo(() => {
    const q = bpSearch.trim().toLowerCase();
    return bpPetitioners.filter((p) => {
      if (p.alreadyBypassed) return false;
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.collegeRoll || '').toLowerCase().includes(q) ||
        String(p.universityRoll || '').toLowerCase().includes(q) ||
        String(p.email || '').toLowerCase().includes(q) ||
        String(p.department || '').toLowerCase().includes(q) ||
        String(p.petitionGroup || '').toLowerCase().includes(q)
      );
    });
  }, [bpPetitioners, bpSearch]);

  const toggleBpSelect = (id) => {
    setSelectedBpIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAddBypassSelected = async () => {
    const chosen = filteredBpPetitioners.filter((p) => selectedBpIds.includes(p.id));
    if (chosen.length === 0 || bpSaving) return;
    setBpSaving(true);
    setBpError('');
    try {
      await apiFetch('/api/admin/receipt-bypass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ petitioners: chosen, reason: bpReason.trim() }),
      });
      setSelectedBpIds([]);
      setBpReason('');
      const refreshed = await apiFetch('/api/admin/receipt-bypass?includePetitioners=1');
      setBpEntries(refreshed.bypassList || []);
      setBpPetitioners(refreshed.petitioners || []);
      setBpTab('LIST');
    } catch (err) {
      setBpError(err.message);
    } finally {
      setBpSaving(false);
    }
  };

  const handleRemoveBypass = async (id, name) => {
    if (!window.confirm(`Remove ${name || id} from the receipt bypass list?`)) return;
    setBpError('');
    try {
      await apiFetch('/api/admin/receipt-bypass', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const refreshed = await apiFetch('/api/admin/receipt-bypass?includePetitioners=1');
      setBpEntries(refreshed.bypassList || []);
      setBpPetitioners(refreshed.petitioners || []);
    } catch (err) {
      setBpError(err.message);
    }
  };

  const openCustomFeeModal = async () => {
    setShowCustomFeeModal(true);
    setCfError('');
    setCfLoading(true);
    try {
      const data = await apiFetch('/api/admin/custom-fees?includePetitioners=1');
      setCfEntries(data.customFeesList || []);
      setCfPetitioners(data.petitioners || []);
    } catch (err) {
      setCfError(err.message);
    } finally {
      setCfLoading(false);
    }
  };

  const filteredCfPetitioners = useMemo(() => {
    const q = cfSearch.trim().toLowerCase();
    return cfPetitioners.filter((p) => {
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.collegeRoll || '').toLowerCase().includes(q) ||
        String(p.universityRoll || '').toLowerCase().includes(q) ||
        String(p.email || '').toLowerCase().includes(q) ||
        String(p.department || '').toLowerCase().includes(q)
      );
    });
  }, [cfPetitioners, cfSearch]);

  const cfPreviewFees = useMemo(() => {
    if (!cfSelectedPetitioner) return null;
    const bg = cfSelectedPetitioner.branchGroup || 'GROUP_A';
    return computeCustomSemesterFees(bg, {
      waiverPct: Number(cfWaiverPct) || 0,
      fromSem: Number(cfFromSem) || 2,
      flatDiscount: Number(cfFlatDiscount) || 0,
      discountScope: cfDiscountScope,
      semOverrides: cfSemOverrides,
    });
  }, [cfSelectedPetitioner, cfWaiverPct, cfFromSem, cfFlatDiscount, cfDiscountScope, cfSemOverrides]);

  const handleSaveCustomFee = async () => {
    if (!cfSelectedPetitioner || cfSaving) return;
    setCfSaving(true);
    setCfError('');
    try {
      await apiFetch('/api/admin/custom-fees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          petitioner: cfSelectedPetitioner,
          waiverPct: Number(cfWaiverPct) || 0,
          fromSem: Number(cfFromSem) || 2,
          flatDiscount: Number(cfFlatDiscount) || 0,
          discountScope: cfDiscountScope,
          semOverrides: cfSemOverrides,
          note: cfNote.trim(),
        }),
      });
      const refreshed = await apiFetch('/api/admin/custom-fees?includePetitioners=1');
      setCfEntries(refreshed.customFeesList || []);
      setCfPetitioners(refreshed.petitioners || []);
      setCfTab('LIST');
    } catch (err) {
      setCfError(err.message);
    } finally {
      setCfSaving(false);
    }
  };

  const handleRemoveCustomFee = async (id, name) => {
    if (!window.confirm(`Remove custom fee concession for ${name || id}?`)) return;
    setCfError('');
    try {
      await apiFetch('/api/admin/custom-fees', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const refreshed = await apiFetch('/api/admin/custom-fees?includePetitioners=1');
      setCfEntries(refreshed.customFeesList || []);
      setCfPetitioners(refreshed.petitioners || []);
    } catch (err) {
      setCfError(err.message);
    }
  };

  const toggleCsvKey = (key) => {
    setSelectedCsvKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const exportCsv = () => {
    const activeCols = CSV_COLUMNS.filter((col) => selectedCsvKeys.includes(col.key));
    if (activeCols.length === 0) return;

    const q = (v) => {
      const str = String(v ?? '');
      const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
      return `"${safe.replace(/"/g, '""')}"`;
    };

    const headers = activeCols.map((col) => q(col.label));
    const rows = filtered.map((c) =>
      activeCols.map((col) => {
        const val = col.getValue(c);
        return col.numeric ? Number(val || 0) : q(val);
      })
    );
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `feeledger-claims-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setShowCsvModal(false);
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Claims Shown</div>
          <div className="tabular-nums text-xl font-bold mt-1">{filtered.length}</div>
        </div>
        <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Manually Edited</div>
          <div className="tabular-nums text-xl font-bold text-amber-500 mt-1">{totals.edited}</div>
        </div>
        <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Total Late Fine</div>
          <div className="tabular-nums text-xl font-bold text-rose-500 mt-1">{inr(totals.fine)}</div>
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

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder="Search name, roll, branch, WPA..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-sm"
              />
            </div>
            <select
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value)}
              aria-label="Filter by WPA Petition Group"
              className="px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm"
            >
              <option value="ALL">All WPA Groups</option>
              {filterOptions.phases.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by Department"
              className="px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm"
            >
              <option value="ALL">All Departments</option>
              {filterOptions.depts.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              value={tfwFilter}
              onChange={(e) => setTfwFilter(e.target.value)}
              aria-label="Filter by TFW Category"
              className="px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm"
            >
              <option value="ALL">All Categories</option>
              <option value="TFW">TFW Only</option>
              <option value="REGULAR">Regular Only</option>
            </select>
            <select
              value={editFilter}
              onChange={(e) => setEditFilter(e.target.value)}
              aria-label="Filter by Edit Status"
              className="px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm"
            >
              <option value="ALL">All Claims</option>
              <option value="EDITED">Edited Only</option>
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2.5 py-2 rounded-xl text-xs font-semibold text-saffron-500 hover:bg-saffron-500/10"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-navy-900 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setViewMode('LIST')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-colors ${
                  viewMode === 'LIST'
                    ? 'bg-saffron-500 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <List className="w-3.5 h-3.5" /> List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('PHASE')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-colors ${
                  viewMode === 'PHASE'
                    ? 'bg-saffron-500 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> WPA Phase
              </button>
              <button
                type="button"
                onClick={() => setViewMode('CATEGORY')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg transition-colors ${
                  viewMode === 'CATEGORY'
                    ? 'bg-saffron-500 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> Dept / TFW
              </button>
            </div>
            <button
              type="button"
              onClick={openCustomFeeModal}
              className="btn-press px-3 py-2 rounded-lg border border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-300 hover:bg-violet-500/20 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Custom Fees
            </button>
            <button
              type="button"
              onClick={openBypassModal}
              className="btn-press px-3 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <FileCheck2 className="w-3.5 h-3.5" /> Receipt Bypass
            </button>
            {isFounder && (
              <button
                type="button"
                onClick={openWhitelistModal}
                className="btn-press px-3 py-2 rounded-lg border border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Whitelist Defaulters
              </button>
            )}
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
              onClick={() => setShowCsvModal(true)}
              className="btn-press px-3.5 py-2 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-sm">
          {error}
        </div>
      )}

      {viewMode === 'LIST' ? (
        <>
          <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-navy-900 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Petitioner</th>
                  <th className="px-4 py-3">Roll No.</th>
                  <th className="px-4 py-3">Branch</th>
                  <th className="px-4 py-3">Total Fine</th>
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
                      <td colSpan={8} className="px-4 py-3.5">
                        <div className="h-4 rounded bg-slate-200 dark:bg-slate-800 w-full" />
                      </td>
                    </tr>
                  ))
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500 text-sm">
                      <p>No claims match the current filter.</p>
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={clearAllFilters}
                          className="mt-2 text-xs font-semibold text-saffron-500 hover:underline"
                        >
                          Clear filters
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  paginated.map((c) => (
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
                        <div>{c.department || c.branchGroup}</div>
                        <div className="flex items-center gap-1 mt-0.5">
                          {c.petitionGroup && (
                            <span className="text-[10px] text-slate-500">{c.petitionGroup}</span>
                          )}
                          {c.isTfw && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                              TFW
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="tabular-nums px-4 py-3 font-semibold text-rose-500">
                        {inr(getClaimTotalFine(c))}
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

          {/* Pagination Bar */}
          {!loading && filtered.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-2">
                <span className="tabular-nums">
                  Showing {(currentPage - 1) * pageSize + 1}–
                  {Math.min(currentPage * pageSize, filtered.length)} of {filtered.length} claims
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  aria-label="Rows per page"
                  className="px-2 py-1 rounded-lg bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200"
                >
                  {[10, 20, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n} / page
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="btn-press inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0c101a] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed font-semibold"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </button>
                <span className="tabular-nums px-2 font-semibold text-slate-800 dark:text-slate-200">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="btn-press inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0c101a] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed font-semibold"
                >
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        /* Categorical / WPA Phase Division View */
        <div className="space-y-3">
          {groupedSummary.length === 0 ? (
            <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-slate-500 text-sm">
              <p>No claims match the current filter.</p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="mt-2 text-xs font-semibold text-saffron-500 hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            groupedSummary.map((g) => {
              const isOpen = expandedGroup === g.key;
              return (
                <div
                  key={g.key}
                  className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                >
                  <div
                    onClick={() => setExpandedGroup(isOpen ? null : g.key)}
                    className="cursor-pointer px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-2.5">
                      <ChevronDown
                        className={`w-4 h-4 text-slate-400 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                          <span>{g.key}</span>
                          <span className="tabular-nums text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {g.count} {g.count === 1 ? 'claim' : 'claims'}
                          </span>
                          {g.edited > 0 && (
                            <span className="tabular-nums text-[11px] font-semibold text-amber-500">
                              {g.edited} edited
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs">
                      <div>
                        <span className="text-slate-500 block">Total Fine</span>
                        <span className="tabular-nums font-semibold text-rose-500">{inr(g.fine)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Gross Excess</span>
                        <span className="tabular-nums font-bold text-saffron-500">{inr(g.gross)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Next Sem Adj.</span>
                        <span className="tabular-nums font-semibold">{inr(g.adjusted)}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Net Remainder</span>
                        <span className="tabular-nums font-bold text-slate-900 dark:text-white">
                          {inr(g.net)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (viewMode === 'PHASE') {
                            setPhaseFilter(g.key);
                          } else {
                            const [deptPart, catPart] = g.key.split(' · ');
                            setDeptFilter(deptPart);
                            setTfwFilter(catPart === 'TFW' ? 'TFW' : 'REGULAR');
                          }
                          setViewMode('LIST');
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Filter &amp; List
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 dark:bg-navy-900 uppercase text-slate-500">
                          <tr>
                            <th className="px-4 py-2">Petitioner</th>
                            <th className="px-4 py-2">Roll No.</th>
                            <th className="px-4 py-2">Branch</th>
                            <th className="px-4 py-2">Total Fine</th>
                            <th className="px-4 py-2">Gross Excess</th>
                            <th className="px-4 py-2 text-right">Net Remainder</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {g.claims.map((c) => (
                            <tr
                              key={c.uid}
                              onClick={() => setSelectedClaim(c)}
                              className="cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                            >
                              <td className="px-4 py-2 font-medium text-slate-900 dark:text-white">
                                {c.name}
                              </td>
                              <td className="tabular-nums px-4 py-2">
                                {c.universityRoll || c.collegeRoll || '-'}
                              </td>
                              <td className="px-4 py-2">
                                {formatDepartmentAbbrev(c.department || c.branchGroup)}
                                {c.isTfw ? ' (TFW)' : ''}
                              </td>
                              <td className="tabular-nums px-4 py-2 text-rose-500 font-semibold">
                                {inr(getClaimTotalFine(c))}
                              </td>
                              <td className="tabular-nums px-4 py-2 text-saffron-500 font-bold">
                                {inr(c.grossRefundable)}
                              </td>
                              <td className="tabular-nums px-4 py-2 text-right font-semibold">
                                {inr(c.netCashRefundDue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Admin & Founder Custom Fees / Concession Modal */}
      {showCustomFeeModal &&
        createPortal(
          <div
            onClick={() => setShowCustomFeeModal(false)}
            className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="modal-enter max-w-3xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-violet-500" />
                    <span>Custom Fee Concessions &amp; Partial Waivers</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure partial tuition waivers (e.g. 20% off, 50% off from 3rd Sem) or per-semester Original Fee overrides.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCustomFeeModal(false)}
                  aria-label="Close custom fee modal"
                  className="btn-press p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCfTab('CONFIGURE')}
                  className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${
                    cfTab === 'CONFIGURE'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" /> Configure Petitioner
                </button>
                <button
                  type="button"
                  onClick={() => setCfTab('LIST')}
                  className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${
                    cfTab === 'LIST'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Configured ({cfEntries.length})
                </button>
              </div>

              {cfError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs">
                  {cfError}
                </div>
              )}

              {cfLoading ? (
                <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading petitioners from registry...
                </div>
              ) : cfTab === 'CONFIGURE' ? (
                <div className="space-y-4">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={cfSearch}
                      onChange={(e) => setCfSearch(e.target.value)}
                      placeholder="Search petitioner by name, roll no, email, branch..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm"
                    />
                  </div>

                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl max-h-44 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredCfPetitioners.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No matching petitioners found.
                      </div>
                    ) : (
                      filteredCfPetitioners.slice(0, 60).map((p) => {
                        const isSel = cfSelectedPetitioner?.id === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setCfSelectedPetitioner(p);
                              const existing = cfEntries.find(
                                (e) => e.id === p.id || e.uid === p.uid
                              );
                              setCfWaiverPct(String(existing?.waiverPct ?? 0));
                              setCfFromSem(Number(existing?.fromSem ?? 2));
                              setCfFlatDiscount(String(existing?.flatDiscount ?? 0));
                              setCfDiscountScope(existing?.discountScope || 'BOTH');
                              const normalizedOv = {};
                              if (existing?.semOverrides && typeof existing.semOverrides === 'object') {
                                for (const [k, v] of Object.entries(existing.semOverrides)) {
                                  normalizedOv[k] =
                                    v && typeof v === 'object' ? v : { original: String(v ?? '') };
                                }
                              }
                              setCfSemOverrides(normalizedOv);
                              setCfNote(existing?.note || '');
                            }}
                            className={`w-full text-left px-3.5 py-2 text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-white/[0.03] ${
                              isSel ? 'bg-violet-500/10' : ''
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-white truncate">
                                {p.name}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {p.collegeRoll || p.universityRoll || '-'} · {p.email || '-'} ·{' '}
                                {formatDepartmentAbbrev(p.department || '-')}
                              </div>
                            </div>
                            <span className="text-[10px] font-semibold text-slate-500 shrink-0">
                              {STREAM_GROUPS[p.branchGroup]?.label}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {cfSelectedPetitioner && (
                    <div className="space-y-3 border border-violet-500/30 bg-violet-500/[0.04] rounded-xl p-4">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        Selected: {cfSelectedPetitioner.name} (
                        {cfSelectedPetitioner.collegeRoll || cfSelectedPetitioner.universityRoll || '-'})
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label className="block text-slate-500 mb-1">Tuition Waiver (%)</label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={cfWaiverPct}
                            onChange={(e) => setCfWaiverPct(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Effective From Sem</label>
                          <select
                            value={cfFromSem}
                            onChange={(e) => setCfFromSem(Number(e.target.value))}
                            className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                          >
                            {SEMESTERS.map((s) => (
                              <option key={s.sem} value={s.sem}>
                                {s.label} onward
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Flat Tuition Discount (₹)</label>
                          <input
                            type="number"
                            min="0"
                            value={cfFlatDiscount}
                            onChange={(e) => setCfFlatDiscount(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-500 mb-1">Apply Discount To</label>
                          <select
                            value={cfDiscountScope}
                            onChange={(e) => setCfDiscountScope(e.target.value)}
                            className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                          >
                            <option value="BOTH">Both Original &amp; Revised</option>
                            <option value="ORIGINAL_ONLY">Original Fee Only</option>
                            <option value="REVISED_ONLY">Revised Fee Only</option>
                          </select>
                        </div>
                      </div>

                      {cfPreviewFees && (
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-[11px] font-semibold text-slate-500">
                              Computed Original &amp; Revised Fee Baseline (2nd–8th Sem — editable per semester)
                            </span>
                            {Object.keys(cfSemOverrides).length > 0 && (
                              <button
                                type="button"
                                onClick={() => setCfSemOverrides({})}
                                className="text-[11px] font-semibold text-violet-500 hover:underline"
                              >
                                Clear Overrides
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                            {SEMESTERS.map(({ sem, label }) => {
                              const rawOv = cfSemOverrides[sem] ?? cfSemOverrides[String(sem)] ?? {};
                              const origOv = typeof rawOv === 'object' ? rawOv.original ?? '' : rawOv;
                              const revOv = typeof rawOv === 'object' ? rawOv.revised ?? '' : '';
                              return (
                                <div
                                  key={sem}
                                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#07080d] p-2 space-y-1.5"
                                >
                                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                    {label}
                                  </div>
                                  <div>
                                    <div className="text-[10px] text-slate-500">
                                      Original (Active: {inr(cfPreviewFees[sem].original)})
                                    </div>
                                    <input
                                      type="number"
                                      min="0"
                                      placeholder={String(cfPreviewFees[sem].original)}
                                      value={origOv}
                                      onChange={(e) =>
                                        setCfSemOverrides((prev) => ({
                                          ...prev,
                                          [sem]: {
                                            ...(typeof prev[sem] === 'object' ? prev[sem] : {}),
                                            original: e.target.value,
                                          },
                                        }))
                                      }
                                      className="w-full text-xs font-bold bg-transparent border-b border-slate-300 dark:border-slate-700 focus:outline-none focus:border-violet-500 tabular-nums"
                                    />
                                  </div>
                                  <div>
                                    <div className="text-[10px] text-slate-500">
                                      Revised (Active: {inr(cfPreviewFees[sem].revised)})
                                    </div>
                                    <input
                                      type="number"
                                      min="0"
                                      placeholder={String(cfPreviewFees[sem].revised)}
                                      value={revOv}
                                      onChange={(e) =>
                                        setCfSemOverrides((prev) => ({
                                          ...prev,
                                          [sem]: {
                                            ...(typeof prev[sem] === 'object' ? prev[sem] : {}),
                                            revised: e.target.value,
                                          },
                                        }))
                                      }
                                      className="w-full text-xs font-bold bg-transparent border-b border-slate-300 dark:border-slate-700 focus:outline-none focus:border-violet-500 tabular-nums"
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={cfNote}
                          onChange={(e) => setCfNote(e.target.value)}
                          placeholder="Concession note (e.g. 20% Tuition Waiver, 50% from 3rd Sem)"
                          className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs"
                        />
                        <button
                          type="button"
                          disabled={cfSaving}
                          onClick={handleSaveCustomFee}
                          className="btn-press px-4 py-2 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {cfSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          Save Custom Fees
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                  {cfEntries.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No petitioners currently have custom fee concessions.
                    </div>
                  ) : (
                    cfEntries.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {entry.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {entry.collegeRoll || entry.universityRoll || '-'} ·{' '}
                            {entry.waiverPct > 0 ? `${entry.waiverPct}% off from Sem ${entry.fromSem}` : ''}
                            {entry.flatDiscount > 0 ? ` · -${inr(entry.flatDiscount)}` : ''}
                            {entry.note ? ` · ${entry.note}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomFee(entry.id, entry.name)}
                          className="px-2.5 py-1 rounded-lg border border-red-500/30 text-red-500 hover:bg-red-500/10 text-[11px] font-semibold shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Admin & Founder Receipt Bypass Modal */}
      {showBypassModal &&
        createPortal(
          <div
            onClick={() => setShowBypassModal(false)}
            className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="modal-enter max-w-3xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileCheck2 className="w-4 h-4 text-amber-500" />
                    <span>Missing Receipt Bypass</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Allow selected petitioners to upload the receipts they have and manually fill the remaining mandatory semester(s).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBypassModal(false)}
                  aria-label="Close receipt bypass modal"
                  className="btn-press p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setBpTab('ADD')}
                  className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${
                    bpTab === 'ADD'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" /> Search &amp; Add ({filteredBpPetitioners.length})
                </button>
                <button
                  type="button"
                  onClick={() => setBpTab('LIST')}
                  className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${
                    bpTab === 'LIST'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5" /> Bypassed ({bpEntries.length})
                </button>
              </div>

              {bpError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs">
                  {bpError}
                </div>
              )}

              {bpLoading ? (
                <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading petitioners from registry...
                </div>
              ) : bpTab === 'ADD' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={bpSearch}
                        onChange={(e) => setBpSearch(e.target.value)}
                        placeholder="Search petitioner by name, roll no, email, branch..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm"
                      />
                    </div>
                  </div>

                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredBpPetitioners.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        No matching petitioners found.
                      </div>
                    ) : (
                      filteredBpPetitioners.slice(0, 100).map((p) => {
                        const checked = selectedBpIds.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03] ${
                              checked ? 'bg-amber-500/5' : ''
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleBpSelect(p.id)}
                                className="rounded border-slate-300 dark:border-slate-700 text-saffron-500 focus:ring-saffron-500"
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                  {p.name}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {p.collegeRoll || p.universityRoll || '-'} · {p.email || '-'} ·{' '}
                                  {formatDepartmentAbbrev(p.department || '-')}
                                  {p.petitionGroup ? ` · ${p.petitionGroup}` : ''}
                                </div>
                              </div>
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={bpReason}
                      onChange={(e) => setBpReason(e.target.value)}
                      placeholder="Reason / note (e.g. 4th sem paid twice, adjusted in 5th sem)"
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs"
                    />
                    <button
                      type="button"
                      disabled={selectedBpIds.length === 0 || bpSaving}
                      onClick={handleAddBypassSelected}
                      className="btn-press px-4 py-2 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {bpSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      Allow Bypass ({selectedBpIds.length})
                    </button>
                  </div>
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                  {bpEntries.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No petitioners are currently on the receipt bypass list.
                    </div>
                  ) : (
                    bpEntries.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {b.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {b.collegeRoll || b.universityRoll || '-'} · {b.email || '-'}
                            {b.reason ? ` · Note: ${b.reason}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveBypass(b.id, b.name)}
                          className="px-2.5 py-1 rounded-lg border border-red-500/30 text-red-500 hover:bg-red-500/10 text-[11px] font-semibold shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Founder-Only Defaulter Whitelist Modal */}
      {isFounder &&
        showWhitelistModal &&
        createPortal(
          <div
            onClick={() => setShowWhitelistModal(false)}
            className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="modal-enter max-w-3xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-indigo-500" />
                    <span>Defaulter Calculator Whitelist</span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Founder-only override: allow selected petitioners with pending dues to access &amp; submit the fee calculator.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowWhitelistModal(false)}
                  aria-label="Close whitelist modal"
                  className="btn-press p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setWlTab('ADD')}
                  className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${
                    wlTab === 'ADD'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" /> Search &amp; Add ({filteredDefaulters.length})
                </button>
                <button
                  type="button"
                  onClick={() => setWlTab('LIST')}
                  className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${
                    wlTab === 'LIST'
                      ? 'bg-saffron-500 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5" /> Whitelisted ({whitelistEntries.length})
                </button>
              </div>

              {wlError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-xs">
                  {wlError}
                </div>
              )}

              {wlLoading ? (
                <div className="py-10 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Loading petitioners from registry...
                </div>
              ) : wlTab === 'ADD' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={wlSearch}
                        onChange={(e) => setWlSearch(e.target.value)}
                        placeholder="Search defaulter by name, roll no, email, branch..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const allIds = filteredDefaulters.map((d) => d.id);
                        const allSelected =
                          allIds.length > 0 && allIds.every((id) => selectedDefaulterIds.includes(id));
                        setSelectedDefaulterIds(allSelected ? [] : allIds);
                      }}
                      className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {filteredDefaulters.length > 0 &&
                      filteredDefaulters.every((d) => selectedDefaulterIds.includes(d.id))
                        ? 'Unselect All'
                        : 'Select All Filtered'}
                    </button>
                  </div>

                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredDefaulters.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        No matching un-whitelisted defaulters found.
                      </div>
                    ) : (
                      filteredDefaulters.map((d) => {
                        const checked = selectedDefaulterIds.includes(d.id);
                        return (
                          <label
                            key={d.id}
                            className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-white/[0.03] ${
                              checked ? 'bg-indigo-500/5' : ''
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleDefaulterSelect(d.id)}
                                className="rounded border-slate-300 dark:border-slate-700 text-saffron-500 focus:ring-saffron-500"
                              />
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white truncate">
                                  {d.name}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {d.collegeRoll || d.universityRoll || '-'} · {d.email || '-'} ·{' '}
                                  {formatDepartmentAbbrev(d.department || '-')}
                                  {d.petitionGroup ? ` · ${d.petitionGroup}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="tabular-nums font-bold text-rose-500">
                                Due {inr(d.netDue)}
                              </span>
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={wlReason}
                      onChange={(e) => setWlReason(e.target.value)}
                      placeholder="Optional note / reason (e.g. Approved partial payment)"
                      className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-white dark:bg-navy-900 border border-slate-300 dark:border-slate-700 text-xs"
                    />
                    <button
                      type="button"
                      disabled={selectedDefaulterIds.length === 0 || wlSaving}
                      onClick={handleWhitelistSelected}
                      className="btn-press px-4 py-2 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {wlSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      Whitelist Selected ({selectedDefaulterIds.length})
                    </button>
                  </div>
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl max-h-80 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                  {whitelistEntries.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      No petitioners are currently whitelisted.
                    </div>
                  ) : (
                    whitelistEntries.map((w) => (
                      <div
                        key={w.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white truncate">
                            {w.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {w.collegeRoll || w.universityRoll || '-'} · {w.email || '-'} · Due{' '}
                            {inr(w.netDue)}
                            {w.reason ? ` · Note: ${w.reason}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveWhitelist(w.id, w.name)}
                          className="px-2.5 py-1 rounded-lg border border-red-500/30 text-red-500 hover:bg-red-500/10 text-[11px] font-semibold shrink-0"
                        >
                          Remove
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Export CSV Column Selector Modal */}
      {showCsvModal &&
        createPortal(
          <div
            onClick={() => setShowCsvModal(false)}
            className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="modal-enter max-w-2xl w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Export Claims to CSV
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Select the columns to include for the {filtered.length} currently filtered{' '}
                    {filtered.length === 1 ? 'claim' : 'claims'}.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCsvModal(false)}
                  aria-label="Close export modal"
                  className="btn-press p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedCsvKeys(DEFAULT_CSV_KEYS)}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedCsvKeys([])}
                    className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Clear All
                  </button>
                </div>
                <span className="tabular-nums text-slate-500">
                  {selectedCsvKeys.length} of {CSV_COLUMNS.length} columns selected
                </span>
              </div>

              <div className="space-y-4">
                {['Student Info', 'Fee & Refund', 'Bank Details', 'Audit & Meta'].map((grp) => {
                  const cols = CSV_COLUMNS.filter((c) => c.group === grp);
                  return (
                    <div
                      key={grp}
                      className="border border-slate-200 dark:border-slate-800 rounded-xl p-3.5"
                    >
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                        {grp}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                        {cols.map((col) => (
                          <label
                            key={col.key}
                            className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-700 dark:text-slate-200"
                          >
                            <input
                              type="checkbox"
                              checked={selectedCsvKeys.includes(col.key)}
                              onChange={() => toggleCsvKey(col.key)}
                              className="rounded border-slate-300 dark:border-slate-700 text-saffron-500 focus:ring-saffron-500"
                            />
                            <span>{col.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCsvModal(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={selectedCsvKeys.length === 0 || filtered.length === 0}
                  onClick={exportCsv}
                  className="btn-press px-4 py-2 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download CSV ({selectedCsvKeys.length} cols)
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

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
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <span>{selectedClaim.name}</span>
                    {selectedClaim.isTfw && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30">
                        TFW
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {selectedClaim.email || '-'} · {selectedClaim.department || '-'} (
                    {selectedClaim.branchGroupLabel ||
                      STREAM_GROUPS[selectedClaim.branchGroup]?.label ||
                      selectedClaim.branchGroup ||
                      '-'}
                    )
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={downloadingPdf}
                    onClick={() => handleDownloadClaimPdf(selectedClaim)}
                    className="btn-press inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold disabled:opacity-60"
                  >
                    {downloadingPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileDown className="w-3.5 h-3.5" />
                    )}
                    {downloadingPdf ? 'Generating...' : 'Claim Sheet PDF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedClaim(null)}
                    aria-label="Close modal"
                    className="btn-press p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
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
                  <span className="block text-slate-500">Department</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {formatDepartmentAbbrev(selectedClaim.department || '-')}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">Submitted</span>
                  <span className="tabular-nums font-semibold text-slate-900 dark:text-white">
                    {selectedClaim.submittedAt ? new Date(selectedClaim.submittedAt).toLocaleDateString('en-IN') : '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">Fee Stream</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {selectedClaim.branchGroupLabel ||
                      STREAM_GROUPS[selectedClaim.branchGroup]?.label ||
                      selectedClaim.branchGroup ||
                      '-'}
                    {selectedClaim.isTfw ? ' (TFW)' : ''}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">Phone</span>
                  <span className="tabular-nums font-semibold text-slate-900 dark:text-white">{selectedClaim.phone || '-'}</span>
                </div>
                <div>
                  <span className="block text-slate-500">Email</span>
                  <span className="font-semibold text-slate-900 dark:text-white break-all">
                    {selectedClaim.email || '-'}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-500">Petition / Group</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {selectedClaim.petitionGroup || '-'}
                    {selectedClaim.caseSerialNumber ? ` (#${selectedClaim.caseSerialNumber})` : ''}
                  </span>
                </div>
              </div>

              {/* Settlement Totals */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-xl bg-saffron-600 text-white p-3.5">
                  <div className="text-saffron-100">Total Excess Amount</div>
                  <div className="tabular-nums text-lg font-extrabold mt-0.5">{inr(selectedClaim.grossRefundable)}</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                  <div className="text-slate-500">Total Late Fine</div>
                  <div className="tabular-nums text-lg font-extrabold text-rose-500 mt-0.5">
                    {inr(getClaimTotalFine(selectedClaim))}
                  </div>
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
