import nodemailer from 'nodemailer';
import { calculateRefundSummary } from '../../src/constants/feeTables.js';
import { evaluatePetitionerEligibility } from '../../src/services/vakalatnamaService.js';
import {
  getAdminServices,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

function buildOfficialEmailHtml(claim) {
  const rows = claim.breakdown
    .map(
      (r) => `
      <tr>
        <td style="padding:8px;border:1px solid #cbd5e1;">${r.label} (${r.session})</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${inr(r.originalFee)}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${r.status.replace('_', ' ')}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${inr(r.actualPaid)}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${inr(r.finePaid)}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;font-weight:bold;">${inr(r.totalRefundable)}</td>
      </tr>`
    )
    .join('');

  return `
  <div style="font-family:Arial,sans-serif;max-width:680px;margin:0 auto;color:#0f172a;">
    <div style="background:#0a162b;color:#ffffff;padding:20px;border-bottom:4px solid #f97316;">
      <h2 style="margin:0;">Students Welfare Association of Bengal (वकालतनामा)</h2>
      <p style="margin:4px 0 0;font-size:13px;color:#cbd5e1;">Official Fee Refund &amp; 7th Semester Adjustment Claim Record</p>
    </div>
    <div style="padding:20px;border:1px solid #e2e8f0;">
      <p>Dear <strong>${claim.name}</strong>,</p>
      <p>Your FeeLedger claim under Supreme Court Judgment <strong>2026 INSC 1120</strong> (dated 14.10.2026) and Calcutta High Court <strong>MAT 268/2026</strong> (dated 23.03.2026) has been recorded.</p>
      <p style="font-size:13px;color:#475569;">
        <strong>University Roll:</strong> ${claim.universityRoll || '-'} |
        <strong>College Roll:</strong> ${claim.collegeRoll || '-'} |
        <strong>Branch Group:</strong> ${claim.branchGroupLabel}
      </p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin:16px 0;">
        <thead>
          <tr style="background:#f8fafc;">
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Semester</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Original</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Status</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Paid</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Fine</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:left;">Refundable</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div style="background:#fff7ed;border:1px solid #fed7aa;padding:14px;border-radius:8px;">
        <p style="margin:4px 0;"><strong>Gross Excess + Fines (2nd–7th Sem):</strong> ${inr(claim.grossRefundable)}</p>
        <p style="margin:4px 0;"><strong>7th Semester Adjustment:</strong> ${inr(claim.adjustedForSeventhSem)}</p>
        <p style="margin:4px 0;font-size:16px;color:#c2410c;"><strong>Net Cash Refund Due from College:</strong> ${inr(claim.netCashRefundDue)}</p>
      </div>
      <p style="font-size:12px;color:#64748b;margin-top:18px;">
        Please retain this official email for your records and college accounts reconciliation.<br/>
        — Core 0 Legal Team, Students Welfare Association of Bengal (vakalatnama.co.in)
      </p>
    </div>
  </div>`;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const decoded = await verifyBearerToken(req);
    const { db } = getAdminServices();
    const userRecord = await loadPetitionerByUid(db, decoded.uid, decoded.email);

    if (!userRecord) {
      return res.status(404).json({ error: 'Petitioner record not found in Vakalatnama database.' });
    }

    const eligibility = evaluatePetitionerEligibility(userRecord);
    if (!eligibility.eligible) {
      return res.status(403).json({ error: eligibility.reason || 'Pending dues detected.' });
    }

    const { branchGroup, semesterInputs } = req.body || {};
    const summary = calculateRefundSummary(branchGroup, semesterInputs);

    const claimRef = db.collection('fee_refund_claims').doc(decoded.uid);
    const existing = await claimRef.get();
    const existingStatus = existing.exists ? existing.data().adjustmentStatus : 'PENDING';

    const email =
      userRecord.email || userRecord.Email || userRecord['Contact Email'] || decoded.email || '';

    const claimDoc = {
      uid: decoded.uid,
      name: userRecord.fullName || userRecord.name || 'Petitioner',
      email,
      universityRoll: userRecord.universityRoll || userRecord.rollNo || '',
      collegeRoll: userRecord.collegeRoll || '',
      department: userRecord.department || userRecord.dept || userRecord.branch || '',
      ...summary,
      adjustmentStatus: existingStatus || 'PENDING',
      submittedAt: existing.exists ? existing.data().submittedAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Writes ONLY to isolated fee_refund_claims collection
    await claimRef.set(claimDoc, { merge: true });

    let emailSent = false;
    let emailNote = '';
    if (process.env.SMTP_USER && process.env.SMTP_PASS && email) {
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port,
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      });

      await transporter.sendMail({
        from: `"${process.env.SMTP_FROM_NAME || 'Core 0 Legal Team — SWAB'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`,
        to: email,
        bcc: process.env.ADMIN_BCC_EMAIL || undefined,
        subject: `Official FeeLedger Claim Record — ${claimDoc.name} (${claimDoc.universityRoll || claimDoc.collegeRoll})`,
        html: buildOfficialEmailHtml(claimDoc),
      });
      emailSent = true;
    } else {
      emailNote = 'SMTP credentials not configured on server yet';
    }

    return res.status(200).json({ ok: true, claim: claimDoc, emailSent, emailNote });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to submit claim.' });
  }
}
