import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Send,
  CheckCircle2,
  AlertCircle,
  Upload,
  FileCheck2,
  Lock,
  Pencil,
  Loader2,
  Landmark,
  ShieldAlert,
  RotateCcw,
  Unlock,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  PAYMENT_STATUS,
  STREAM_GROUPS,
  buildDefaultSemesterInputs,
  calculateRefundSummary,
  computeCustomSemesterFees,
  computeEditDiff,
  formatDepartmentAbbrev,
  getSemesterFees,
  isTfwPetitioner,
  mapDeptToStreamGroup,
} from '../constants/feeTables.js';
import { auth } from '../firebase.js';
import { extractLinesFromPdfFile, parseBcrecReceipt } from '../utils/receiptParser.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const REQUIRED_SEMS = [2, 3, 4, 5, 6];

export function RefundCalculator({
  petitioner,
  eligibility,
  existingClaim,
  onClaimSaved,
  receiptBypass = false,
  receiptBypassReason = '',
  customFeeProfile = null,
  statusCheckError = '',
}) {
  const isFullEditUnlocked = Boolean(existingClaim?.unlockedForEdit);
  const isLocked = Boolean(existingClaim) && !isFullEditUnlocked;

  const detectedGroup = useMemo(
    () =>
      existingClaim?.branchGroup ||
      mapDeptToStreamGroup(petitioner.department || petitioner.dept || petitioner.branch),
    [existingClaim, petitioner]
  );

  const branchGroup = detectedGroup;
  const rawDept = String(
    petitioner.department || petitioner.dept || petitioner.branch || ''
  ).trim();
  const isTfw = useMemo(
    () => Boolean(existingClaim?.isTfw ?? isTfwPetitioner(petitioner)),
    [existingClaim, petitioner]
  );
  const customFees = useMemo(() => {
    if (customFeeProfile) {
      return computeCustomSemesterFees(detectedGroup, customFeeProfile, isTfw);
    }
    if (existingClaim?.hasCustomFees && Array.isArray(existingClaim?.breakdown)) {
      const map = {};
      for (const b of existingClaim.breakdown) {
        if (b?.sem) {
          map[b.sem] = {
            original: Number(b.originalFee) || 0,
            revised: Number(b.revisedFee) || Number(b.originalFee) || 0,
          };
        }
      }
      return Object.keys(map).length > 0 ? map : null;
    }
    return null;
  }, [detectedGroup, customFeeProfile, existingClaim, isTfw]);
  const customFeeNote = existingClaim?.customFeeNote || customFeeProfile?.note || '';
  const hasCustomFees = Boolean(existingClaim?.hasCustomFees || customFees);
  const [inputs, setInputs] = useState(() => {
    if (existingClaim?.breakdown?.length >= 6) {
      return existingClaim.breakdown.map((b) => ({
        sem: b.sem,
        status: b.status,
        actualPaid: b.actualPaid,
        finePaid: b.finePaid,
        arrearPaid: b.arrearPaid || 0,
      }));
    }
    const initTfw = Boolean(existingClaim?.isTfw ?? isTfwPetitioner(petitioner));
    return buildDefaultSemesterInputs(detectedGroup, {
      isTfw: initTfw,
      customFees: customFeeProfile ? computeCustomSemesterFees(detectedGroup, customFeeProfile, initTfw) : null,
    });
  });

  // Receipt parsing state
  const [parsingReceipts, setParsingReceipts] = useState(false);
  const [receiptLogs, setReceiptLogs] = useState([]);
  const [verifiedSems, setVerifiedSems] = useState(
    () => existingClaim?.verifiedReceipts || {}
  );
  const [duplicateQueue, setDuplicateQueue] = useState([]);

  // Edit-after-parse & receipt-bypass state
  const [isEditing, setIsEditing] = useState(false);
  const [bypassContinued, setBypassContinued] = useState(false);
  const [manualFilledSems, setManualFilledSems] = useState({});
  const [showEditModal, setShowEditModal] = useState(false);
  const [editReason, setEditReason] = useState(existingClaim?.editReason || '');

  // Bank details state
  const [bank, setBank] = useState(() => ({
    accountName: existingClaim?.bankDetails?.accountName || petitioner.fullName || petitioner.name || '',
    accountNumber: existingClaim?.bankDetails?.accountNumber || '',
    confirmAccountNumber: existingClaim?.bankDetails?.accountNumber || '',
    bankName: existingClaim?.bankDetails?.bankName || '',
    ifsc: existingClaim?.bankDetails?.ifsc || '',
    branch: existingClaim?.bankDetails?.branch || '',
    accountType: existingClaim?.bankDetails?.accountType || 'Savings',
  }));

  const [submitting, setSubmitting] = useState(false);
  const [savingSem78, setSavingSem78] = useState(false);
  const [sem78Dirty, setSem78Dirty] = useState(false);
  const [mobileTab, setMobileTab] = useState('summary');
  const [expandedSem, setExpandedSem] = useState(null);
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const ledgerRef = useRef(null);
  const prevAllParsedRef = useRef(false);

  const allRequiredParsed = useMemo(
    () => REQUIRED_SEMS.every((s) => Boolean(verifiedSems[s])),
    [verifiedSems]
  );
  const missingRequiredSems = useMemo(
    () => REQUIRED_SEMS.filter((s) => !verifiedSems[s]),
    [verifiedSems]
  );
  const requiredVerifiedCount = useMemo(
    () => REQUIRED_SEMS.filter((s) => Boolean(verifiedSems[s])).length,
    [verifiedSems]
  );
  const showLedger = isLocked || allRequiredParsed || (receiptBypass && bypassContinued);
  const needsBypassReason = receiptBypass && missingRequiredSems.length > 0;

  useEffect(() => {
    if (allRequiredParsed && !prevAllParsedRef.current && !isLocked) {
      setTimeout(() => {
        ledgerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
    prevAllParsedRef.current = allRequiredParsed;
  }, [allRequiredParsed, isLocked]);

  const summary = useMemo(() => {
    if (
      isLocked &&
      !sem78Dirty &&
      Array.isArray(existingClaim?.breakdown) &&
      existingClaim.breakdown.length > 0
    ) {
      return existingClaim;
    }
    return calculateRefundSummary(branchGroup, inputs, { isTfw, customFees, customFeeNote });
  }, [isLocked, sem78Dirty, existingClaim, branchGroup, inputs, isTfw, customFees, customFeeNote]);

  const editDiff = useMemo(
    () => computeEditDiff(summary.breakdown, verifiedSems),
    [summary.breakdown, verifiedSems]
  );
    const hasActualEdits = editDiff.list.length > 0;
  const requiresReason = hasActualEdits || needsBypassReason;
  const requiresBankDetails = Number(summary.netCashRefundDue || 0) > 0;
  const bankLocked =
    isLocked && !(sem78Dirty && requiresBankDetails && !existingClaim?.bankDetails);

  const handleContinueBypass = () => {
    setBypassContinued(true);
    setIsEditing(true);
    setTimeout(() => {
      ledgerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  };

  const handleResetToParsed = () => {
    const defaults = buildDefaultSemesterInputs(branchGroup, { isTfw, customFees });
    setInputs(
      defaults.map((row) => {
        const v = verifiedSems[row.sem];
        return v
          ? {
              sem: row.sem,
              status: v.status || row.status,
              actualPaid: v.academicPaid ?? row.actualPaid,
              finePaid: v.finePaid ?? 0,
              arrearPaid: v.arrearPaid ?? 0,
            }
          : row;
      })
    );
    setEditReason('');
    setManualFilledSems({});
    setIsEditing(receiptBypass && bypassContinued);
  };

  const updateRow = (sem, patch) => {
    const fees = getSemesterFees(branchGroup, isTfw, customFees);
    setManualFilledSems((prev) => ({ ...prev, [sem]: true }));
    setInputs((prev) =>
      prev.map((row) => {
        if (row.sem !== sem) return row;
        const next = { ...row, ...patch };
        if (patch.status) {
          if (patch.status === PAYMENT_STATUS.PAID_REVISED) next.actualPaid = fees[sem].revised;
          else if (patch.status === PAYMENT_STATUS.PAID_ORIGINAL) next.actualPaid = fees[sem].original;
          else next.actualPaid = 0;
        }
        return next;
      })
    );
  };

  const applyParsedReceipt = (parsed, mode = 'replace') => {
    const fees = getSemesterFees(branchGroup, isTfw, customFees);
    const targetAllocs = isLocked
      ? parsed.allocations.filter((a) => a.sem === 7 || a.sem === 8)
      : parsed.allocations;
    if (targetAllocs.length === 0) return;
    const allocMap = new Map(targetAllocs.map((a) => [a.sem, a]));

    setVerifiedSems((prev) => {
      const next = { ...prev };
      for (const alloc of targetAllocs) {
        const existing = prev[alloc.sem];
        if (mode === 'sum' && existing) {
          const totalAcademic = (Number(existing.academicPaid) || 0) + (Number(alloc.academicPaid) || 0);
          const totalFine = (Number(existing.finePaid) || 0) + (Number(alloc.finePaid) || 0);
          const totalArrear = (Number(existing.arrearPaid) || 0) + (Number(alloc.arrearPaid) || 0);
          const master = fees[alloc.sem] || fees[7];
          const combinedStatus =
            totalAcademic <= master.original ? PAYMENT_STATUS.PAID_ORIGINAL : PAYMENT_STATUS.PAID_REVISED;
          const mergedNos = [existing.receiptNo, parsed.receiptNo].filter(Boolean);
          next[alloc.sem] = {
            receiptNo: [...new Set(mergedNos)].join(', '),
            status: combinedStatus,
            hostelExcluded: (Number(existing.hostelExcluded) || 0) + (Number(parsed.hostelExcluded) || 0),
            academicPaid: totalAcademic,
            finePaid: totalFine,
            arrearPaid: totalArrear,
            fromCombined:
              existing.fromCombined ||
              (parsed.isCombined ? `${parsed.startSem} to ${parsed.endSem}` : null),
          };
        } else {
          next[alloc.sem] = {
            receiptNo: parsed.receiptNo,
            status: alloc.status,
            hostelExcluded: parsed.hostelExcluded,
            academicPaid: alloc.academicPaid,
            finePaid: alloc.finePaid,
            arrearPaid: alloc.arrearPaid || 0,
            fromCombined: parsed.isCombined ? `${parsed.startSem} to ${parsed.endSem}` : null,
          };
        }
      }
      return next;
    });

    setInputs((prev) =>
      prev.map((row) => {
        const alloc = allocMap.get(row.sem);
        if (!alloc) return row;
        if (mode === 'sum') {
          const existing = verifiedSems[row.sem];
          if (existing) {
            const totalAcademic = (Number(existing.academicPaid) || 0) + (Number(alloc.academicPaid) || 0);
            const totalFine = (Number(existing.finePaid) || 0) + (Number(alloc.finePaid) || 0);
            const totalArrear = (Number(existing.arrearPaid) || 0) + (Number(alloc.arrearPaid) || 0);
            const master = fees[row.sem] || fees[7];
            return {
              ...row,
              status:
                totalAcademic <= master.original ? PAYMENT_STATUS.PAID_ORIGINAL : PAYMENT_STATUS.PAID_REVISED,
              actualPaid: totalAcademic,
              finePaid: totalFine,
              arrearPaid: totalArrear,
            };
          }
        }
        return {
          ...row,
          status: alloc.status,
          actualPaid: alloc.academicPaid,
          finePaid: alloc.finePaid,
          arrearPaid: alloc.arrearPaid || 0,
        };
      })
    );
    if (isLocked) {
      setSem78Dirty(true);
    }
  };

  const handleReceiptUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || parsingReceipts) return;

    setParsingReceipts(true);
    setSubmitError('');
    const newLogs = [];
    const queuedDuplicates = [];
    const workingVerified = { ...verifiedSems };
    const petRolls = [petitioner.collegeRoll, petitioner.universityRoll, petitioner.rollNo]
      .filter(Boolean)
      .map((r) => String(r).trim());

    for (const file of files) {
      try {
        const lines = await extractLinesFromPdfFile(file);
        const parsed = parseBcrecReceipt(lines, branchGroup, { isTfw, customFees });

        const recRolls = [parsed.collegeRoll, parsed.universityRoll].filter(Boolean);
        if (petRolls.length > 0 && recRolls.length > 0 && !recRolls.some((r) => petRolls.includes(r))) {
          throw new Error(
            `Roll Number mismatch (Receipt: ${recRolls.join(' / ')}, Account: ${petRolls.join(' / ')}).`
          );
        }

        const effectiveAllocs = isLocked
          ? parsed.allocations.filter((a) => a.sem === 7 || a.sem === 8)
          : parsed.allocations;

        if (isLocked && effectiveAllocs.length === 0) {
          throw new Error(
            'Semesters 2–6 are locked. Only 7th or 8th Semester Fee Receipts can be uploaded here.'
          );
        }

        const conflicts = effectiveAllocs
          .filter((a) => Boolean(workingVerified[a.sem]))
          .map((a) => ({
            sem: a.sem,
            existing: workingVerified[a.sem],
            incoming: a,
          }));

        if (conflicts.length > 0) {
          queuedDuplicates.push({ fileName: file.name, parsed, conflicts });
          continue;
        }

        for (const alloc of effectiveAllocs) {
          workingVerified[alloc.sem] = {
            receiptNo: parsed.receiptNo,
            status: alloc.status,
            hostelExcluded: parsed.hostelExcluded,
            academicPaid: alloc.academicPaid,
            finePaid: alloc.finePaid,
            arrearPaid: alloc.arrearPaid || 0,
            fromCombined: parsed.isCombined ? `${parsed.startSem} to ${parsed.endSem}` : null,
          };
        }
        applyParsedReceipt(parsed, 'replace');

        const semDesc = effectiveAllocs
          .map((a) => `Sem ${a.sem}: ${inr(a.academicPaid)}`)
          .join(', ');
        const parts = [
          parsed.isCombined
            ? `Combined (${parsed.startSem} to ${parsed.endSem}) → ${semDesc}`
            : `${semDesc} Academic${parsed.isTfw ? ' (TFW)' : ''}`,
        ];
        if (parsed.receiptCount > 1) parts.push(`${parsed.receiptCount} pages tallied`);
        if (parsed.finePaid > 0) parts.push(`${inr(parsed.finePaid)} Fine`);
        if (parsed.arrearPaid > 0) parts.push(`${inr(parsed.arrearPaid)} Arrear`);
        if (parsed.hostelExcluded > 0) parts.push(`${inr(parsed.hostelExcluded)} Hostel excluded`);
        newLogs.push({ ok: true, file: file.name, msg: parts.join(' · ') });
      } catch (err) {
        newLogs.push({ ok: false, file: file.name, msg: err.message });
      }
    }

    if (queuedDuplicates.length > 0) {
      setDuplicateQueue((prev) => [...prev, ...queuedDuplicates]);
    }
    if (newLogs.length > 0) {
      setReceiptLogs((prev) => [...newLogs, ...prev].slice(0, 12));
    }
    setParsingReceipts(false);
    e.target.value = '';
  };

  const handleDuplicateDecision = (action) => {
    const current = duplicateQueue[0];
    if (!current) return;
    if (action === 'sum') {
      applyParsedReceipt(current.parsed, 'sum');
      const semList = current.conflicts.map((c) => `Sem ${c.sem}`).join(', ');
      setReceiptLogs((prev) =>
        [
          {
            ok: true,
            file: current.fileName,
            msg: `Summed into existing ${semList} (${inr(current.parsed.totalAcademicOnReceipt)} Academic added)`,
          },
          ...prev,
        ].slice(0, 12)
      );
    } else {
      const semList = current.conflicts.map((c) => `Sem ${c.sem}`).join(', ');
      setReceiptLogs((prev) =>
        [
          {
            ok: false,
            file: current.fileName,
            msg: `Skipped duplicate receipt for ${semList} (kept existing amount)`,
          },
          ...prev,
        ].slice(0, 12)
      );
    }
    setDuplicateQueue((prev) => prev.slice(1));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setSubmitError('');

    if (statusCheckError) {
      setSubmitError(statusCheckError);
      return;
    }

    if (receiptBypass && missingRequiredSems.length > 0) {
      const unfilled = missingRequiredSems.filter((s) => !manualFilledSems[s]);
      if (unfilled.length > 0) {
        const labels = unfilled.map((s) => `${s}${s === 2 ? 'nd' : s === 3 ? 'rd' : 'th'} Sem`);
        setSubmitError(
          `Please manually enter or confirm the remaining mandatory semester(s): ${labels.join(', ')}.`
        );
        return;
      }
    }

    if (requiresReason && !editReason.trim()) {
      setSubmitError(
        needsBypassReason
          ? 'Please state the reason for the missing receipt(s) and manual entry.'
          : 'Please state the reason for editing the auto-parsed amounts.'
      );
      return;
    }
    if (requiresBankDetails) {
      const acct = bank.accountNumber.replace(/\s+/g, '');
      const confirmAcct = bank.confirmAccountNumber.replace(/\s+/g, '');
      if (!/^\d{6,20}$/.test(acct)) {
        setSubmitError('Enter a valid Bank Account Number (6–20 digits).');
        return;
      }
      if (acct !== confirmAcct) {
        setSubmitError('Bank Account Number and Confirm Account Number do not match.');
        return;
      }
      const ifsc = bank.ifsc.trim().toUpperCase();
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
        setSubmitError('Enter a valid 11-character IFSC Code (e.g. SBIN0001234).');
        return;
      }
    }

    setShowSubmitModal(true);
  };

  const executeSubmit = async () => {
    setShowSubmitModal(false);
    setSubmitting(true);
    setSubmitError('');
    try {
      const acct = bank.accountNumber.replace(/\s+/g, '');
      const confirmAcct = bank.confirmAccountNumber.replace(/\s+/g, '');
      const ifsc = bank.ifsc.trim().toUpperCase();
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Session expired. Please sign in again.');

      const res = await fetch('/api/claims/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          branchGroup,
          isTfw,
          semesterInputs: inputs,
          bankDetails: requiresBankDetails
            ? { ...bank, accountNumber: acct, confirmAccountNumber: confirmAcct, ifsc }
            : null,
          wasEdited: requiresReason,
          editReason: requiresReason ? editReason.trim() : '',
          verifiedReceipts: verifiedSems,
        }),
      });

      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('API returned non-JSON response. Make sure the API server is running.');
      }
      if (!res.ok) throw new Error(data.error || 'Failed to submit claim.');
      onClaimSaved?.(data.claim);
      setSem78Dirty(false);
      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 60);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveSem78Update = async () => {
    if (savingSem78) return;
    setSavingSem78(true);
    setSubmitError('');
    try {
      const acct = bank.accountNumber.replace(/\s+/g, '');
      const confirmAcct = bank.confirmAccountNumber.replace(/\s+/g, '');
      const ifsc = bank.ifsc.trim().toUpperCase();
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Session expired. Please sign in again.');

      const res = await fetch('/api/claims/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          mode: 'update_sem_7_8',
          branchGroup,
          isTfw,
          semesterInputs: inputs,
          bankDetails:
            requiresBankDetails && !existingClaim?.bankDetails
              ? { ...bank, accountNumber: acct, confirmAccountNumber: confirmAcct, ifsc }
              : existingClaim?.bankDetails || null,
          verifiedReceipts: verifiedSems,
        }),
      });

      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('API returned non-JSON response. Make sure the API server is running.');
      }
      if (!res.ok) throw new Error(data.error || 'Failed to save 7th/8th Semester update.');
      setSem78Dirty(false);
      onClaimSaved?.(data.claim);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSavingSem78(false);
    }
  };

  const handleDiscardSem78 = () => {
    const defaults = buildDefaultSemesterInputs(branchGroup, { isTfw, customFees });
    if (Array.isArray(existingClaim?.breakdown) && existingClaim.breakdown.length > 0) {
      setInputs(
        existingClaim.breakdown.map((b) => ({
          sem: b.sem,
          status: b.status,
          actualPaid: b.actualPaid,
          finePaid: b.finePaid || 0,
          arrearPaid: b.arrearPaid || 0,
        }))
      );
    } else {
      setInputs(defaults);
    }
    setVerifiedSems(existingClaim?.verifiedReceipts || {});
    setSem78Dirty(false);
    setSubmitError('');
  };

  const studentName = petitioner.fullName || petitioner.name || 'Petitioner';
  const uniRoll = petitioner.universityRoll || petitioner.rollNo || '-';
  const colRoll = petitioner.collegeRoll || '-';
  const dept = formatDepartmentAbbrev(petitioner.department || petitioner.dept || petitioner.branch || '-');
  const phone = petitioner.phone || petitioner.contactNo || petitioner.mobile || '-';
  const petitionGroup =
    petitioner.group || petitioner.phase || petitioner.petitionNumber || petitioner.collectionName || '-';
  const caseSerial = petitioner.caseSerialNumber || petitioner.serialNumber || '-';

  return (
    <div className="space-y-6 print:space-y-2.5">
      {/* Print-Only Official Legal Header & Firestore Petition Dossier */}
      <div className="hidden print-only border-b-2 border-slate-900 pb-2 mb-2">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-base font-extrabold uppercase tracking-wide text-slate-900">
              Students Welfare Association of Bengal (वकालतनामा)
            </h1>
            <p className="text-xs font-bold text-slate-800">
              Fee Refund &amp; Semester Adjustment Claim Sheet (B.Tech 2023–2027)
            </p>
          </div>
          <div className="text-right text-[10px] text-slate-600 tabular-nums">
            <div>Claim ID: {existingClaim?.uid || petitioner.uid || petitioner.id || '-'}</div>
            <div>Submitted: {existingClaim?.submittedAt ? new Date(existingClaim.submittedAt).toLocaleDateString('en-IN') : '-'}</div>
          </div>
        </div>
        <p className="text-[10px] text-slate-600 mt-1">
          Pursuant to Supreme Court Judgment in Civil Appeal @ SLP (C) No. 13237 of 2026 (2026 INSC 1120, dated 14.10.2026) &amp; Calcutta High Court Division Bench MAT 268/2026 (dated 23.03.2026).
        </p>

        <div className="mt-2 pt-2 border-t border-slate-300 grid grid-cols-2 gap-x-6 gap-y-1 text-[10.5px]">
          <div><span className="text-slate-700">Name:</span> <strong>{studentName}</strong></div>
          <div><span className="text-slate-700">Department:</span> <strong>{dept}</strong></div>
          <div><span className="text-slate-700">College Roll:</span> <strong className="tabular-nums">{colRoll}</strong></div>
          <div><span className="text-slate-700">University Roll:</span> <strong className="tabular-nums">{uniRoll}</strong></div>
          <div><span className="text-slate-700">Email:</span> <strong>{petitioner.email || '-'}</strong></div>
          <div><span className="text-slate-700">Phone:</span> <strong className="tabular-nums">{phone}</strong></div>
          <div><span className="text-slate-700">Fee Stream:</span> <strong>{STREAM_GROUPS[branchGroup].label}{isTfw ? ' (TFW)' : hasCustomFees ? ' (Custom Concession)' : ''}</strong></div>
          <div><span className="text-slate-700">Petition / Group:</span> <strong>{petitionGroup}{caseSerial !== '-' ? ` (#${caseSerial})` : ''}</strong></div>
        </div>
      </div>

      {/* Full-Edit Unlocked Banner */}
      {isFullEditUnlocked && (
        <div className="no-print rounded-xl border border-amber-500/40 bg-amber-500/[0.08] p-4 flex items-start gap-3">
          <Unlock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">
              Profile Unlocked for Edit
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Your claim has been unlocked by the Core 0 team. Update your receipts, fee figures, or bank details below and submit again—your claim will automatically re-lock upon submission.
            </p>
          </div>
        </div>
      )}

      {/* Locked Post-Submission Banner (Screen only; print uses official header above) */}
      {isLocked && (
        <div className="no-print rounded-xl border border-emerald-500/35 bg-emerald-500/[0.07] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Lock className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                Claim Submitted &amp; Locked
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Your fee ledger and bank details are permanently recorded on your account. To request a correction, contact the Core 0 Legal Team to reset your submission.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={async () => {
              const { downloadOfficialClaimPdf } = await import('../utils/claimPdfGenerator.js');
              downloadOfficialClaimPdf({ petitioner, summary, existingClaim, bank });
            }}
            className="no-print btn-press px-4 py-2 rounded-lg bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0"
          >
            <Download className="w-4 h-4" />
            Download Claim Sheet (PDF)
          </button>
        </div>
      )}

      {/* Mobile Section Switcher */}
      {showLedger && (
        <div className="no-print md:hidden sticky top-14 z-20 -mx-4 px-4 py-2 bg-slate-50/90 dark:bg-[#07080d]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 shadow-sm text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMobileTab('summary')}
              className={`py-2 rounded-xl transition-all ${
                mobileTab === 'summary'
                  ? 'bg-saffron-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('semesters')}
              className={`py-2 rounded-xl transition-all ${
                mobileTab === 'semesters'
                  ? 'bg-saffron-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Semesters ({summary.breakdown.length})
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('bank')}
              className={`py-2 rounded-xl transition-all ${
                mobileTab === 'bank'
                  ? 'bg-saffron-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Bank{requiresBankDetails ? '' : ' / Status'}
            </button>
          </div>
        </div>
      )}

      {/* Preloaded Student Profile (Screen only; print uses compact dossier header) */}
      <div
        className={`no-print bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-4 ${
          showLedger && mobileTab !== 'summary' ? 'hidden md:block' : ''
        }`}
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 text-xs sm:text-sm">
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-500">Name</span>
            <span className="font-semibold text-slate-900 dark:text-white">{studentName}</span>
          </div>
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-500">University Roll</span>
            <span className="tabular-nums font-semibold text-slate-900 dark:text-white">{uniRoll}</span>
          </div>
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-500">College Roll / Dept</span>
            <span className="tabular-nums font-semibold text-slate-900 dark:text-white">{colRoll} · {dept}</span>
          </div>
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-500">
              Fee Stream Group
            </span>
            <span className="font-semibold text-slate-900 dark:text-white text-xs sm:text-sm">
              {STREAM_GROUPS[branchGroup].label}
            </span>
          </div>
        </div>
        {!rawDept && (
          <div className="mt-3 p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs">
            Your Vakalatnama profile is missing a Department/Branch. Contact the Core 0 team before submitting.
          </div>
        )}
      </div>

      {/* Locked State: 7th & 8th Semester Receipt Upload */}
      {isLocked && (
        <div
          className={`no-print bg-white dark:bg-[#0c101a] border border-saffron-500/35 rounded-2xl p-3.5 sm:p-4 space-y-3 ${
            showLedger && mobileTab !== 'summary' ? 'hidden md:block' : ''
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-saffron-500 shrink-0" />
                <span>7th &amp; 8th Semester Fee Receipt Submission</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Semesters 2–6 are locked. You can upload or update your 7th Semester (if required) and 8th Semester Fee Receipt PDFs here.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label
                className={`btn-press inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-white text-xs font-semibold ${
                  parsingReceipts
                    ? 'bg-slate-500 cursor-not-allowed opacity-75'
                    : 'bg-saffron-500 hover:bg-saffron-600 cursor-pointer'
                }`}
              >
                {parsingReceipts ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                {parsingReceipts ? 'Parsing...' : 'Upload 7th / 8th Sem PDF'}
                <input
                  type="file"
                  accept="application/pdf"
                  multiple
                  disabled={parsingReceipts}
                  onChange={handleReceiptUpload}
                  className="hidden"
                />
              </label>
              {sem78Dirty && (
                <>
                  <button
                    type="button"
                    onClick={handleSaveSem78Update}
                    disabled={savingSem78 || parsingReceipts}
                    className="btn-press px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    {savingSem78 ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    {savingSem78 ? 'Saving...' : 'Save 7th/8th Sem Update'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDiscardSem78}
                    disabled={savingSem78}
                    className="btn-press px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Discard
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            {[7, 8].map((sem) => {
              const v = verifiedSems[sem];
              return (
                <span
                  key={sem}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-medium ${
                    v
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-50 dark:bg-[#07080d] border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>{sem}th Sem:</span>
                  <span className="tabular-nums font-semibold">
                    {v ? `${inr(v.academicPaid)} (${v.receiptNo || 'PDF'})` : 'Not uploaded'}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Receipt Upload Section (Compact once 2nd-6th Sem are verified) */}
      {!isLocked && (
        <div
          className={`no-print bg-white dark:bg-[#0c101a] rounded-xl ${
            allRequiredParsed
              ? 'border border-emerald-500/35 px-4 py-3'
              : 'border border-dashed border-saffron-500/50 p-5 space-y-4'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                {allRequiredParsed ? (
                  <FileCheck2 className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <Upload className="w-4 h-4 text-saffron-500 shrink-0" />
                )}
                {allRequiredParsed
                  ? 'All Required Receipts Verified (2nd–6th Sem)'
                  : 'Upload Fee Receipts (2nd – 6th Sem Required, 7th & 8th Sem If Paid)'}
              </h3>
              {!allRequiredParsed && (
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Upload only the original parsable Money Receipt PDFs downloaded from the college portal. Hostel charges are automatically excluded and late fines/arrears are separated.
                </p>
              )}
            </div>
            <label
              className={`btn-press inline-flex items-center justify-center gap-2 rounded-lg text-white text-xs font-semibold shrink-0 ${
                allRequiredParsed ? 'px-3 py-1.5' : 'px-4 py-2'
              } ${
                parsingReceipts
                  ? 'bg-slate-500 cursor-not-allowed opacity-75'
                  : 'bg-saffron-500 hover:bg-saffron-600 cursor-pointer'
              }`}
            >
              {parsingReceipts ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              {parsingReceipts
                ? 'Parsing Receipts...'
                : allRequiredParsed
                ? 'Add 7th/8th or Replace PDF'
                : 'Select PDF Receipts'}
              <input
                type="file"
                accept="application/pdf"
                multiple
                disabled={parsingReceipts}
                onChange={handleReceiptUpload}
                className="hidden"
              />
            </label>
          </div>

          {parsingReceipts && (
            <div className="mt-3 p-3 rounded-xl bg-saffron-500/10 border border-saffron-500/30 text-saffron-600 dark:text-saffron-300 text-xs font-medium flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              Reading and verifying your PDF receipts. Please do not close or re-upload until parsing finishes.
            </div>
          )}

          {/* Required Semester Checklist + Animated Progress Bar */}
          {!allRequiredParsed && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-400">
                  Required Receipts Progress
                </span>
                <span className="tabular-nums font-bold text-saffron-600 dark:text-saffron-400">
                  {requiredVerifiedCount} / {REQUIRED_SEMS.length} Verified
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-saffron-500 rounded-full transition-[width] duration-300 ease-[var(--ease-out)]"
                  style={{ width: `${(requiredVerifiedCount / REQUIRED_SEMS.length) * 100}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                {[2, 3, 4, 5, 6, 7, 8].map((sem) => {
                  const done = Boolean(verifiedSems[sem]);
                  const isOptional = sem >= 7;
                  return (
                    <span
                      key={sem}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors duration-150 ${
                        done
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                          : isOptional
                          ? 'bg-slate-100 dark:bg-slate-800/60 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {done && <FileCheck2 className="w-3.5 h-3.5" />}
                      {sem}
                      {sem === 2 ? 'nd' : sem === 3 ? 'rd' : 'th'} Sem{' '}
                      {done ? 'Verified' : isOptional ? '(If Paid)' : '(Required)'}
                    </span>
                  );
                })}
              </div>

              {receiptBypass && (
                <div className="mt-3 p-3.5 rounded-xl border border-indigo-500/35 bg-indigo-500/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-slate-700 dark:text-slate-200">
                    <div className="font-bold text-indigo-700 dark:text-indigo-300">
                      Receipt Bypass Enabled
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                      Upload whichever PDF receipts you have to auto-parse them, then click{' '}
                      <strong>Continue to Fill Rest Manually</strong> to enter the remaining mandatory semester(s).
                      {receiptBypassReason ? ` (${receiptBypassReason})` : ''}
                    </p>
                  </div>
                  {!bypassContinued && (
                    <button
                      type="button"
                      onClick={handleContinueBypass}
                      className="btn-press px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0"
                    >
                      Continue to Fill Rest Manually
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {receiptLogs.length > 0 && (!allRequiredParsed || receiptLogs.some((l) => !l.ok)) && (
            <div className="space-y-1.5 pt-2">
              {receiptLogs.map((log, i) => (
                <div
                  key={i}
                  className={`text-xs px-3 py-1.5 rounded-lg flex items-center gap-2 ${
                    log.ok
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-500/10 text-red-600 dark:text-red-400'
                  }`}
                >
                  {log.ok ? (
                    <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="font-semibold">{log.file}:</span>
                  <span>{log.msg}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Fee Ledger + Summary + Bank Form (Shown when Sems 2-6 are verified, already submitted, or receipt-bypassed) */}
      {showLedger && (
        <form data-enter onSubmit={handleSubmit} className="space-y-6">
          {/* Semester-Wise Ledger Table (Desktop) + Compact Cards (Mobile) */}
          <div
            ref={ledgerRef}
            className={`scroll-mt-16 bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden print-card ${
              mobileTab !== 'semesters' ? 'hidden md:block' : ''
            }`}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base flex flex-wrap items-center gap-2">
                  <span>Academic Fee Ledger (2nd – 8th Semester, Without Hostel)</span>
                  {isTfw && (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 border border-indigo-500/30">
                      TFW
                    </span>
                  )}
                  {hasCustomFees && (
                    <span
                      title={customFeeNote || 'Custom fee concession applied'}
                      className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/15 text-violet-600 dark:text-violet-300 border border-violet-500/30"
                    >
                      Custom Concession{customFeeNote ? `: ${customFeeNote}` : ''}
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isLocked
                    ? 'Submitted figures locked on your account.'
                    : isEditing
                    ? 'Discrepancy edit mode enabled. Please provide your reason below.'
                    : 'View-only figures auto-parsed from your uploaded BCREC receipts.'}
                </p>
              </div>
              {!isLocked && !isEditing && (
                <button
                  type="button"
                  onClick={() => setShowEditModal(true)}
                  className="no-print px-3 py-1.5 rounded-xl border border-amber-500/40 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  Report Discrepancy / Edit
                </button>
              )}
              {!isLocked && isEditing && (
                <button
                  type="button"
                  onClick={handleResetToParsed}
                  className="no-print px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset to Parsed Values
                </button>
              )}
            </div>

            {/* Mobile Compact Semester Cards */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {summary.breakdown.map((row) => {
                const rowDisabled = isLocked || !isEditing;
                const isExpanded = expandedSem === row.sem;
                return (
                  <div key={row.sem} className="p-3.5 space-y-2">
                    <button
                      type="button"
                      onClick={() => setExpandedSem(isExpanded ? null : row.sem)}
                      className="w-full flex items-center justify-between gap-2 text-left"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                          <span>{row.label}</span>
                          {verifiedSems[row.sem] && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              PDF
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                          Paid: {inr(row.actualPaid)} · Orig: {inr(row.originalFee)}
                          {row.finePaid > 0 ? ` · Fine: ${inr(row.finePaid)}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="tabular-nums font-bold text-sm text-saffron-500">
                            {inr(row.totalRefundable)}
                          </div>
                          <div className="text-[10px] text-slate-400">Excess</div>
                        </div>
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4 text-slate-400" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 gap-2 text-xs">
                        <div className="col-span-2">
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Payment Status
                          </label>
                          <select
                            disabled={rowDisabled}
                            value={row.status}
                            onChange={(e) => updateRow(row.sem, { status: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07080d] text-xs disabled:opacity-65"
                          >
                            <option value={PAYMENT_STATUS.PAID_REVISED}>Paid Revised Fee</option>
                            <option value={PAYMENT_STATUS.PAID_ORIGINAL}>Paid Original Fee</option>
                            <option value={PAYMENT_STATUS.NOT_PAID}>Not Paid Yet</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Actual Paid (₹)
                          </label>
                          <input
                            type="number"
                            min="0"
                            disabled={rowDisabled || row.status === PAYMENT_STATUS.NOT_PAID}
                            value={row.actualPaid}
                            onChange={(e) => updateRow(row.sem, { actualPaid: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07080d] text-xs font-semibold disabled:opacity-65"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Late Fine (₹)
                          </label>
                          <input
                            type="number"
                            min="0"
                            disabled={rowDisabled}
                            value={row.finePaid}
                            onChange={(e) => updateRow(row.sem, { finePaid: e.target.value })}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07080d] text-xs font-semibold disabled:opacity-65"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="p-3.5 bg-slate-50 dark:bg-navy-900 flex items-center justify-between text-xs font-bold">
                <span className="text-slate-700 dark:text-slate-200">Total Excess (2nd–8th Sem)</span>
                <span className="tabular-nums text-saffron-500 text-sm">{inr(summary.grossRefundable)}</span>
              </div>
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="print-table w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-navy-900 text-xs uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Semester</th>
                    <th className="px-4 py-3">Original Fee</th>
                    <th className="px-4 py-3">Payment Status</th>
                    <th className="px-4 py-3">Actual Paid (₹)</th>
                    <th className="px-4 py-3">Late Fine (₹)</th>
                    <th className="px-4 py-3">Arrear Paid (₹)</th>
                    <th className="px-4 py-3 text-right">Excess Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {summary.breakdown.map((row) => {
                    const rowDisabled = isLocked || !isEditing;
                    const changedFields = editDiff.bySem[row.sem] || [];
                    const isRowEdited = changedFields.length > 0;
                    const isMissingMandatory =
                      receiptBypass && REQUIRED_SEMS.includes(row.sem) && !verifiedSems[row.sem];
                    const isManualConfirmed = Boolean(manualFilledSems[row.sem]);
                    const fieldRing = (field) =>
                      changedFields.includes(field) || (isMissingMandatory && !isManualConfirmed)
                        ? 'border-amber-500 bg-amber-500/10'
                        : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#07080d]';

                    return (
                      <tr key={row.sem} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{row.label}</span>
                            {isRowEdited ? (
                              <span
                                title={`Edited: ${changedFields.join(', ')}`}
                                className="no-print inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-600 dark:text-amber-400"
                              >
                                EDITED
                              </span>
                            ) : isMissingMandatory ? (
                              <span
                                title="No PDF uploaded — fill or confirm manually"
                                className={`no-print inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  isManualConfirmed
                                    ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                                    : 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {isManualConfirmed ? 'MANUAL' : 'MANUAL REQUIRED'}
                              </span>
                            ) : (
                              verifiedSems[row.sem] && (
                                <span
                                  title={`Receipt ${verifiedSems[row.sem].receiptNo} verified`}
                                  className="no-print inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                >
                                  PDF
                                </span>
                              )
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{row.session}</div>
                        </td>
                        <td className="tabular-nums px-4 py-3 font-medium text-slate-600 dark:text-slate-300">
                          {inr(row.originalFee)}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            disabled={rowDisabled}
                            value={row.status}
                            onChange={(e) => updateRow(row.sem, { status: e.target.value })}
                            className={`no-print px-2.5 py-1.5 rounded-lg border text-xs font-medium text-slate-900 dark:text-white disabled:opacity-65 disabled:cursor-not-allowed ${fieldRing('status')}`}
                          >
                            <option value={PAYMENT_STATUS.PAID_REVISED}>Paid Revised Fee</option>
                            <option value={PAYMENT_STATUS.PAID_ORIGINAL}>Paid Original Fee</option>
                            <option value={PAYMENT_STATUS.NOT_PAID}>Not Paid Yet</option>
                          </select>
                          <span className="hidden print-only text-xs">{row.status.replace('_', ' ')}</span>
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min="0"
                            disabled={rowDisabled || row.status === PAYMENT_STATUS.NOT_PAID}
                            value={row.actualPaid}
                            onChange={(e) => updateRow(row.sem, { actualPaid: e.target.value })}
                            className={`w-28 px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-65 disabled:cursor-not-allowed ${fieldRing('actualPaid')}`}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min="0"
                            disabled={rowDisabled}
                            value={row.finePaid}
                            onChange={(e) => updateRow(row.sem, { finePaid: e.target.value })}
                            className={`w-24 px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-65 disabled:cursor-not-allowed ${fieldRing('finePaid')}`}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min="0"
                            disabled={rowDisabled}
                            value={row.arrearPaid}
                            onChange={(e) => updateRow(row.sem, { arrearPaid: e.target.value })}
                            className={`w-24 px-2.5 py-1.5 rounded-lg border text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-65 disabled:cursor-not-allowed ${fieldRing('arrearPaid')}`}
                          />
                        </td>
                        <td className="tabular-nums px-4 py-3 text-right font-bold text-saffron-600 dark:text-saffron-400">
                          {inr(row.totalRefundable)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
              <tr className="bg-slate-50 dark:bg-navy-900/90 border-t-2 border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white">
                <td className="px-4 py-3" colSpan={3}>
                  Total (2nd – 8th Semester)
                </td>
                <td className="tabular-nums px-4 py-3">
                  {inr(summary.breakdown.reduce((s, r) => s + r.actualPaid, 0))}
                </td>
                <td className="tabular-nums px-4 py-3">
                  {inr(summary.breakdown.reduce((s, r) => s + r.finePaid, 0))}
                </td>
                <td className="tabular-nums px-4 py-3">
                  {inr(summary.breakdown.reduce((s, r) => s + (r.arrearPaid || 0), 0))}
                </td>
                <td className="tabular-nums px-4 py-3 text-right text-saffron-600 dark:text-saffron-400">
                  {inr(summary.grossRefundable)}
                </td>
              </tr>
            </tfoot>
          </table>
            </div>

            {(requiresReason || existingClaim?.editReason) && (
              <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-amber-500/5">
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 mb-1.5">
                  {needsBypassReason
                    ? 'Reason for Missing Receipt(s) / Manual Entry'
                    : 'Reason for Editing Auto-Parsed Amounts'}{' '}
                  {!isLocked && '*'}
                </label>
                <textarea
                  rows={2}
                  required={requiresReason && !isLocked}
                  disabled={isLocked}
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder={
                    needsBypassReason
                      ? 'Explain why receipt(s) are missing (e.g., 4th sem paid twice, adjusted in 5th sem)...'
                      : 'Explain the discrepancy in the parsed receipt figures (e.g., partial payment receipt, fine misclassified, etc.)...'
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#07080d] border border-amber-500/40 text-sm text-slate-900 dark:text-white disabled:opacity-70"
                />
              </div>
            )}
          </div>

          {/* Live Settlement Summary Banner */}
          <div className={`space-y-2.5 sm:space-y-3 ${mobileTab !== 'summary' ? 'hidden md:block' : ''}`}>
            {/* Primary Focus: Full-width Solid Saffron Total Excess Card */}
            <div className="card-lift bg-saffron-600 border border-saffron-500 text-white rounded-2xl p-4 sm:p-5 print-card">
              <div className="text-[11px] sm:text-xs text-saffron-100 font-semibold uppercase tracking-wider">
                Total Excess Amount (2nd–8th Sem)
              </div>
              <div className="tabular-nums text-2xl sm:text-3xl font-extrabold mt-1">
                {inr(summary.grossRefundable)}
              </div>
              <div className="text-[11px] sm:text-xs text-saffron-100 mt-1">
                Includes fines &amp; arrears; to be adjusted against next unpaid sem with remainder refunded.
              </div>
            </div>

            {/* Two Breakdown Cards Below: 2-column even on mobile */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div className="card-lift bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-3.5 sm:p-4 print-card">
                <div className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 leading-snug">
                  {summary.adjustedSem
                    ? `${summary.adjustedSem}th Sem Adjustment`
                    : 'Next Sem Adjustment'}
                </div>
                <div className="tabular-nums text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                  {summary.adjustedSem
                    ? inr(summary.adjustedForSeventhSem)
                    : '₹0 (Paid)'}
                </div>
                {summary.remainingSeventhSemPayable > 0 && (
                  <div className="tabular-nums text-[11px] text-amber-500 mt-1 font-medium">
                    Payable: {inr(summary.remainingSeventhSemPayable)}
                  </div>
                )}
              </div>

              <div className="card-lift bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-3.5 sm:p-4 print-card">
                <div className="text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400 leading-snug">
                  Net Remainder Eligible
                </div>
                <div className="tabular-nums text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                  {inr(summary.netCashRefundDue)}
                </div>
                <div className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  After adjustment
                </div>
              </div>
            </div>
          </div>

          {/* Refund Bank Details (only when net cash refund > 0; otherwise Portal Adjustment / Settlement notice) */}
          <div className={mobileTab !== 'bank' ? 'hidden md:block' : ''}>
          {requiresBankDetails ? (
            <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 print-card">
              <div className="flex items-center gap-2 mb-4">
                <Landmark className="w-4 h-4 text-saffron-500" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                  Bank Account Details for Refund Disbursement
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">
                    Account Holder Name *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={bankLocked}
                    value={bank.accountName}
                    onChange={(e) => setBank({ ...bank, accountName: e.target.value })}
                    placeholder="As per bank passbook"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">
                    Account Type *
                  </label>
                  <select
                    disabled={bankLocked}
                    value={bank.accountType}
                    onChange={(e) => setBank({ ...bank, accountType: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 disabled:opacity-70"
                  >
                    <option value="Savings">Savings Account</option>
                    <option value="Current">Current Account</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">
                    Bank Account Number *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={bankLocked}
                    value={bank.accountNumber}
                    onChange={(e) => setBank({ ...bank, accountNumber: e.target.value })}
                    placeholder="Enter account number"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 disabled:opacity-70"
                  />
                </div>

                {!bankLocked && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-500 mb-1">
                      Confirm Account Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={bank.confirmAccountNumber}
                      onChange={(e) => setBank({ ...bank, confirmAccountNumber: e.target.value })}
                      placeholder="Re-enter account number"
                      className="field-input tabular-nums w-full px-3 py-2 text-sm"
                    />
                    {bank.confirmAccountNumber && (
                      <p
                        className={`text-[11px] mt-1 font-medium ${
                          bank.accountNumber.replace(/\s+/g, '') === bank.confirmAccountNumber.replace(/\s+/g, '')
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-red-500'
                        }`}
                      >
                        {bank.accountNumber.replace(/\s+/g, '') === bank.confirmAccountNumber.replace(/\s+/g, '')
                          ? 'Account numbers match'
                          : 'Account numbers do not match'}
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">
                    Bank Name *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={bankLocked}
                    value={bank.bankName}
                    onChange={(e) => setBank({ ...bank, bankName: e.target.value })}
                    placeholder="e.g. State Bank of India"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 disabled:opacity-70"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-1">
                    IFSC Code *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={11}
                    disabled={bankLocked}
                    value={bank.ifsc}
                    onChange={(e) => setBank({ ...bank, ifsc: e.target.value.toUpperCase() })}
                    placeholder="e.g. SBIN0001234"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 uppercase disabled:opacity-70"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-500 mb-1">
                    Bank Branch Name *
                  </label>
                  <input
                    type="text"
                    required
                    disabled={bankLocked}
                    value={bank.branch}
                    onChange={(e) => setBank({ ...bank, branch: e.target.value })}
                    placeholder="e.g. Durgapur City Centre"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 disabled:opacity-70"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-5 print-card">
              <div className="flex items-center gap-2 mb-2">
                <Landmark className="w-4 h-4 text-emerald-500" />
                <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                  No Bank Details Required — Portal Fee Adjustment / Settlement Statement
                </h3>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {summary.remainingSeventhSemPayable > 0 ? (
                  <>
                    Your net cash refund is <strong>₹0</strong> because your total excess of{' '}
                    <strong>{inr(summary.grossRefundable)}</strong> is adjusted against your{' '}
                    <strong>{summary.adjustedSem}th Semester</strong> fee, leaving a remaining payable balance of{' '}
                    <strong>{inr(summary.remainingSeventhSemPayable)}</strong>. Your generated Claim Sheet will omit bank details and request the College Accounts Department to update the portal so you can pay the remaining balance.
                  </>
                ) : (
                  <>
                    Your net cash refund is <strong>₹0</strong> and your remaining payable balance is{' '}
                    <strong>₹0</strong>. Your generated Claim Sheet will omit bank details and request the College Accounts Department to mark your fee ledger on the college portal as <strong>Fully Settled</strong>.
                  </>
                )}
              </p>
            </div>
          )}
          </div>

          {submitError && (
            <div className="no-print p-3.5 rounded-xl border bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Finality Disclaimer & Submit */}
          {!isLocked && (
            <div className="no-print bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                <span>
                  {isFullEditUnlocked ? (
                    <>
                      <strong>Edit Mode Active:</strong> Once you re-submit, your updated claim and bank details will automatically lock again, and you can immediately download your updated Claim Sheet (PDF).
                    </>
                  ) : (
                    <>
                      <strong>Important Disclaimer:</strong> Once submitted, your claim and bank details are permanently locked to your account and cannot be edited. To make changes later, you will need to contact the Core 0 Legal Team to reset your submission. You can print/save your Claim Sheet immediately after submitting.
                    </>
                  )}
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting || Boolean(statusCheckError)}
                className="px-5 py-2.5 rounded-xl bg-saffron-500 hover:bg-saffron-600 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 shadow-lg shadow-saffron-500/20"
              >
                <Send className="w-4 h-4" />
                {submitting
                  ? 'Submitting Claim...'
                  : isFullEditUnlocked
                  ? 'Re-Submit & Lock Claim'
                  : 'Confirm & Submit Claim'}
              </button>
            </div>
          )}

          {/* Bottom Save Bar for 7th/8th Sem Update when Claim is Locked */}
          {isLocked && sem78Dirty && (
            <div className="no-print bg-emerald-500/10 border border-emerald-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  <strong>7th / 8th Semester Update Ready:</strong> Save your updated 7th/8th Semester receipts. Your claim will stay locked and your Claim Sheet (PDF) will update automatically.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDiscardSem78}
                  disabled={savingSem78}
                  className="btn-press px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleSaveSem78Update}
                  disabled={savingSem78 || parsingReceipts}
                  className="btn-press px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20"
                >
                  {savingSem78 ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  {savingSem78 ? 'Saving Update...' : 'Submit 7th/8th Sem Update'}
                </button>
              </div>
            </div>
          )}
        </form>
      )}

      {/* Submit Confirmation Modal (Portaled to document.body to cover sticky header) */}
      {showSubmitModal &&
        createPortal(
          <div className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            <div className="modal-enter max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-2xl space-y-4">
              <div className="flex items-center gap-2.5 text-saffron-500">
                <ShieldAlert className="w-5 h-5" />
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  Confirm Final Submission
                </h3>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Excess Amount:</span>
                  <span className="tabular-nums font-bold text-saffron-500">{inr(summary.grossRefundable)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    {requiresBankDetails
                      ? 'Net Remainder Eligible:'
                      : summary.remainingSeventhSemPayable > 0
                      ? `Remaining ${summary.adjustedSem}th Sem Payable:`
                      : 'Portal Settlement Status:'}
                  </span>
                  <span className="tabular-nums font-bold text-slate-900 dark:text-white">
                    {requiresBankDetails
                      ? inr(summary.netCashRefundDue)
                      : summary.remainingSeventhSemPayable > 0
                      ? inr(summary.remainingSeventhSemPayable)
                      : 'Settled (₹0)'}
                  </span>
                </div>
                {requiresBankDetails && (
                  <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
                    <span className="text-slate-500">Bank Account:</span>
                    <span className="tabular-nums font-semibold text-slate-900 dark:text-white">
                      {bank.accountNumber.replace(/\s+/g, '')} ({bank.ifsc.trim().toUpperCase()})
                    </span>
                  </div>
                )}
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300">
                Once submitted, your claim details will be <strong>permanently locked</strong> to your account and cannot be edited without contacting the Core 0 Legal Team to reset your record.
              </p>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowSubmitModal(false)}
                  className="btn-press px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Go Back &amp; Review
                </button>
                <button
                  type="button"
                  onClick={executeSubmit}
                  className="btn-press px-4 py-2 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold"
                >
                  Yes, Finalize &amp; Submit
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Edit Confirmation Modal (Portaled to document.body to cover sticky header) */}
      {showEditModal &&
        createPortal(
          <div className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            <div className="modal-enter max-w-md w-full max-h-[90dvh] overflow-y-auto overscroll-contain bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-2xl space-y-4">
              <div className="flex items-center gap-2.5 text-amber-500">
                <ShieldAlert className="w-5 h-5" />
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  Confirm Manual Editing
                </h3>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                The amounts shown in the ledger were <strong>automatically parsed from your uploaded fee receipts</strong>. Editing should only be done if there is a genuine discrepancy or parsing error, and you will be required to state your reason before submitting.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="btn-press px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Keep Parsed Values
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditing(true);
                    setShowEditModal(false);
                  }}
                  className="btn-press px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
                >
                  Enable Editing
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {duplicateQueue.length > 0 &&
        createPortal(
          <div className="no-print fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#0c101a] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-xl bg-amber-500/15 text-amber-500 shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-base">
                    Duplicate Semester Receipt Detected
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    <strong>{duplicateQueue[0].fileName}</strong> contains a semester that is already verified. Choose whether to skip it or sum both receipts together.
                  </p>
                </div>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto">
                {duplicateQueue[0].conflicts.map((c) => (
                  <div
                    key={c.sem}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#07080d] p-3 text-xs space-y-1"
                  >
                    <div className="font-bold text-slate-900 dark:text-white">
                      {c.sem}
                      {c.sem === 2 ? 'nd' : c.sem === 3 ? 'rd' : 'th'} Semester
                    </div>
                    <div className="text-slate-600 dark:text-slate-400 tabular-nums">
                      Existing: <strong>{inr(c.existing.academicPaid)}</strong>
                      {c.existing.receiptNo ? ` (Receipt ${c.existing.receiptNo})` : ''}
                    </div>
                    <div className="text-saffron-600 dark:text-saffron-400 tabular-nums">
                      New PDF: <strong>{inr(c.incoming.academicPaid)}</strong>
                      {duplicateQueue[0].parsed.receiptNo
                        ? ` (Receipt ${duplicateQueue[0].parsed.receiptNo})`
                        : ''}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => handleDuplicateDecision('skip')}
                  className="btn-press px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                >
                  Skip This PDF
                </button>
                <button
                  type="button"
                  onClick={() => handleDuplicateDecision('sum')}
                  className="btn-press px-4 py-2 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold"
                >
                  Sum Amounts
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Print-Only Signature Block */}
      {isLocked && (
        <div className="hidden print-only mt-4 pt-4 border-t border-slate-400 break-inside-avoid">
          <div className="flex justify-between text-[10.5px] text-slate-700">
            <div>
              <p className="font-semibold text-slate-900">Submitted by Petitioner ({studentName}):</p>
              <p className="mt-7">Signature &amp; Date: ____________________________</p>
            </div>
            <div className="text-right">
              <p className="font-semibold text-slate-900">College Accounts Verification:</p>
              <p className="mt-7">Authorized Stamp &amp; Signature: ____________________________</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
