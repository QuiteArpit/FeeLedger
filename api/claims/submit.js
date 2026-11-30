import { calculateRefundSummary, mapDeptToStreamGroup } from '../../src/constants/feeTables.js';
import { evaluatePetitionerEligibility } from '../../src/services/vakalatnamaService.js';
import {
  getAdminServices,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

function validateBankDetails(bank = {}) {
  const accountName = String(bank.accountName || '').trim();
  const accountNumber = String(bank.accountNumber || '').replace(/\s+/g, '');
  const confirmAccountNumber = String(bank.confirmAccountNumber || '').replace(/\s+/g, '');
  const bankName = String(bank.bankName || '').trim();
  const ifsc = String(bank.ifsc || '').trim().toUpperCase();
  const branch = String(bank.branch || '').trim();
  const accountType = bank.accountType === 'Current' ? 'Current' : 'Savings';

  if (!accountName) throw new Error('Account Holder Name is required.');
  if (!/^\d{6,20}$/.test(accountNumber)) {
    throw new Error('Enter a valid Bank Account Number (6–20 digits).');
  }
  if (accountNumber !== confirmAccountNumber) {
    throw new Error('Account Numbers do not match.');
  }
  if (!bankName) throw new Error('Bank Name is required.');
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    throw new Error('Enter a valid 11-character IFSC code (e.g. SBIN0001234).');
  }
  if (!branch) throw new Error('Bank Branch is required.');

  return { accountName, accountNumber, bankName, ifsc, branch, accountType };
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

    const claimRef = db.collection('fee_refund_claims').doc(decoded.uid);
    const existing = await claimRef.get();
    if (existing.exists) {
      return res.status(409).json({
        error: 'Your claim has already been submitted and locked. Contact the Core 0 team if you need a reset.',
      });
    }

    const {
      semesterInputs,
      bankDetails: rawBank,
      wasEdited = false,
      editReason = '',
      verifiedReceipts = {},
    } = req.body || {};

    if (wasEdited && !String(editReason || '').trim()) {
      return res.status(400).json({ error: 'Please provide a reason for editing the parsed amounts.' });
    }

    const branchGroup = mapDeptToStreamGroup(
      userRecord.department || userRecord.dept || userRecord.branch
    );
    const bankDetails = validateBankDetails(rawBank);
    const summary = calculateRefundSummary(branchGroup, semesterInputs);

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
      bankDetails,
      wasEdited: Boolean(wasEdited),
      editReason: wasEdited ? String(editReason).trim() : '',
      verifiedReceipts,
      adjustmentStatus: 'PENDING',
      submittedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Writes ONLY to isolated fee_refund_claims collection
    await claimRef.set(claimDoc);

    return res.status(200).json({ ok: true, claim: claimDoc });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to submit claim.' });
  }
}
