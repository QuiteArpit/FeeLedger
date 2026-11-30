import React, { useMemo, useState } from 'react';
import {
  Printer,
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
} from 'lucide-react';
import {
  PAYMENT_STATUS,
  STREAM_GROUPS,
  buildDefaultSemesterInputs,
  calculateRefundSummary,
  mapDeptToStreamGroup,
} from '../constants/feeTables.js';
import { auth } from '../firebase.js';
import { extractLinesFromPdfFile, parseBcrecReceipt } from '../utils/receiptParser.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const REQUIRED_SEMS = [2, 3, 4, 5, 6];

export function RefundCalculator({ petitioner, existingClaim, onClaimSaved }) {
  const isLocked = Boolean(existingClaim);

  const detectedGroup = useMemo(
    () =>
      existingClaim?.branchGroup ||
      mapDeptToStreamGroup(petitioner.department || petitioner.dept || petitioner.branch),
    [existingClaim, petitioner]
  );

  const [branchGroup, setBranchGroup] = useState(detectedGroup);
  const [inputs, setInputs] = useState(() => {
    if (existingClaim?.breakdown?.length === 6) {
      return existingClaim.breakdown.map((b) => ({
        sem: b.sem,
        status: b.status,
        actualPaid: b.actualPaid,
        finePaid: b.finePaid,
      }));
    }
    return buildDefaultSemesterInputs(detectedGroup);
  });

  // Receipt parsing state
  const [parsingReceipts, setParsingReceipts] = useState(false);
  const [receiptLogs, setReceiptLogs] = useState([]);
  const [verifiedSems, setVerifiedSems] = useState(
    () => existingClaim?.verifiedReceipts || {}
  );

  // Edit-after-parse gate
  const [isEditing, setIsEditing] = useState(false);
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
  const [submitError, setSubmitError] = useState('');

  const allRequiredParsed = useMemo(
    () => REQUIRED_SEMS.every((s) => Boolean(verifiedSems[s])),
    [verifiedSems]
  );

  const summary = useMemo(
    () => calculateRefundSummary(branchGroup, inputs),
    [branchGroup, inputs]
  );

  const handleGroupChange = (newGroup) => {
    setBranchGroup(newGroup);
    const fees = STREAM_GROUPS[newGroup].fees;
    setInputs((prev) =>
      prev.map((row) => ({
        ...row,
        actualPaid:
          row.status === PAYMENT_STATUS.PAID_REVISED
            ? fees[row.sem].revised
            : row.status === PAYMENT_STATUS.PAID_ORIGINAL
            ? fees[row.sem].original
            : 0,
      }))
    );
  };

  const updateRow = (sem, patch) => {
    const fees = STREAM_GROUPS[branchGroup].fees;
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

  const handleReceiptUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || parsingReceipts) return;

    setParsingReceipts(true);
    setSubmitError('');
    const newLogs = [];
    const petRolls = [petitioner.collegeRoll, petitioner.universityRoll, petitioner.rollNo]
      .filter(Boolean)
      .map((r) => String(r).trim());

    for (const file of files) {
      try {
        const lines = await extractLinesFromPdfFile(file);
        const parsed = parseBcrecReceipt(lines, branchGroup);

        const recRolls = [parsed.collegeRoll, parsed.universityRoll].filter(Boolean);
        if (petRolls.length > 0 && recRolls.length > 0 && !recRolls.some((r) => petRolls.includes(r))) {
          throw new Error(
            `Roll Number mismatch (Receipt: ${recRolls.join(' / ')}, Account: ${petRolls.join(' / ')}).`
          );
        }

        const allocMap = new Map(parsed.allocations.map((a) => [a.sem, a]));
        setInputs((prev) =>
          prev.map((row) => {
            const alloc = allocMap.get(row.sem);
            return alloc
              ? {
                  ...row,
                  status: alloc.status,
                  actualPaid: alloc.academicPaid,
                  finePaid: alloc.finePaid,
                }
              : row;
          })
        );
        setVerifiedSems((prev) => {
          const next = { ...prev };
          for (const alloc of parsed.allocations) {
            next[alloc.sem] = {
              receiptNo: parsed.receiptNo,
              hostelExcluded: parsed.hostelExcluded,
              academicPaid: alloc.academicPaid,
              finePaid: alloc.finePaid,
              fromCombined: parsed.isCombined ? `${parsed.startSem} to ${parsed.endSem}` : null,
            };
          }
          return next;
        });

        const semDesc = parsed.allocations
          .map((a) => `Sem ${a.sem}: ${inr(a.academicPaid)}`)
          .join(', ');
        const parts = [
          parsed.isCombined
            ? `Combined (${parsed.startSem} to ${parsed.endSem}) → ${semDesc}`
            : `${semDesc} Academic`,
        ];
        if (parsed.finePaid > 0) parts.push(`${inr(parsed.finePaid)} Fine`);
        if (parsed.hostelExcluded > 0) parts.push(`${inr(parsed.hostelExcluded)} Hostel excluded`);
        if (parsed.endSem > 7) parts.push('8th Sem excluded');
        newLogs.push({ ok: true, file: file.name, msg: parts.join(' · ') });
      } catch (err) {
        newLogs.push({ ok: false, file: file.name, msg: err.message });
      }
    }

    setReceiptLogs((prev) => [...newLogs, ...prev].slice(0, 12));
    setParsingReceipts(false);
    e.target.value = '';
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');

    if (isEditing && !editReason.trim()) {
      setSubmitError('Please state the reason for editing the auto-parsed amounts.');
      return;
    }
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

    setSubmitting(true);
    try {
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
          semesterInputs: inputs,
          bankDetails: { ...bank, accountNumber: acct, confirmAccountNumber: confirmAcct, ifsc },
          wasEdited: isEditing,
          editReason: isEditing ? editReason.trim() : '',
          verifiedReceipts: verifiedSems,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit claim.');
      onClaimSaved?.(data.claim);
    } catch (err) {
      setSubmitError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const studentName = petitioner.fullName || petitioner.name || 'Petitioner';
  const uniRoll = petitioner.universityRoll || petitioner.rollNo || '-';
  const colRoll = petitioner.collegeRoll || '-';
  const dept = petitioner.department || petitioner.dept || petitioner.branch || '-';

  return (
    <div className="space-y-6">
      {/* Print-Only Legal Header */}
      <div className="hidden print-only border-b-2 border-slate-800 pb-3 mb-4">
        <h1 className="text-xl font-bold uppercase tracking-wide">
          BCREC Fee Refund &amp; 7th Semester Adjustment Claim Sheet
        </h1>
        <p className="text-xs text-slate-600 mt-1">
          Pursuant to Supreme Court of India Judgment in Civil Appeal @ SLP (C) No. 13237 of 2026 (2026 INSC 1120, dated 14.10.2026) &amp; Calcutta High Court Division Bench MAT 268/2026 (dated 23.03.2026).
        </p>
      </div>

      {/* Locked Post-Submission Banner */}
      {isLocked && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 print-card">
          <div className="flex items-start gap-3">
            <Lock className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                Claim Submitted &amp; Locked ({existingClaim.adjustmentStatus || 'PENDING'})
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Your fee ledger and bank details are permanently recorded on your account and cannot be edited here. To request a correction, contact the Core 0 Legal Team to reset your submission.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print px-4 py-2.5 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 shadow-lg shadow-saffron-500/20"
          >
            <Printer className="w-4 h-4" />
            Print / Save Claim Sheet
          </button>
        </div>
      )}

      {/* Preloaded Student Profile */}
      <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 print-card">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-500">Name</span>
            <span className="font-semibold text-slate-900 dark:text-white">{studentName}</span>
          </div>
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-500">University Roll</span>
            <span className="font-semibold text-slate-900 dark:text-white">{uniRoll}</span>
          </div>
          <div>
            <span className="block text-[11px] uppercase tracking-wider text-slate-500">College Roll / Dept</span>
            <span className="font-semibold text-slate-900 dark:text-white">{colRoll} · {dept}</span>
          </div>
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-slate-500 mb-1">
              Fee Stream Group
            </label>
            <select
              disabled={isLocked}
              value={branchGroup}
              onChange={(e) => handleGroupChange(e.target.value)}
              className="no-print w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60"
            >
              {Object.values(STREAM_GROUPS).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
            <span className="hidden print-only font-semibold">{STREAM_GROUPS[branchGroup].label}</span>
          </div>
        </div>
      </div>

      {/* Step 1: Receipt Upload Gate (Only shown before submission) */}
      {!isLocked && (
        <div className="no-print bg-white dark:bg-navy-900/70 border border-dashed border-saffron-500/60 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-saffron-500" />
                Step 1: Upload BCREC Fee Receipts (2nd – 6th Sem Required, 7th Sem Optional)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Upload the official Money Receipt PDFs downloaded from the college portal. Hostel charges are automatically excluded and late fines are separated.
              </p>
            </div>
            <label
              className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-white text-xs font-semibold shrink-0 transition-colors ${
                parsingReceipts
                  ? 'bg-slate-500 cursor-not-allowed opacity-75'
                  : 'bg-saffron-500 hover:bg-saffron-600 cursor-pointer shadow-lg shadow-saffron-500/20'
              }`}
            >
              {parsingReceipts ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Upload className="w-4 h-4" />
              )}
              {parsingReceipts ? 'Parsing Receipts... Please Wait' : 'Select PDF Receipts'}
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
            <div className="p-3 rounded-xl bg-saffron-500/10 border border-saffron-500/30 text-saffron-600 dark:text-saffron-300 text-xs font-medium flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              Reading and verifying your PDF receipts. Please do not close or re-upload until parsing finishes.
            </div>
          )}

          {/* Required Semester Checklist */}
          <div className="flex flex-wrap gap-2">
            {[2, 3, 4, 5, 6, 7].map((sem) => {
              const done = Boolean(verifiedSems[sem]);
              const isOptional = sem === 7;
              return (
                <span
                  key={sem}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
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
                  {done ? 'Verified' : isOptional ? '(Optional)' : '(Required)'}
                </span>
              );
            })}
          </div>

          {receiptLogs.length > 0 && (
            <div className="space-y-1.5 pt-1">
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

      {/* Step 2: Fee Ledger + Summary + Bank Form (Shown only when Sems 2-6 are verified OR already submitted) */}
      {(isLocked || allRequiredParsed) && (
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Semester-Wise Ledger Table */}
          <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden print-card">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
                  Academic Fee Ledger (2nd – 7th Semester, Without Hostel)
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
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 dark:bg-navy-900 text-xs uppercase text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Semester</th>
                    <th className="px-4 py-3">Original Fee</th>
                    <th className="px-4 py-3">Payment Status</th>
                    <th className="px-4 py-3">Actual Paid (₹)</th>
                    <th className="px-4 py-3">Late Fine (₹)</th>
                    <th className="px-4 py-3 text-right">Refundable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {summary.breakdown.map((row) => {
                    const rowDisabled = isLocked || !isEditing;
                    return (
                      <tr key={row.sem} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{row.label}</span>
                            {verifiedSems[row.sem] && (
                              <span
                                title={`Receipt ${verifiedSems[row.sem].receiptNo} verified`}
                                className="no-print inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              >
                                PDF
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{row.session}</div>
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-600 dark:text-slate-300">
                          {inr(row.originalFee)}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            disabled={rowDisabled}
                            value={row.status}
                            onChange={(e) => updateRow(row.sem, { status: e.target.value })}
                            className="no-print px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white disabled:opacity-65 disabled:cursor-not-allowed"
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
                            disabled={rowDisabled || row.status !== PAYMENT_STATUS.PAID_REVISED}
                            value={row.actualPaid}
                            onChange={(e) => updateRow(row.sem, { actualPaid: e.target.value })}
                            className="w-28 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-65 disabled:cursor-not-allowed"
                          />
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min="0"
                            disabled={rowDisabled}
                            value={row.finePaid}
                            onChange={(e) => updateRow(row.sem, { finePaid: e.target.value })}
                            className="w-24 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-65 disabled:cursor-not-allowed"
                          />
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-saffron-600 dark:text-saffron-400">
                          {inr(row.totalRefundable)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {(isEditing || existingClaim?.editReason) && (
              <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-amber-500/5">
                <label className="block text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 mb-1.5">
                  Reason for Editing Auto-Parsed Amounts {!isLocked && '*'}
                </label>
                <textarea
                  rows={2}
                  required={isEditing && !isLocked}
                  disabled={isLocked}
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Explain the discrepancy in the parsed receipt figures (e.g., partial payment receipt, fine misclassified, etc.)..."
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#07080d] border border-amber-500/40 text-sm text-slate-900 dark:text-white disabled:opacity-70"
                />
              </div>
            )}
          </div>

          {/* Live Settlement Summary Banner */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-navy-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 print-card">
              <div className="text-xs text-slate-500 dark:text-slate-400">Gross Excess + Fines (2nd–7th)</div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
                {inr(summary.grossRefundable)}
              </div>
            </div>

            <div className="bg-white dark:bg-navy-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 print-card">
              <div className="text-xs text-slate-500 dark:text-slate-400">7th Sem Fee Adjustment</div>
              <div className="text-2xl font-extrabold text-navy-500 dark:text-blue-400 mt-1">
                {summary.seventhSemStatus === PAYMENT_STATUS.NOT_PAID
                  ? inr(summary.adjustedForSeventhSem)
                  : '₹0 (Already Paid)'}
              </div>
              {summary.remainingSeventhSemPayable > 0 && (
                <div className="text-xs text-amber-500 mt-1 font-medium">
                  Remaining 7th Sem Payable: {inr(summary.remainingSeventhSemPayable)}
                </div>
              )}
            </div>

            <div className="bg-gradient-to-br from-saffron-500 to-saffron-600 text-white rounded-2xl p-4 shadow-lg shadow-saffron-500/20 print-card">
              <div className="text-xs text-saffron-100 font-medium">Net Cash Refund Due from College</div>
              <div className="text-2xl font-extrabold mt-1">{inr(summary.netCashRefundDue)}</div>
            </div>
          </div>

          {/* Refund Bank Details */}
          <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 print-card">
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
                  disabled={isLocked}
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
                  disabled={isLocked}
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
                  disabled={isLocked}
                  value={bank.accountNumber}
                  onChange={(e) => setBank({ ...bank, accountNumber: e.target.value })}
                  placeholder="Enter account number"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 disabled:opacity-70"
                />
              </div>

              {!isLocked && (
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
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Bank Name *
                </label>
                <input
                  type="text"
                  required
                  disabled={isLocked}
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
                  disabled={isLocked}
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
                  disabled={isLocked}
                  value={bank.branch}
                  onChange={(e) => setBank({ ...bank, branch: e.target.value })}
                  placeholder="e.g. Durgapur City Centre"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 disabled:opacity-70"
                />
              </div>
            </div>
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
                  <strong>Important Disclaimer:</strong> Once submitted, your claim and bank details are permanently locked to your account and cannot be edited. To make changes later, you will need to contact the Core 0 Legal Team to reset your submission. You can print/save your Claim Sheet immediately after submitting.
                </span>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2.5 rounded-xl bg-saffron-500 hover:bg-saffron-600 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 shadow-lg shadow-saffron-500/20"
              >
                <Send className="w-4 h-4" />
                {submitting ? 'Submitting Claim...' : 'Confirm & Submit Claim'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* Edit Confirmation Modal */}
      {showEditModal && (
        <div className="no-print fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-navy-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5 text-amber-500">
              <ShieldAlert className="w-5 h-5" />
              <h3 className="font-bold text-base text-slate-900 dark:text-white">
                Confirm Manual Editing
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              The amounts shown in the ledger were <strong>automatically parsed from your uploaded BCREC fee receipts</strong>. Editing should only be done if there is a genuine discrepancy or parsing error, and you will be required to state your reason before submitting.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Keep Parsed Values
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditing(true);
                  setShowEditModal(false);
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold"
              >
                Enable Editing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print-Only Signature Block */}
      {isLocked && (
        <div className="hidden print-only mt-10 pt-6 border-t border-slate-300 flex justify-between text-xs text-slate-600">
          <div>
            <p className="font-semibold text-slate-800">Submitted by Petitioner:</p>
            <p className="mt-6">Signature: ________________________</p>
          </div>
          <div className="text-right">
            <p className="font-semibold text-slate-800">College Accounts Verification:</p>
            <p className="mt-6">Stamp &amp; Signature: ________________________</p>
          </div>
        </div>
      )}
    </div>
  );
}
