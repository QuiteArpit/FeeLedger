import {
  calculateRefundSummary,
  computeCustomSemesterFees,
  computeEditDiff,
  isTfwPetitioner,
  mapDeptToStreamGroup,
} from '../../src/constants/feeTables.js';
import { evaluatePetitionerEligibility } from '../../src/constants/eligibility.js';
import {
  findCustomFeeEntry,
  findReceiptBypassEntry,
  findWhitelistEntry,
  getAdminServices,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

const ALLOWED_SEMS = new Set(['2', '3', '4', '5', '6', '7', '8']);

export function sanitizeVerifiedReceipts(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!ALLOWED_SEMS.has(String(key)) || !val || typeof val !== 'object' || Array.isArray(val)) {
      continue;
    }
    clean[String(key)] = {
      receiptNo: String(val.receiptNo || '').slice(0, 64),
      status: String(val.status || '').slice(0, 32),
      academicPaid: Math.max(0, Math.min(500000, Math.round(Number(val.academicPaid) || 0))),
      finePaid: Math.max(0, Math.min(100000, Math.round(Number(val.finePaid) || 0))),
      arrearPaid: Math.max(0, Math.min(300000, Math.round(Number(val.arrearPaid) || 0))),
      hostelExcluded: Math.max(0, Math.min(500000, Math.round(Number(val.hostelExcluded) || 0))),
      fromCombined: val.fromCombined ? String(val.fromCombined).slice(0, 32) : null,
    };
  }
  return clean;
}

export function validateBankDetails(bank = {}) {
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

    const email =
      userRecord.email ||
      userRecord.Email ||
      userRecord['Contact Email'] ||
      userRecord.authEmail ||
      decoded.email ||
      '';

    const eligibility = evaluatePetitionerEligibility(userRecord);
    let whitelistedOverride = false;
    if (!eligibility.eligible) {
      const wl =
        typeof findWhitelistEntry === 'function'
          ? await findWhitelistEntry(db, { uid: decoded.uid, docId: userRecord.id, email })
          : null;
      if (!wl) {
        return res.status(403).json({ error: eligibility.reason || 'Pending dues detected.' });
      }
      whitelistedOverride = true;
    }

    const rawDept = String(
      userRecord.department || userRecord.dept || userRecord.branch || ''
    ).trim();
    if (!rawDept) {
      return res.status(400).json({
        error: 'Department/Branch is missing on your Vakalatnama profile. Contact the Core 0 team.',
      });
    }

    const {
      semesterInputs,
      bankDetails: rawBank,
      wasEdited = false,
      editReason = '',
      verifiedReceipts: rawReceipts = {},
      mode = 'create',
    } = req.body || {};

    const claimRef = db.collection('fee_refund_claims').doc(decoded.uid);
    const existingSnap = typeof claimRef.get === 'function' ? await claimRef.get() : null;
    const existingData = existingSnap?.exists ? existingSnap.data() || {} : null;

    if (existingData && !existingData.unlockedForEdit && mode !== 'update_sem_7_8') {
      return res.status(409).json({
        error: 'Your claim has already been submitted and locked. Contact the Core 0 team if you need a reset.',
      });
    }

    const isSem78Update = Boolean(existingData && !existingData.unlockedForEdit && mode === 'update_sem_7_8');
    const isTfw = isTfwPetitioner(userRecord);
    const incomingReceipts = sanitizeVerifiedReceipts(rawReceipts);
    const verifiedReceipts = isSem78Update
      ? {
          ...(existingData.verifiedReceipts || {}),
          ...(incomingReceipts['7'] ? { 7: incomingReceipts['7'] } : {}),
          ...(incomingReceipts['8'] ? { 8: incomingReceipts['8'] } : {}),
        }
      : incomingReceipts;

    const effectiveSemesterInputs = isSem78Update
      ? [2, 3, 4, 5, 6, 7, 8].map((sem) => {
          if (sem <= 6) {
            const prevRow = (existingData.breakdown || []).find((b) => Number(b.sem) === sem);
            return prevRow
              ? {
                  sem,
                  status: prevRow.status,
                  actualPaid: prevRow.actualPaid,
                  finePaid: prevRow.finePaid || 0,
                  arrearPaid: prevRow.arrearPaid || 0,
                }
              : { sem, status: 'NOT_PAID', actualPaid: 0, finePaid: 0, arrearPaid: 0 };
          }
          const incomingRow = Array.isArray(semesterInputs)
            ? semesterInputs.find((r) => Number(r?.sem) === sem)
            : null;
          const prevRow = (existingData.breakdown || []).find((b) => Number(b.sem) === sem);
          return (
            incomingRow ||
            (prevRow
              ? {
                  sem,
                  status: prevRow.status,
                  actualPaid: prevRow.actualPaid,
                  finePaid: prevRow.finePaid || 0,
                  arrearPaid: prevRow.arrearPaid || 0,
                }
              : { sem, status: 'NOT_PAID', actualPaid: 0, finePaid: 0, arrearPaid: 0 })
          );
        })
      : semesterInputs;
    const branchGroup = mapDeptToStreamGroup(rawDept);
    const customFeeEntry =
      typeof findCustomFeeEntry === 'function'
        ? await findCustomFeeEntry(db, { uid: decoded.uid, docId: userRecord.id, email })
        : null;
    const customFees = customFeeEntry
      ? computeCustomSemesterFees(branchGroup, customFeeEntry, isTfw)
      : null;
    const customFeeNote = customFeeEntry?.note || '';
    const summary = calculateRefundSummary(branchGroup, effectiveSemesterInputs, {
      isTfw,
      customFees,
      customFeeNote,
    });
    const bankDetails =
      summary.netCashRefundDue > 0
        ? isSem78Update && existingData?.bankDetails
          ? existingData.bankDetails
          : validateBankDetails(rawBank)
        : null;
    const editDiff = computeEditDiff(summary.breakdown, verifiedReceipts);
    const exceedsUnverifiedRevised = summary.breakdown.some(
      (r) => !verifiedReceipts?.[r.sem] && r.actualPaid > r.revisedFee
    );
    const bypassEntry =
      typeof findReceiptBypassEntry === 'function'
        ? await findReceiptBypassEntry(db, { uid: decoded.uid, docId: userRecord.id, email })
        : null;
    const receiptBypassOverride = Boolean(bypassEntry);
    const missingRequiredReceipts = [2, 3, 4, 5, 6].some((s) => !verifiedReceipts?.[s]);
    if (missingRequiredReceipts && !receiptBypassOverride) {
      return res.status(400).json({
        error: 'Receipts for Semesters 2 to 6 are required before submitting.',
      });
    }

    const actuallyEdited =
      editDiff.list.length > 0 ||
      exceedsUnverifiedRevised ||
      Boolean(wasEdited) ||
      (receiptBypassOverride && missingRequiredReceipts);

    const effectiveEditReason = String(
      editReason || (isSem78Update ? existingData?.editReason : '') || ''
    ).trim();

    if (actuallyEdited && !effectiveEditReason) {
      return res.status(400).json({ error: 'Please provide a reason for editing the parsed amounts.' });
    }

    const phone =
      userRecord.phone || userRecord.contactNo || userRecord.mobile || '';
    const petitionGroup =
      userRecord.group ||
      userRecord.phase ||
      userRecord.petitionNumber ||
      userRecord.collectionName ||
      '';
    const caseSerialNumber =
      userRecord.caseSerialNumber || userRecord.serialNumber || '';

    const claimDoc = {
      uid: decoded.uid,
      name: userRecord.fullName || userRecord.name || 'Petitioner',
      email,
      phone,
      petitionGroup,
      caseSerialNumber,
      universityRoll: userRecord.universityRoll || userRecord.rollNo || '',
      collegeRoll: userRecord.collegeRoll || '',
      department: rawDept,
      ...summary,
      bankDetails,
      wasEdited: actuallyEdited,
      editReason: actuallyEdited ? effectiveEditReason : '',
      editDiff: editDiff.list,
      verifiedReceipts,
      whitelistedOverride,
      receiptBypassOverride,
      unlockedForEdit: false,
      submittedAt: existingData?.submittedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (existingData && typeof claimRef.set === 'function') {
      await claimRef.set(claimDoc);
    } else {
      // Atomic create prevents double-submit races; writes ONLY to fee_refund_claims
      try {
        await claimRef.create(claimDoc);
      } catch (createErr) {
        if (createErr?.code === 6 || /ALREADY_EXISTS/i.test(createErr?.message || '')) {
          return res.status(409).json({
            error: 'Your claim has already been submitted and locked. Contact the Core 0 team if you need a reset.',
          });
        }
        throw createErr;
      }
    }

    return res.status(200).json({ ok: true, claim: claimDoc });
  } catch (err) {
    return res.status(400).json({ error: err.message || 'Failed to submit claim.' });
  }
}
