import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  FileCheck2,
  FileDown,
  FileText,
  Landmark,
  Layers,
  List,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { auth } from '../firebase.js';
import {
  SEMESTERS,
  STREAM_GROUPS,
  computeCustomSemesterFees,
  formatDepartmentAbbrev,
  formatDepartmentFull,
  getOriginalBonafideBreakdown,
  mapDeptToStreamGroup,
} from '../constants/feeTables.js';
import { AdminOverrideModal, PetitionerSearchInput } from './AdminOverrideModal.jsx';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const getClaimTotalFine = (c) =>
  (c?.breakdown || []).reduce((sum, b) => sum + Number(b?.finePaid || 0), 0);

const matchesPetitionerQuery = (p, query) => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    String(p.name || '').toLowerCase().includes(q) ||
    String(p.collegeRoll || '').toLowerCase().includes(q) ||
    String(p.universityRoll || '').toLowerCase().includes(q) ||
    String(p.email || '').toLowerCase().includes(q) ||
    String(p.department || '').toLowerCase().includes(q) ||
    String(p.petitionGroup || '').toLowerCase().includes(q)
  );
};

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

export function AdminLedger({
  isFounder = false,
  maintenanceEnabled = false,
  onMaintenanceChange,
  onClaimsMutated,
}) {
  const [claims, setClaims] = useState([]);
  const [togglingMaintenance, setTogglingMaintenance] = useState(false);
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
  const [sortConfig, setSortConfig] = useState({ key: null, dir: 'asc' });
  const [selectedClaim, setSelectedClaim] = useState(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [showCourtPdfModal, setShowCourtPdfModal] = useState(false);
  const [courtPdfGrouping, setCourtPdfGrouping] = useState('DEPARTMENT');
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
  const [unlockingAll, setUnlockingAll] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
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
  const [petitionerDirectory, setPetitionerDirectory] = useState(null);
  const [defaultersCache, setDefaultersCache] = useState(null);

  // Admin Bonafide Generator state
  const [showBonafideModal, setShowBonafideModal] = useState(false);
  const [bfLoading, setBfLoading] = useState(false);
  const [bfGenerating, setBfGenerating] = useState(false);
  const [bfError, setBfError] = useState('');
  const [bfSearch, setBfSearch] = useState('');
  const [bfPetitioners, setBfPetitioners] = useState([]);
  const [bfSelectedPetitioner, setBfSelectedPetitioner] = useState(null);
  const [bfStudentName, setBfStudentName] = useState('');
  const [bfParentName, setBfParentName] = useState('');
  const [bfRelation, setBfRelation] = useState('son');
  const [bfCollegeRoll, setBfCollegeRoll] = useState('');
  const [bfDepartment, setBfDepartment] = useState('');
  const [bfBranchGroup, setBfBranchGroup] = useState('GROUP_A');
  const [bfSem, setBfSem] = useState(7);
  const [bfIsTfw, setBfIsTfw] = useState(false);
  const [bfRefNo, setBfRefNo] = useState('');
  const [bfDateStr, setBfDateStr] = useState('');
  const [bfIncludeFine, setBfIncludeFine] = useState(false);
  const [bfFineLabel, setBfFineLabel] = useState('LATE FINE');
  const [bfFineAmount, setBfFineAmount] = useState('0');
  const [bfIncludeHostel, setBfIncludeHostel] = useState(false);
  const [bfHostelMessCharge, setBfHostelMessCharge] = useState('33000');
  const [bfHostelSeatRent, setBfHostelSeatRent] = useState('10000');
  const [bfHostelFollowingFee, setBfHostelFollowingFee] = useState('37500');
  const [bfFollowingSemMode, setBfFollowingSemMode] = useState('NEW');

  const fetchClaims = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch('/api/admin/claims');
      setClaims(data.claims || []);
      setPetitionerDirectory(null);
      setDefaultersCache(null);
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
      setClaims((prev) => prev.filter((c) => (c.id || c.uid) !== uid));
      onClaimsMutated?.();
    } catch (err) {
      alert(err.message);
    }
  };

  const toggleUserUnlock = async (uid, name, currentlyUnlocked) => {
    const action = currentlyUnlocked ? 'lock' : 'unlock';
    const promptMsg = currentlyUnlocked
      ? `Re-lock claim for ${name || uid}?`
      : `Unlock claim for ${name || uid} so they can edit their response? It will automatically re-lock when they submit again.`;
    if (!window.confirm(promptMsg)) return;
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, uid }),
      });
      setClaims((prev) =>
        prev.map((c) =>
          (c.id || c.uid) === uid ? { ...c, unlockedForEdit: Boolean(res.unlockedForEdit) } : c
        )
      );
      onClaimsMutated?.();
    } catch (err) {
      alert(err.message);
    }
  };

  const unlockAllClaims = async () => {
    if (
      !window.confirm(
        `Unlock ALL ${claims.length} submitted claims for editing? Each student's claim will automatically re-lock when they submit again.`
      )
    ) {
      return;
    }
    setUnlockingAll(true);
    try {
      await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unlock_all' }),
      });
      setClaims((prev) => prev.map((c) => ({ ...c, unlockedForEdit: true })));
      onClaimsMutated?.();
    } catch (err) {
      alert(err.message);
    } finally {
      setUnlockingAll(false);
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

  const totalTfwCount = useMemo(() => claims.filter((c) => c.isTfw).length, [claims]);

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

  const sortedFiltered = useMemo(() => {
    if (!sortConfig.key) return filtered;
    const { key, dir } = sortConfig;
    const factor = dir === 'asc' ? 1 : -1;
    const list = [...filtered];
    list.sort((a, b) => {
      if (key === 'fine' || key === 'gross' || key === 'adjusted' || key === 'net') {
        const va =
          key === 'fine'
            ? getClaimTotalFine(a)
            : key === 'gross'
            ? Number(a.grossRefundable || 0)
            : key === 'adjusted'
            ? Number(a.adjustedForSeventhSem || 0)
            : Number(a.netCashRefundDue || 0);
        const vb =
          key === 'fine'
            ? getClaimTotalFine(b)
            : key === 'gross'
            ? Number(b.grossRefundable || 0)
            : key === 'adjusted'
            ? Number(b.adjustedForSeventhSem || 0)
            : Number(b.netCashRefundDue || 0);
        return (va - vb) * factor;
      }
      const sa =
        key === 'name'
          ? String(a.name || '')
          : key === 'roll'
          ? String(a.universityRoll || a.collegeRoll || '')
          : String(a.department || a.branchGroup || '');
      const sb =
        key === 'name'
          ? String(b.name || '')
          : key === 'roll'
          ? String(b.universityRoll || b.collegeRoll || '')
          : String(b.department || b.branchGroup || '');
      return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: 'base' }) * factor;
    });
    return list;
  }, [filtered, sortConfig]);

  const toggleSort = (key) => {
    const isNumeric = ['fine', 'gross', 'adjusted', 'net'].includes(key);
    setSortConfig((prev) => {
      if (prev.key !== key) return { key, dir: isNumeric ? 'desc' : 'asc' };
      const firstDir = isNumeric ? 'desc' : 'asc';
      if (prev.dir === firstDir) return { key, dir: firstDir === 'asc' ? 'desc' : 'asc' };
      return { key: null, dir: 'asc' };
    });
  };

  const totalPages = Math.max(1, Math.ceil(sortedFiltered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return sortedFiltered.slice(start, start + pageSize);
  }, [sortedFiltered, currentPage, pageSize]);

  useEffect(() => {
    setPage(1);
    setExpandedGroup(null);
  }, [queryText, editFilter, phaseFilter, deptFilter, tfwFilter, pageSize, viewMode, sortConfig]);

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

  const handleDownloadCourtPdf = async () => {
    if (filtered.length === 0 || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const { downloadAdminCourtLedgerPdf } = await import('../utils/claimPdfGenerator.js');
      downloadAdminCourtLedgerPdf(filtered, { groupBy: courtPdfGrouping });
      setShowCourtPdfModal(false);
    } finally {
      setDownloadingPdf(false);
    }
  };

  const openWhitelistModal = async () => {
    setShowWhitelistModal(true);
    setWlError('');
    setWlLoading(true);
    try {
      const needsDefaulters = defaultersCache === null;
      const data = await apiFetch(
        needsDefaulters ? '/api/admin/whitelist?includeDefaulters=1' : '/api/admin/whitelist'
      );
      const wl = data.whitelist || [];
      setWhitelistEntries(wl);
      const baseDefaulters = needsDefaulters ? data.defaulters || [] : defaultersCache;
      if (needsDefaulters) setDefaultersCache(baseDefaulters);
      const wlIds = new Set(wl.map((w) => String(w.id)));
      const wlUids = new Set(wl.map((w) => String(w.uid || '')).filter(Boolean));
      const wlEmails = new Set(
        wl.map((w) => String(w.email || '').trim().toLowerCase()).filter(Boolean)
      );
      setDefaulters(
        baseDefaulters.map((d) => ({
          ...d,
          alreadyWhitelisted:
            wlIds.has(String(d.id)) ||
            wlIds.has(String(d.uid)) ||
            wlUids.has(String(d.uid)) ||
            (d.email && wlEmails.has(d.email.toLowerCase())),
        }))
      );
    } catch (err) {
      setWlError(err.message);
    } finally {
      setWlLoading(false);
    }
  };

  const filteredDefaulters = useMemo(
    () => defaulters.filter((d) => !d.alreadyWhitelisted && matchesPetitionerQuery(d, wlSearch)),
    [defaulters, wlSearch]
  );

  const toggleDefaulterSelect = (id) => {
    setSelectedDefaulterIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const refreshWhitelistEntries = async () => {
    const refreshed = await apiFetch('/api/admin/whitelist');
    const wl = refreshed.whitelist || [];
    setWhitelistEntries(wl);
    const wlIds = new Set(wl.map((w) => String(w.id)));
    const wlUids = new Set(wl.map((w) => String(w.uid || '')).filter(Boolean));
    const wlEmails = new Set(
      wl.map((w) => String(w.email || '').trim().toLowerCase()).filter(Boolean)
    );
    setDefaulters((prev) =>
      prev.map((d) => ({
        ...d,
        alreadyWhitelisted:
          wlIds.has(String(d.id)) ||
          wlIds.has(String(d.uid)) ||
          wlUids.has(String(d.uid)) ||
          (d.email && wlEmails.has(d.email.toLowerCase())),
      }))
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
      await refreshWhitelistEntries();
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
      await refreshWhitelistEntries();
    } catch (err) {
      setWlError(err.message);
    }
  };

  const markBypassedList = (list, entries) => {
    const ids = new Set(entries.map((b) => String(b.id)));
    const uids = new Set(entries.map((b) => String(b.uid || '')).filter(Boolean));
    const emails = new Set(
      entries.map((b) => String(b.email || '').trim().toLowerCase()).filter(Boolean)
    );
    return list.map((p) => ({
      ...p,
      alreadyBypassed:
        ids.has(String(p.id)) ||
        ids.has(String(p.uid)) ||
        uids.has(String(p.uid)) ||
        (p.email && emails.has(p.email.toLowerCase())),
    }));
  };

  const openBypassModal = async () => {
    setShowBypassModal(true);
    setBpError('');
    setBpLoading(true);
    try {
      const needsDir = petitionerDirectory === null;
      const data = await apiFetch(
        needsDir ? '/api/admin/receipt-bypass?includePetitioners=1' : '/api/admin/receipt-bypass'
      );
      const entries = data.bypassList || [];
      setBpEntries(entries);
      const baseList = needsDir ? data.petitioners || [] : petitionerDirectory;
      if (needsDir) setPetitionerDirectory(baseList);
      setBpPetitioners(markBypassedList(baseList, entries));
    } catch (err) {
      setBpError(err.message);
    } finally {
      setBpLoading(false);
    }
  };

  const filteredBpPetitioners = useMemo(
    () => bpPetitioners.filter((p) => !p.alreadyBypassed && matchesPetitionerQuery(p, bpSearch)),
    [bpPetitioners, bpSearch]
  );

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
      const refreshed = await apiFetch('/api/admin/receipt-bypass');
      const entries = refreshed.bypassList || [];
      setBpEntries(entries);
      setBpPetitioners((prev) => markBypassedList(prev, entries));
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
      const refreshed = await apiFetch('/api/admin/receipt-bypass');
      const entries = refreshed.bypassList || [];
      setBpEntries(entries);
      setBpPetitioners((prev) => markBypassedList(prev, entries));
    } catch (err) {
      setBpError(err.message);
    }
  };

  const openCustomFeeModal = async () => {
    setShowCustomFeeModal(true);
    setCfError('');
    setCfLoading(true);
    try {
      const needsDir = petitionerDirectory === null;
      const data = await apiFetch(
        needsDir ? '/api/admin/custom-fees?includePetitioners=1' : '/api/admin/custom-fees'
      );
      setCfEntries(data.customFeesList || []);
      const baseList = needsDir
        ? data.petitioners || []
        : petitionerDirectory.map((p) => ({
            ...p,
            branchGroup: p.branchGroup || mapDeptToStreamGroup(p.department || ''),
          }));
      if (needsDir) setPetitionerDirectory(baseList);
      setCfPetitioners(baseList);
    } catch (err) {
      setCfError(err.message);
    } finally {
      setCfLoading(false);
    }
  };

  const filteredCfPetitioners = useMemo(
    () => cfPetitioners.filter((p) => matchesPetitionerQuery(p, cfSearch)),
    [cfPetitioners, cfSearch]
  );

  const cfPreviewFees = useMemo(() => {
    if (!cfSelectedPetitioner) return null;
    const bg = cfSelectedPetitioner.branchGroup || 'GROUP_A';
    return computeCustomSemesterFees(
      bg,
      {
        waiverPct: Number(cfWaiverPct) || 0,
        fromSem: Number(cfFromSem) || 2,
        flatDiscount: Number(cfFlatDiscount) || 0,
        discountScope: cfDiscountScope,
        semOverrides: cfSemOverrides,
      },
      Boolean(cfSelectedPetitioner.isTfw)
    );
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
      const refreshed = await apiFetch('/api/admin/custom-fees');
      setCfEntries(refreshed.customFeesList || []);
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
      const refreshed = await apiFetch('/api/admin/custom-fees');
      setCfEntries(refreshed.customFeesList || []);
    } catch (err) {
      setCfError(err.message);
    }
  };

  const formatTodayDdMmYyyy = () => {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(
      2,
      '0'
    )}/${d.getFullYear()}`;
  };

  const toggleMaintenanceMode = async () => {
    if (togglingMaintenance) return;
    setTogglingMaintenance(true);
    setError('');
    try {
      const data = await apiFetch('/api/maintenance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: !maintenanceEnabled,
          message: 'Under Development or repairing',
        }),
      });
      onMaintenanceChange?.(Boolean(data.enabled), data.message);
    } catch (err) {
      setError(err?.message || 'Failed to update maintenance mode.');
    } finally {
      setTogglingMaintenance(false);
    }
  };

  const openBonafideModal = async () => {
    setShowBonafideModal(true);
    setBfError('');
    setBfDateStr(formatTodayDdMmYyyy());
    setBfLoading(true);
    try {
      const needsDir = petitionerDirectory === null;
      const data = needsDir
        ? await apiFetch('/api/admin/custom-fees?includePetitioners=1')
        : null;
      const baseList = needsDir
        ? data.petitioners || []
        : petitionerDirectory.map((p) => ({
            ...p,
            branchGroup: p.branchGroup || mapDeptToStreamGroup(p.department || ''),
          }));
      if (needsDir) setPetitionerDirectory(baseList);
      setBfPetitioners(baseList);
    } catch (err) {
      setBfError(err.message);
    } finally {
      setBfLoading(false);
    }
  };

  const filteredBfPetitioners = useMemo(
    () => bfPetitioners.filter((p) => matchesPetitionerQuery(p, bfSearch)),
    [bfPetitioners, bfSearch]
  );

  const selectBonafidePetitioner = (p) => {
    setBfSelectedPetitioner(p);
    setBfStudentName(String(p.name || '').toUpperCase());
    setBfParentName(String(p.parentName || '').toUpperCase());
    const g = String(p.gender || '').trim().toLowerCase();
    setBfRelation(g === 'female' || g === 'f' ? 'daughter' : 'son');
    setBfCollegeRoll(String(p.collegeRoll || ''));
    setBfDepartment(formatDepartmentFull(p.department || ''));
    setBfBranchGroup(p.branchGroup || mapDeptToStreamGroup(p.department || ''));
    setBfIsTfw(Boolean(p.isTfw));
    setBfRefNo(`BCR/BNK/2026-2027/${p.collegeRoll || '0000000'}`);
  };

  const bfPreview = useMemo(
    () =>
      getOriginalBonafideBreakdown(bfBranchGroup, bfSem, {
        isTfw: bfIsTfw,
        includeFine: bfIncludeFine,
        fineLabel: bfFineLabel,
        fineAmount: bfFineAmount,
        includeHostel: bfIncludeHostel,
        hostelMessCharge: bfHostelMessCharge,
        hostelSeatRent: bfHostelSeatRent,
        hostelFollowingFee: bfHostelFollowingFee,
        followingSemMode: bfFollowingSemMode,
      }),
    [
      bfBranchGroup,
      bfSem,
      bfIsTfw,
      bfIncludeFine,
      bfFineLabel,
      bfFineAmount,
      bfIncludeHostel,
      bfHostelMessCharge,
      bfHostelSeatRent,
      bfHostelFollowingFee,
      bfFollowingSemMode,
    ]
  );

  const handleGenerateBonafide = async () => {
    if (!bfStudentName.trim() || !bfParentName.trim()) {
      setBfError('Student Name and Parent Name are required to generate the Bonafide.');
      return;
    }
    setBfError('');
    setBfGenerating(true);
    try {
      const { downloadBonafidePdf } = await import('../utils/bonafidePdfGenerator.js');
      await downloadBonafidePdf({
        studentName: bfStudentName,
        parentName: bfParentName,
        relation: bfRelation,
        collegeRoll: bfCollegeRoll,
        department: bfDepartment,
        branchGroup: bfBranchGroup,
        sem: bfSem,
        isTfw: bfIsTfw,
        includeFine: bfIncludeFine,
        fineLabel: bfFineLabel,
        fineAmount: bfFineAmount,
        includeHostel: bfIncludeHostel,
        hostelMessCharge: bfHostelMessCharge,
        hostelSeatRent: bfHostelSeatRent,
        hostelFollowingFee: bfHostelFollowingFee,
        followingSemMode: bfFollowingSemMode,
        refNo: bfRefNo,
        dateStr: bfDateStr,
      });
    } catch (err) {
      setBfError(err.message || 'Failed to generate Bonafide PDF.');
    } finally {
      setBfGenerating(false);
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
      {/* Top Admin Header & Primary Actions */}
      <div className="bg-white dark:bg-[#0c101a] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
            Admin Fee Ledger
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {claims.length} total claims · {filtered.length} shown
            {hasActiveFilters ? ' (filtered)' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCourtPdfModal(true)}
            disabled={loading || filtered.length === 0 || downloadingPdf}
            className="btn-press px-3.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" /> Download PDF
          </button>
          <button
            type="button"
            onClick={() => setShowCsvModal(true)}
            disabled={loading}
            className="btn-press px-3.5 py-2 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm shadow-saffron-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={fetchClaims}
            disabled={loading}
            className="btn-press px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={() => hasActiveFilters && clearAllFilters()}
          title={hasActiveFilters ? 'Click to clear active filters' : undefined}
          className={`min-w-0 text-left bg-white dark:bg-[#0c101a] border rounded-2xl p-3 sm:p-4 transition-all ${
            hasActiveFilters
              ? 'border-saffron-500/40 hover:border-saffron-500 cursor-pointer'
              : 'border-slate-200/90 dark:border-slate-800 cursor-default'
          }`}
        >
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
            Claims Shown
          </div>
          <div className="tabular-nums text-base sm:text-xl font-extrabold text-slate-900 dark:text-white mt-1 truncate">
            {filtered.length}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setEditFilter((prev) => (prev === 'EDITED' ? 'ALL' : 'EDITED'))}
          title="Click to filter manually edited claims"
          className={`min-w-0 text-left bg-white dark:bg-[#0c101a] border rounded-2xl p-3 sm:p-4 transition-all cursor-pointer ${
            editFilter === 'EDITED'
              ? 'border-amber-500 ring-2 ring-amber-500/20'
              : 'border-slate-200/90 dark:border-slate-800 hover:border-amber-500/50'
          }`}
        >
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center justify-between gap-1">
            <span className="truncate">Manually Edited</span>
            {editFilter === 'EDITED' && (
              <span className="text-[9px] font-bold uppercase text-amber-500 shrink-0">Active</span>
            )}
          </div>
          <div className="tabular-nums text-base sm:text-xl font-extrabold text-amber-500 mt-1 truncate">
            {totals.edited}
          </div>
        </button>

        <div className="min-w-0 bg-white dark:bg-[#0c101a] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-3 sm:p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
            Total Late Fine
          </div>
          <div className="tabular-nums text-base sm:text-xl font-extrabold text-rose-500 mt-1 truncate">
            {inr(totals.fine)}
          </div>
        </div>

        <div className="min-w-0 bg-white dark:bg-[#0c101a] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-3 sm:p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
            Excess With College
          </div>
          <div className="tabular-nums text-base sm:text-xl font-extrabold text-emerald-500 mt-1 truncate">
            {inr(totals.gross)}
          </div>
        </div>

        <div className="min-w-0 bg-white dark:bg-[#0c101a] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-3 sm:p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
            Total Next Sem Adj.
          </div>
          <div className="tabular-nums text-base sm:text-xl font-extrabold text-slate-900 dark:text-white mt-1 truncate">
            {inr(totals.adjusted)}
          </div>
        </div>

        <div className="min-w-0 bg-white dark:bg-[#0c101a] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-3 sm:p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
            Total Net Remainder
          </div>
          <div className="tabular-nums text-base sm:text-xl font-extrabold text-saffron-500 mt-1 truncate">
            {inr(totals.net)}
          </div>
        </div>
      </div>

      {/* Search, Filters, View Switcher & Override Tools */}
      <div className="bg-white dark:bg-[#0c101a] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 space-y-3 shadow-sm">
        {/* Row 1: Search + TFW + View Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 sm:gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search name, roll no., branch, WPA..."
              className="w-full pl-10 pr-3 py-2 sm:py-2.5 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-200 dark:border-slate-700/80 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-saffron-500 focus:ring-2 focus:ring-saffron-500/20"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setViewMode('LIST');
                setTfwFilter((prev) => (prev === 'TFW' ? 'ALL' : 'TFW'));
              }}
              title="Toggle TFW students list"
              className={`btn-press inline-flex items-center gap-1.5 px-3 py-1.5 sm:py-2 rounded-xl border text-xs font-semibold transition-all ${
                tfwFilter === 'TFW'
                  ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm shadow-indigo-600/25'
                  : 'bg-indigo-500/10 border-indigo-500/35 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20'
              }`}
            >
              <span>TFW</span>
              <span
                className={`tabular-nums px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                  tfwFilter === 'TFW'
                    ? 'bg-white/20 text-white'
                    : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-200'
                }`}
              >
                {totalTfwCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMobileFiltersOpen((p) => !p)}
              className={`md:hidden btn-press inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                mobileFiltersOpen || hasActiveFilters
                  ? 'border-saffron-500/50 bg-saffron-500/10 text-saffron-600 dark:text-saffron-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filters</span>
            </button>

            <button
              type="button"
              onClick={() => setMobileToolsOpen((p) => !p)}
              className={`md:hidden btn-press inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-semibold ${
                mobileToolsOpen
                  ? 'border-violet-500/50 bg-violet-500/10 text-violet-600 dark:text-violet-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span>Tools</span>
              {mobileToolsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#07080d] p-1 text-[11px] sm:text-xs font-semibold">
              <button
                type="button"
                onClick={() => setViewMode('LIST')}
                className={`inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors ${
                  viewMode === 'LIST'
                    ? 'bg-saffron-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <List className="w-3.5 h-3.5" /> List
              </button>
              <button
                type="button"
                onClick={() => setViewMode('PHASE')}
                className={`inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors ${
                  viewMode === 'PHASE'
                    ? 'bg-saffron-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> WPA Phase
              </button>
              <button
                type="button"
                onClick={() => setViewMode('CATEGORY')}
                className={`inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors ${
                  viewMode === 'CATEGORY'
                    ? 'bg-saffron-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                }`}
              >
                <Layers className="w-3.5 h-3.5" /> Dept / TFW
              </button>
            </div>
          </div>
        </div>

        {/* Row 2: Filter Dropdowns (Collapsible on mobile, always visible on md+) */}
        <div
          className={`${
            mobileFiltersOpen ? 'grid' : 'hidden md:grid'
          } grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5`}
        >
          <select
            value={phaseFilter}
            onChange={(e) => setPhaseFilter(e.target.value)}
            aria-label="Filter by WPA Petition Group"
            className="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-200 dark:border-slate-700/80 text-xs sm:text-sm"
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
            className="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-200 dark:border-slate-700/80 text-xs sm:text-sm"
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
            className="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-200 dark:border-slate-700/80 text-xs sm:text-sm"
          >
            <option value="ALL">All Categories</option>
            <option value="TFW">TFW Only</option>
            <option value="REGULAR">Regular Only</option>
          </select>
          <div className="flex items-center gap-2 min-w-0">
            <select
              value={editFilter}
              onChange={(e) => setEditFilter(e.target.value)}
              aria-label="Filter by Edit Status"
              className="w-full min-w-0 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-200 dark:border-slate-700/80 text-xs sm:text-sm"
            >
              <option value="ALL">All Claims</option>
              <option value="EDITED">Edited Only</option>
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-saffron-500 hover:bg-saffron-500/10 shrink-0"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Row 3: Overrides, Certificates & Bulk Unlock (Collapsible on mobile, always visible on md+) */}
        <div
          className={`${
            mobileToolsOpen ? 'flex' : 'hidden md:flex'
          } border-t border-slate-100 dark:border-slate-800/80 pt-3 flex-wrap items-center justify-between gap-2`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openBonafideModal}
              disabled={loading}
              className="btn-press px-3 py-1.5 rounded-xl border border-sky-500/35 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileText className="w-3.5 h-3.5" /> Bonafide
            </button>
            <button
              type="button"
              onClick={openCustomFeeModal}
              disabled={loading}
              className="btn-press px-3 py-1.5 rounded-xl border border-violet-500/35 bg-violet-500/10 text-violet-600 dark:text-violet-300 hover:bg-violet-500/20 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" /> Custom Fees
            </button>
            <button
              type="button"
              onClick={openBypassModal}
              disabled={loading}
              className="btn-press px-3 py-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-300 hover:bg-amber-500/20 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileCheck2 className="w-3.5 h-3.5" /> Receipt Bypass
            </button>
            {isFounder && (
              <button
                type="button"
                onClick={openWhitelistModal}
                disabled={loading}
                className="btn-press px-3 py-1.5 rounded-xl border border-indigo-500/35 bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/20 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ShieldCheck className="w-3.5 h-3.5" /> Whitelist Defaulters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              role="switch"
              aria-checked={maintenanceEnabled}
              onClick={toggleMaintenanceMode}
              disabled={togglingMaintenance}
              title="Toggle Maintenance Window (shows 'Under Development or repairing' to all visitors)"
              className={`btn-press px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60 ${
                maintenanceEnabled
                  ? 'border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-300'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {togglingMaintenance ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Wrench className="w-3.5 h-3.5" />
              )}
              <span>Maintenance</span>
              <span
                className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                  maintenanceEnabled ? 'bg-red-500' : 'bg-slate-400 dark:bg-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                    maintenanceEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={unlockAllClaims}
              disabled={loading || unlockingAll || claims.length === 0}
              className="btn-press px-3 py-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {unlockingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
              Unlock All for Edit
            </button>
          </div>
        </div>
      </div>

      {maintenanceEnabled && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/35 text-red-700 dark:text-red-300 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-medium">
            <Wrench className="w-4 h-4 shrink-0" />
            <span>
              <strong>Maintenance Window is ON</strong> — Website is currently stopped for all visitors, showing{' '}
              <em>&ldquo;Under Development or repairing&rdquo;</em>.
            </span>
          </div>
          <button
            type="button"
            onClick={toggleMaintenanceMode}
            disabled={togglingMaintenance}
            className="btn-press px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-60"
          >
            Turn OFF
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-500 text-sm">
          {error}
        </div>
      )}

      {viewMode === 'LIST' ? (
        <>
          {/* Mobile Compact Claim Cards */}
          <div className="md:hidden space-y-2.5">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 rounded-2xl bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 animate-pulse"
                />
              ))
            ) : filtered.length === 0 ? (
              <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center text-slate-500 text-xs">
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
              paginated.map((c) => (
                <div
                  key={c.uid}
                  onClick={() => setSelectedClaim(c)}
                  className="bg-white dark:bg-[#0c101a] border border-slate-200/90 dark:border-slate-800 rounded-2xl p-3.5 space-y-2.5 active:scale-[0.99] transition-transform cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {c.name}
                      </div>
                      <div className="text-[11px] text-slate-500 tabular-nums truncate">
                        {formatDepartmentAbbrev(c.department || c.branchGroup)} · Col: {c.collegeRoll || '-'}
                        {c.petitionGroup ? ` · ${c.petitionGroup}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => toggleUserUnlock(c.id || c.uid, c.name, Boolean(c.unlockedForEdit))}
                        aria-label={c.unlockedForEdit ? 'Re-lock claim' : 'Unlock claim'}
                        className={`p-1.5 rounded-lg ${
                          c.unlockedForEdit
                            ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
                            : 'text-slate-400 hover:text-amber-600'
                        }`}
                      >
                        {c.unlockedForEdit ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteClaim(c.id || c.uid, c.name)}
                        aria-label="Delete claim"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
                    <div>
                      <span className="text-slate-400 block">Gross Excess</span>
                      <span className="tabular-nums font-bold text-saffron-500">{inr(c.grossRefundable)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Next Sem Adj.</span>
                      <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                        {inr(c.adjustedForSeventhSem)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-slate-400 block">Net Remainder</span>
                      <span className="tabular-nums font-bold text-slate-900 dark:text-white">
                        {inr(c.netCashRefundDue)}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 dark:bg-navy-900 text-xs uppercase text-slate-500">
                <tr>
                  {[
                    { key: 'name', label: 'Petitioner' },
                    { key: 'roll', label: 'Roll No.' },
                    { key: 'branch', label: 'Branch' },
                    { key: 'fine', label: 'Total Fine' },
                    { key: 'gross', label: 'Gross Excess' },
                    { key: 'adjusted', label: 'Next Sem Adj.' },
                    { key: 'net', label: 'Net Remainder / Balance' },
                  ].map((col) => {
                    const active = sortConfig.key === col.key;
                    return (
                      <th key={col.key} className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className={`inline-flex items-center gap-1 uppercase tracking-wider font-semibold hover:text-slate-800 dark:hover:text-slate-200 transition-colors ${
                            active ? 'text-saffron-500' : ''
                          }`}
                        >
                          <span>{col.label}</span>
                          {active ? (
                            sortConfig.dir === 'asc' ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-45" />
                          )}
                        </button>
                      </th>
                    );
                  })}
                  <th className="px-4 py-3 text-right">Actions</th>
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
                        {c.unlockedForEdit && (
                          <span className="inline-flex items-center gap-1 mt-0.5 mr-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30">
                            <Unlock className="w-2.5 h-2.5" /> EDIT UNLOCKED
                          </span>
                        )}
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
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <div className="font-medium text-slate-800 dark:text-slate-200" title={c.department || c.branchGroup}>
                          {formatDepartmentAbbrev(c.department || c.branchGroup)}
                        </div>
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
                      <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              toggleUserUnlock(c.id || c.uid, c.name, Boolean(c.unlockedForEdit))
                            }
                            title={
                              c.unlockedForEdit
                                ? 'Re-lock claim'
                                : 'Unlock claim for student edit (auto-locks on resubmit)'
                            }
                            className={`p-1.5 rounded-lg transition-colors ${
                              c.unlockedForEdit
                                ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10 hover:bg-amber-500/20'
                                : 'text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-500/10'
                            }`}
                          >
                            {c.unlockedForEdit ? (
                              <Lock className="w-4 h-4" />
                            ) : (
                              <Unlock className="w-4 h-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteClaim(c.id || c.uid, c.name)}
                            title="Delete & reset claim so student can re-submit"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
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
      <AdminOverrideModal
        open={showCustomFeeModal}
        onClose={() => setShowCustomFeeModal(false)}
        title="Custom Fee Concessions & Partial Waivers"
        subtitle="Configure partial tuition waivers (e.g. 20% off, 50% off from 3rd Sem) or per-semester Original/Revised overrides."
        icon={SlidersHorizontal}
        iconClassName="text-violet-500"
        activeTab={cfTab}
        onTabChange={setCfTab}
        tabs={[
          { id: 'CONFIGURE', label: 'Configure Petitioner', icon: SlidersHorizontal },
          { id: 'LIST', label: `Configured (${cfEntries.length})` },
        ]}
        loading={cfLoading}
        error={cfError}
      >
        {cfTab === 'CONFIGURE' ? (
          <div className="space-y-4">
            <PetitionerSearchInput
              value={cfSearch}
              onChange={setCfSearch}
              placeholder="Search petitioner by name, roll no, email, branch..."
            />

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
                      {cfSelectedPetitioner.isTfw && (
                        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs">
                          <strong>TFW Petitioner:</strong> This student has TFW status, so their baseline uses TFW non-tuition/development fees instead of regular tuition. Percentage tuition waivers do not reduce ₹0 TFW tuition—use per-semester overrides below if custom adjustments are needed.
                        </div>
                      )}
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
      </AdminOverrideModal>

      {/* Admin & Founder Receipt Bypass Modal */}
      <AdminOverrideModal
        open={showBypassModal}
        onClose={() => setShowBypassModal(false)}
        title="Missing Receipt Bypass"
        subtitle="Allow selected petitioners to upload the receipts they have and manually fill the remaining mandatory semester(s)."
        icon={FileCheck2}
        iconClassName="text-amber-500"
        activeTab={bpTab}
        onTabChange={setBpTab}
        tabs={[
          { id: 'ADD', label: `Search & Add (${filteredBpPetitioners.length})`, icon: UserPlus },
          { id: 'LIST', label: `Bypassed (${bpEntries.length})`, icon: FileCheck2 },
        ]}
        loading={bpLoading}
        error={bpError}
      >
        {bpTab === 'ADD' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <PetitionerSearchInput
                value={bpSearch}
                onChange={setBpSearch}
                placeholder="Search petitioner by name, roll no, email, branch..."
              />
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
      </AdminOverrideModal>

      {/* Founder-Only Defaulter Whitelist Modal */}
      <AdminOverrideModal
        open={isFounder && showWhitelistModal}
        onClose={() => setShowWhitelistModal(false)}
        title="Defaulter Calculator Whitelist"
        subtitle="Founder-only override: allow selected petitioners with pending dues to access & submit the fee calculator."
        icon={ShieldCheck}
        iconClassName="text-indigo-500"
        activeTab={wlTab}
        onTabChange={setWlTab}
        tabs={[
          { id: 'ADD', label: `Search & Add (${filteredDefaulters.length})`, icon: UserPlus },
          { id: 'LIST', label: `Whitelisted (${whitelistEntries.length})`, icon: ShieldCheck },
        ]}
        loading={wlLoading}
        error={wlError}
      >
        {wlTab === 'ADD' ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <PetitionerSearchInput
                value={wlSearch}
                onChange={setWlSearch}
                placeholder="Search defaulter by name, roll no, email, branch..."
              />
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
      </AdminOverrideModal>

      {/* Export CSV Column Selector Modal */}
      <AdminOverrideModal
        open={showBonafideModal}
        onClose={() => setShowBonafideModal(false)}
        icon={FileText}
        iconColorClass="text-sky-500"
        title="Loan Candidate Bonafide Generator"
        subtitle="Generate an official Certificate of Expenditure using the Old (Original) fee structure, keeping BCREC letterhead, stamp & signature intact."
        error={bfError}
        loading={bfLoading}
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          <PetitionerSearchInput
            value={bfSearch}
            onChange={setBfSearch}
            placeholder="Search petitioner by name, roll no, email, or branch..."
          />

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 max-h-44 overflow-y-auto">
            {filteredBfPetitioners.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                No matching petitioners found. You can also enter student details manually below.
              </div>
            ) : (
              filteredBfPetitioners.slice(0, 50).map((p) => {
                const isSel = bfSelectedPetitioner?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectBonafidePetitioner(p)}
                    className={`w-full text-left px-3.5 py-2 text-xs flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-white/[0.03] ${
                      isSel ? 'bg-sky-500/10' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                        {p.name}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Col: {p.collegeRoll || '-'} · Uni: {p.universityRoll || '-'} ·{' '}
                        {formatDepartmentAbbrev(p.department || '-')}
                        {p.isTfw ? ' · TFW' : ''}
                      </div>
                    </div>
                    <span className="text-[10px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                      {isSel ? 'Selected' : 'Select'}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="rounded-xl border border-sky-500/30 bg-sky-500/[0.04] p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-500 mb-1">Student Name *</label>
                <input
                  type="text"
                  value={bfStudentName}
                  onChange={(e) => setBfStudentName(e.target.value)}
                  placeholder="e.g. STUDENT ONE"
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold uppercase"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Relation</label>
                <select
                  value={bfRelation}
                  onChange={(e) => setBfRelation(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  <option value="son">Son of</option>
                  <option value="daughter">Daughter of</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Parent&apos;s Name *</label>
                <input
                  type="text"
                  value={bfParentName}
                  onChange={(e) => setBfParentName(e.target.value)}
                  placeholder="e.g. TARKESHWAR MISHRA"
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold uppercase"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">College Roll No.</label>
                <input
                  type="text"
                  value={bfCollegeRoll}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBfCollegeRoll(v);
                    setBfRefNo(`BCR/BNK/2026-2027/${v || '0000000'}`);
                  }}
                  placeholder="e.g. 2300001"
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Department Full Name</label>
                <input
                  type="text"
                  value={bfDepartment}
                  onChange={(e) => setBfDepartment(e.target.value)}
                  placeholder="Computer Science and Engineering"
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Fee Stream Group</label>
                <select
                  value={bfBranchGroup}
                  onChange={(e) => setBfBranchGroup(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  <option value="GROUP_A">Group A (CSE / IT / ECE)</option>
                  <option value="GROUP_B">Group B (EE / ME / CE / CSD / AIML / DS)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Semester</label>
                <select
                  value={bfSem}
                  onChange={(e) => setBfSem(Number(e.target.value))}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  {SEMESTERS.map(({ sem, label }) => (
                    <option key={sem} value={sem}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Ref No.</label>
                <input
                  type="text"
                  value={bfRefNo}
                  onChange={(e) => setBfRefNo(e.target.value)}
                  placeholder="BCR/BNK/2026-2027/2300001"
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Following Sem Total</label>
                <select
                  value={bfFollowingSemMode}
                  onChange={(e) => setBfFollowingSemMode(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  <option value="NEW">New Fee Structure (Default)</option>
                  <option value="OLD">Old Fee Structure</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Generation Date</label>
                <input
                  type="text"
                  value={bfDateStr}
                  onChange={(e) => setBfDateStr(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-sky-500/20">
              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={bfIsTfw}
                  onChange={(e) => setBfIsTfw(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-sky-500"
                />
                TFW Student (No Tuition Fee)
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={bfIncludeHostel}
                  onChange={(e) => setBfIncludeHostel(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-sky-500"
                />
                Hostel Student
              </label>

              <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={bfIncludeFine}
                  onChange={(e) => setBfIncludeFine(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-sky-500"
                />
                Include Fine / Custom Charge
              </label>

              {bfIncludeFine && (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={bfFineLabel}
                    onChange={(e) => setBfFineLabel(e.target.value)}
                    placeholder="Fine Label (e.g. LATE FINE)"
                    className="w-44 px-2.5 py-1 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold uppercase"
                  />
                  <input
                    type="number"
                    min="0"
                    value={bfFineAmount}
                    onChange={(e) => setBfFineAmount(e.target.value)}
                    placeholder="Amount"
                    className="w-28 px-2.5 py-1 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold tabular-nums"
                  />
                </div>
              )}
            </div>

            {bfIncludeHostel && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-sky-500/20">
                <div>
                  <label className="block text-slate-500 mb-1">Hostel Mess Charge (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={bfHostelMessCharge}
                    onChange={(e) => setBfHostelMessCharge(e.target.value)}
                    className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Hostel Seat Rent (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={bfHostelSeatRent}
                    onChange={(e) => setBfHostelSeatRent(e.target.value)}
                    className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 mb-1">Next Sem Hostel Charge (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={bfHostelFollowingFee}
                    onChange={(e) => setBfHostelFollowingFee(e.target.value)}
                    className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 font-semibold tabular-nums"
                  />
                </div>
              </div>
            )}

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#07080d] p-3">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                <span>Old (Original) Fee Breakdown Preview — {bfPreview.sem}th Sem</span>
                {bfPreview.followingSemFee > 0 && (
                  <span>
                    Next Sem ({bfPreview.sem + 1}th · {bfPreview.followingSemMode}):{' '}
                    {inr(bfPreview.followingSemFee)}
                    {bfPreview.followingSemHostelFee > 0 ? ` + ${inr(bfPreview.followingSemHostelFee)}` : ''}
                  </span>
                )}
              </div>
              <div className="space-y-1 text-xs">
                {bfPreview.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between tabular-nums">
                    <span className="text-slate-600 dark:text-slate-300">{it.head}</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{inr(it.amount)}</span>
                  </div>
                ))}
                <div className="flex justify-between pt-1.5 mt-1.5 border-t border-slate-200 dark:border-slate-800 font-bold tabular-nums">
                  <span>Total</span>
                  <span className="text-sky-600 dark:text-sky-400">{inr(bfPreview.total)}</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowBonafideModal(false)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bfGenerating}
                onClick={handleGenerateBonafide}
                className="btn-press px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-semibold inline-flex items-center gap-1.5"
              >
                {bfGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                {bfGenerating ? 'Generating...' : 'Download Bonafide PDF'}
              </button>
            </div>
          </div>
        </div>
      </AdminOverrideModal>

      {showCourtPdfModal &&
        createPortal(
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            <div className="modal-enter max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    Download Auditable PDF Ledger
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Anonymized court-presentable PDF (no names or association branding; excess &amp; fine only) for {filtered.length} shown claim(s).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCourtPdfModal(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Page 2+ Schedule Grouping
                </div>
                {[
                  {
                    id: 'DEPARTMENT',
                    title: 'Department-Wise',
                    desc: 'Separate schedule per branch (B.Tech. CSE, ECE, IT, etc.)',
                  },
                  {
                    id: 'PHASE',
                    title: 'WPA / Petition Phase-Wise',
                    desc: 'Grouped by petition phase / batch number',
                  },
                  {
                    id: 'DEPT_CATEGORY',
                    title: 'Department & Fee Category',
                    desc: 'Splits each branch into Regular, TFW, and Concession schedules',
                  },
                  {
                    id: 'CATEGORY',
                    title: 'Fee Category-Wise',
                    desc: 'Grouped by Regular, TFW, and Custom Concession across all branches',
                  },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      courtPdfGrouping === opt.id
                        ? 'border-emerald-500/60 bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-white/[0.02]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="courtPdfGrouping"
                      value={opt.id}
                      checked={courtPdfGrouping === opt.id}
                      onChange={(e) => setCourtPdfGrouping(e.target.value)}
                      className="mt-0.5 text-emerald-500 focus:ring-emerald-500"
                    />
                    <div className="text-xs">
                      <div className="font-semibold text-slate-900 dark:text-white">{opt.title}</div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCourtPdfModal(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={downloadingPdf || filtered.length === 0}
                  onClick={handleDownloadCourtPdf}
                  className="btn-press px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloadingPdf ? 'Generating...' : 'Download PDF'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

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
