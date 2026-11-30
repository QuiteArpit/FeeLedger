import React, { useMemo, useState } from 'react';
import { Printer, Send, CheckCircle2, AlertCircle, RotateCcw, Upload, FileCheck2 } from 'lucide-react';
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

export function RefundCalculator({ petitioner, existingClaim, onClaimSaved }) {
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

  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState(null);
  const [parsingReceipts, setParsingReceipts] = useState(false);
  const [receiptLogs, setReceiptLogs] = useState([]);
  const [verifiedSems, setVerifiedSems] = useState({});

  const summary = useMemo(
    () => calculateRefundSummary(branchGroup, inputs),
    [branchGroup, inputs]
  );

  const handleReceiptUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setParsingReceipts(true);
    const logs = [];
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

        setInputs((prev) =>
          prev.map((row) =>
            row.sem === parsed.sem
              ? {
                  ...row,
                  status: parsed.status,
                  actualPaid: parsed.academicPaid,
                  finePaid: parsed.finePaid,
                }
              : row
          )
        );
        setVerifiedSems((prev) => ({
          ...prev,
          [parsed.sem]: { receiptNo: parsed.receiptNo, hostelExcluded: parsed.hostelExcluded },
        }));

        const parts = [`Sem ${parsed.sem}: ${inr(parsed.academicPaid)} Academic`];
        if (parsed.finePaid > 0) parts.push(`${inr(parsed.finePaid)} Fine`);
        if (parsed.hostelExcluded > 0) parts.push(`${inr(parsed.hostelExcluded)} Hostel excluded`);
        logs.push({ ok: true, file: file.name, msg: parts.join(' · ') });
      } catch (err) {
        logs.push({ ok: false, file: file.name, msg: err.message });
      }
    }

    setReceiptLogs(logs);
    setParsingReceipts(false);
    e.target.value = '';
  };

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

  const handleReset = () => {
    setBranchGroup(detectedGroup);
    setInputs(buildDefaultSemesterInputs(detectedGroup));
    setSubmitMessage(null);
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setSubmitMessage(null);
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
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to submit claim.');

      setSubmitMessage({
        type: 'success',
        text: data.emailSent
          ? `Claim saved & official confirmation email sent to ${petitioner.email}.`
          : `Claim saved to FeeLedger. (${data.emailNote || 'Email queued'})`,
      });
      onClaimSaved?.(data.claim);
    } catch (err) {
      setSubmitMessage({ type: 'error', text: err.message });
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

      {/* Preloaded Student Profile & Stream Group Selector */}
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
              value={branchGroup}
              onChange={(e) => handleGroupChange(e.target.value)}
              className="no-print w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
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

      {/* Upload BCREC PDF Receipts */}
      <div className="no-print bg-white dark:bg-navy-900/70 border border-dashed border-saffron-500/50 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <Upload className="w-4 h-4 text-saffron-500" />
              Auto-Fill from BCREC Fee Receipts (PDF)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Select your downloaded semester PDFs (2nd–7th Sem). Hostel charges are excluded automatically and fines are separated.
            </p>
          </div>
          <label className="cursor-pointer inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-saffron-500 hover:bg-saffron-600 text-white text-xs font-semibold shrink-0">
            <Upload className="w-3.5 h-3.5" />
            {parsingReceipts ? 'Parsing PDFs...' : 'Select PDF Receipts'}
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

        {receiptLogs.length > 0 && (
          <div className="mt-3 space-y-1.5">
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

      {/* Semester-Wise Ledger Table */}
      <div className="bg-white dark:bg-navy-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden print-card">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">
              Academic Fee Ledger (2nd – 7th Semester, Without Hostel)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Preloaded with verified Supreme Court figures. Update any semester status or late fine paid.
            </p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="no-print text-xs font-medium text-slate-500 hover:text-saffron-500 inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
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
              {summary.breakdown.map((row) => (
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
                      value={row.status}
                      onChange={(e) => updateRow(row.sem, { status: e.target.value })}
                      className="no-print px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-white"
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
                      disabled={row.status !== PAYMENT_STATUS.PAID_REVISED}
                      value={row.actualPaid}
                      onChange={(e) => updateRow(row.sem, { actualPaid: e.target.value })}
                      className="w-28 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-50"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="number"
                      min="0"
                      value={row.finePaid}
                      onChange={(e) => updateRow(row.sem, { finePaid: e.target.value })}
                      className="w-24 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#07080d] border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                    />
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-saffron-600 dark:text-saffron-400">
                    {inr(row.totalRefundable)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

      {submitMessage && (
        <div
          className={`no-print p-3.5 rounded-xl border text-sm flex items-center gap-2 ${
            submitMessage.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
          }`}
        >
          {submitMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{submitMessage.text}</span>
        </div>
      )}

      {/* Action Buttons */}
      <div className="no-print flex flex-wrap items-center justify-end gap-3">
        <button
          type="button"
          onClick={() => window.print()}
          className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold inline-flex items-center gap-2"
        >
          <Printer className="w-4 h-4" />
          Print / Save Claim Sheet
        </button>

        <button
          type="button"
          disabled={submitting}
          onClick={handleSubmit}
          className="px-5 py-2.5 rounded-xl bg-saffron-500 hover:bg-saffron-600 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-lg shadow-saffron-500/20"
        >
          <Send className="w-4 h-4" />
          {submitting
            ? 'Submitting & Sending Email...'
            : existingClaim
            ? 'Update Claim & Resend Official Email'
            : 'Submit Claim & Send Official Email'}
        </button>
      </div>

      {/* Print-Only Signature Block */}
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
    </div>
  );
}
