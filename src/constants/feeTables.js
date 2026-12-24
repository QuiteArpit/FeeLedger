/**
 * Verified Master Fee Tables (Supreme Court Judgment 2026 INSC 1120, Paras 5 & 9)
 * Scope: B.Tech 2023-2027 Batch, Semesters 2 to 7, Academic / Without Hostel.
 */

export const SEMESTERS = [
  { sem: 2, label: '2nd Sem', session: '2023–24 (Even)' },
  { sem: 3, label: '3rd Sem', session: '2024–25 (Odd)' },
  { sem: 4, label: '4th Sem', session: '2024–25 (Even)' },
  { sem: 5, label: '5th Sem', session: '2025–26 (Odd)' },
  { sem: 6, label: '6th Sem', session: '2025–26 (Even)' },
  { sem: 7, label: '7th Sem', session: '2026–27 (Odd)' },
  { sem: 8, label: '8th Sem', session: '2026–27 (Even)' },
];

export const PAYMENT_STATUS = {
  PAID_REVISED: 'PAID_REVISED',
  PAID_ORIGINAL: 'PAID_ORIGINAL',
  NOT_PAID: 'NOT_PAID',
};

export const STREAM_GROUPS = {
  GROUP_A: {
    id: 'GROUP_A',
    label: 'CSE / IT / ECE',
    branches: ['CSE', 'IT', 'ECE'],
    fees: {
      2: { original: 46450, revised: 72025 },
      3: { original: 47550, revised: 72025 },
      4: { original: 47550, revised: 72025 },
      5: { original: 50650, revised: 74025 },
      6: { original: 48650, revised: 72025 },
      7: { original: 49750, revised: 72025 },
      8: { original: 49750, revised: 72025 },
    },
  },
  GROUP_B: {
    id: 'GROUP_B',
    label: 'EE / ME / CE / CSD / CSE(AIML) / CSE(DS)',
    branches: ['EE', 'ME', 'CE', 'CSD', 'CSE(AIML)', 'CSE(DS)'],
    fees: {
      2: { original: 42450, revised: 65700 },
      3: { original: 43450, revised: 65700 },
      4: { original: 43450, revised: 65700 },
      5: { original: 46450, revised: 67700 },
      6: { original: 44450, revised: 65700 },
      7: { original: 45450, revised: 65700 },
      8: { original: 45450, revised: 65700 },
    },
  },
};

export const TFW_FEES = {
  GROUP_A: {
    2: { original: 2450, revised: 11525 },
    3: { original: 2450, revised: 11525 },
    4: { original: 2450, revised: 11525 },
    5: { original: 4450, revised: 13525 },
    6: { original: 2450, revised: 11525 },
    7: { original: 2450, revised: 11525 },
    8: { original: 2450, revised: 11525 },
  },
  GROUP_B: {
    2: { original: 2450, revised: 10700 },
    3: { original: 2450, revised: 10700 },
    4: { original: 2450, revised: 10700 },
    5: { original: 4450, revised: 12700 },
    6: { original: 2450, revised: 10700 },
    7: { original: 2450, revised: 10700 },
    8: { original: 2450, revised: 10700 },
  },
};

/**
 * Computes custom per-semester { original, revised } fee baselines from a
 * petitioner's concession profile (e.g. 20% off tuition, 50% off from Sem 3,
 * flat rupee discount, or explicit per-semester originalFee overrides).
 */
const DEV_FEE_BY_GROUP = {
  GROUP_A: 9075,
  GROUP_B: 8250,
};

/**
 * Computes custom per-semester { original, revised } fee baselines from a
 * petitioner's concession profile (e.g. 20% off tuition, 50% off from Sem 3/4,
 * flat rupee discount, or explicit per-semester original/revised overrides).
 * Note: Development Fee & non-tuition fees remain 100%; only Tuition Fee is discounted.
 */
export function computeCustomSemesterFees(branchGroup = 'GROUP_A', customProfile = null, isTfw = false) {
  const group = STREAM_GROUPS[branchGroup];
  if (!group) throw new Error(`Invalid branch group: ${branchGroup}`);
  if (!customProfile || typeof customProfile !== 'object') return null;

  const waiverPct = Math.max(0, Math.min(100, Number(customProfile.waiverPct) || 0));
  const fromSem = Math.max(2, Math.min(8, Number(customProfile.fromSem) || 2));
  const flatDiscount = Math.max(0, Math.round(Number(customProfile.flatDiscount) || 0));
  const discountScope = ['BOTH', 'ORIGINAL_ONLY', 'REVISED_ONLY'].includes(
    customProfile.discountScope
  )
    ? customProfile.discountScope
    : 'BOTH';
  const applyToOriginal = discountScope === 'BOTH' || discountScope === 'ORIGINAL_ONLY';
  const applyToRevised = discountScope === 'BOTH' || discountScope === 'REVISED_ONLY';
  const overrides =
    customProfile.semOverrides && typeof customProfile.semOverrides === 'object'
      ? customProfile.semOverrides
      : {};
  const devFee = DEV_FEE_BY_GROUP[branchGroup] || 0;

  const result = {};
  for (const { sem } of SEMESTERS) {
    const regular = isTfw ? TFW_FEES[branchGroup][sem] : group.fees[sem];
    const nonTuition = TFW_FEES[branchGroup][sem].original;
    const baseTuition = Math.max(0, regular.original - nonTuition);
    const revisedTuition = Math.max(0, regular.revised - nonTuition - devFee);

    let customOriginal = regular.original;
    let customRevised = regular.revised;

    if (sem >= fromSem && (waiverPct > 0 || flatDiscount > 0)) {
      if (applyToOriginal) {
        const discountedOriginalTuition = Math.max(
          0,
          Math.round(baseTuition * (1 - waiverPct / 100) - flatDiscount)
        );
        customOriginal = nonTuition + discountedOriginalTuition;
      }
      if (applyToRevised) {
        const discountedRevisedTuition = Math.max(
          0,
          Math.round(revisedTuition * (1 - waiverPct / 100) - flatDiscount)
        );
        customRevised = nonTuition + devFee + discountedRevisedTuition;
      }
    }

    const rawOv = overrides[sem] ?? overrides[String(sem)];
    if (rawOv !== undefined && rawOv !== null && rawOv !== '') {
      if (typeof rawOv === 'object' && !Array.isArray(rawOv)) {
        const ovOrig = Number(rawOv.original);
        if (rawOv.original !== undefined && rawOv.original !== '' && Number.isFinite(ovOrig) && ovOrig >= 0) {
          customOriginal = Math.min(500000, Math.round(ovOrig));
        }
        const ovRev = Number(rawOv.revised);
        if (rawOv.revised !== undefined && rawOv.revised !== '' && Number.isFinite(ovRev) && ovRev >= 0) {
          customRevised = Math.min(500000, Math.round(ovRev));
        }
      } else {
        const ovOrig = Number(rawOv);
        if (Number.isFinite(ovOrig) && ovOrig >= 0) {
          customOriginal = Math.min(500000, Math.round(ovOrig));
        }
      }
    }

    result[sem] = {
      original: customOriginal,
      revised: Math.max(customOriginal, customRevised),
    };
  }
  return result;
}

/**
 * Returns the semester fee table for a branch group (regular, TFW, or custom concession).
 */
export function getSemesterFees(branchGroup = 'GROUP_A', isTfw = false, customFees = null) {
  const group = STREAM_GROUPS[branchGroup];
  if (!group) throw new Error(`Invalid branch group: ${branchGroup}`);
  if (customFees) return customFees;
  return isTfw ? TFW_FEES[branchGroup] : group.fees;
}

/**
 * Checks Firestore petitioner record for TFW eligibility ("TFW Status": "Yes"/"No").
 */
export function isTfwPetitioner(userRecord = {}) {
  if (!userRecord || typeof userRecord !== 'object') return false;
  let raw =
    userRecord['TFW Status'] ??
    userRecord.tfwStatus ??
    userRecord.tfw_status ??
    userRecord.isTfw ??
    userRecord.tfw;
  if (raw === undefined) {
    for (const [k, v] of Object.entries(userRecord)) {
      if (k.trim().toLowerCase().replace(/[\s_]+/g, '') === 'tfwstatus') {
        raw = v;
        break;
      }
    }
  }
  if (typeof raw === 'boolean') return raw;
  const normalized = String(raw || '').trim().toLowerCase();
  return normalized === 'yes' || normalized === 'true' || normalized === '1' || normalized === 'tfw';
}

/**
 * Mirrors vakalatnama.co.in window.normalizeDept() to map a student's
 * Firestore department/branch string into GROUP_A or GROUP_B.
 */
export function mapDeptToStreamGroup(deptStr = '') {
  const raw = String(deptStr || '').trim().toLowerCase();
  if (!raw) return 'GROUP_A';

  const words = raw.split(/[^a-z0-9]+/).filter(Boolean);
  const has = (w) => words.includes(w);

  // Sub-branches of CSE first (these belong to Group B)
  if (has('design') || has('csd')) return 'GROUP_B';
  if (has('aiml') || (has('ai') && has('ml')) || has('artificial') || has('machine')) return 'GROUP_B';
  if (has('datascience') || (has('data') && has('science')) || has('ds')) return 'GROUP_B';
  if (has('ee') || has('electrical') || has('eee')) return 'GROUP_B';
  if (has('mechanical') || has('mech') || has('me')) return 'GROUP_B';
  if (has('civil') || has('ce')) return 'GROUP_B';

  // Group A: ECE, IT, core CSE
  if (has('ece') || has('etc') || has('communication') || has('telecommunication')) return 'GROUP_A';
  if (has('electronics') && !has('electrical') && !has('computer')) return 'GROUP_A';
  if (has('information') || has('infotech') || has('it')) return 'GROUP_A';
  if (has('computer') || has('cse') || has('cs') || has('software')) return 'GROUP_A';

  return 'GROUP_A';
}

/**
 * Formats a Firestore department/branch string as "B.Tech. <ABBR>" (e.g. B.Tech. ECE, B.Tech. CSE(DS)).
 */
export function formatDepartmentAbbrev(deptStr = '') {
  const raw = String(deptStr || '').trim();
  if (!raw || raw === '-') return '-';

  const words = raw.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const has = (w) => words.includes(w);

  if (has('design') || has('csd')) return 'B.Tech. CSD';
  if (has('aiml') || (has('ai') && has('ml')) || has('artificial') || has('machine')) return 'B.Tech. CSE(AIML)';
  if (has('datascience') || (has('data') && has('science')) || has('ds')) return 'B.Tech. CSE(DS)';
  if (has('ee') || has('electrical') || has('eee')) return 'B.Tech. EE';
  if (has('mechanical') || has('mech') || has('me')) return 'B.Tech. ME';
  if (has('civil') || has('ce')) return 'B.Tech. CE';
  if (has('ece') || has('etc') || has('communication') || has('telecommunication')) return 'B.Tech. ECE';
  if (has('electronics') && !has('electrical') && !has('computer')) return 'B.Tech. ECE';
  if (has('information') || has('infotech') || has('it')) return 'B.Tech. IT';
  if (has('computer') || has('cse') || has('cs') || has('software')) return 'B.Tech. CSE';

  return raw;
}

const FULL_DEPT_BY_ABBR = {
  'B.Tech. CSE': 'Computer Science and Engineering',
  'B.Tech. IT': 'Information Technology',
  'B.Tech. ECE': 'Electronics and Communication Engineering',
  'B.Tech. EE': 'Electrical Engineering',
  'B.Tech. ME': 'Mechanical Engineering',
  'B.Tech. CE': 'Civil Engineering',
  'B.Tech. CSD': 'Computer Science and Design',
  'B.Tech. CSE(AIML)': 'Computer Science and Engineering (AI & ML)',
  'B.Tech. CSE(DS)': 'Computer Science and Engineering (Data Science)',
};

export function formatDepartmentFull(deptStr = '') {
  const abbr = formatDepartmentAbbrev(deptStr);
  return FULL_DEPT_BY_ABBR[abbr] || String(deptStr || '').trim() || 'Engineering';
}

/**
 * Returns the Old (Original) fee breakdown items for a Bonafide / Certificate of Expenditure.
 */
export function getOriginalBonafideBreakdown(
  branchGroup = 'GROUP_A',
  sem = 7,
  {
    isTfw = false,
    customFees = null,
    includeFine = false,
    fineLabel = 'LATE FINE',
    fineAmount = 0,
    includeHostel = false,
    hostelMessCharge = 33000,
    hostelSeatRent = 10000,
    hostelFollowingFee = 37500,
    followingSemMode = 'NEW',
  } = {}
) {
  const s = Math.max(2, Math.min(8, Number(sem) || 7));
  const fees = getSemesterFees(branchGroup, isTfw, customFees);
  const masterOriginal = Number(fees[s]?.original || 0);

  const items = [{ head: 'EXAMINATION FEES OF MAKAUT', amount: 1200 }];
  if (includeHostel) {
    const mess = Math.max(0, Math.round(Number(hostelMessCharge) || 0));
    const seat = Math.max(0, Math.round(Number(hostelSeatRent) || 0));
    if (mess > 0) items.push({ head: 'HOSTEL MESS CHARGE', amount: mess });
    if (seat > 0) items.push({ head: 'HOSTEL SEAT RENT', amount: seat });
  }
  items.push({ head: 'LIBRARY FEES', amount: 750 });
  if (s === 5) {
    items.push({ head: 'PROFESSIONAL TRAINING FEES', amount: 2000 });
  }
  items.push({ head: 'STUDENT WELFARE FUND', amount: 500 });

  const nonTuitionSum =
    1200 + 750 + 500 + (s === 5 ? 2000 : 0);
  const tuition = Math.max(0, masterOriginal - nonTuitionSum);
  if (tuition > 0) {
    items.push({ head: 'TUITION FEES', amount: tuition });
  }

  const cleanFineAmt = includeFine ? Math.max(0, Math.round(Number(fineAmount) || 0)) : 0;
  if (cleanFineAmt > 0) {
    items.push({
      head: String(fineLabel || 'LATE FINE').trim().toUpperCase() || 'LATE FINE',
      amount: cleanFineAmt,
    });
  }

  const total = items.reduce((sum, it) => sum + it.amount, 0);
  const nextMaster = s < 8 ? fees[s + 1] : null;
  const useNewFollowing = String(followingSemMode || 'NEW').toUpperCase() !== 'OLD';
  const followingSemFee = nextMaster
    ? Number(useNewFollowing ? nextMaster.revised : nextMaster.original) || 0
    : 0;
  const followingSemHostelFee =
    s < 8 && includeHostel ? Math.max(0, Math.round(Number(hostelFollowingFee) || 0)) : 0;

  return {
    sem: s,
    items,
    total,
    followingSemFee,
    followingSemHostelFee,
    followingSemMode: useNewFollowing ? 'NEW' : 'OLD',
  };
}

/**
 * Preloads Semesters 2-6 as PAID_REVISED and Semester 7 as NOT_PAID.
 */
export function buildDefaultSemesterInputs(
  branchGroup = 'GROUP_A',
  { isTfw = false, customFees = null } = {}
) {
  const table = getSemesterFees(branchGroup, isTfw, customFees);
  return SEMESTERS.map(({ sem }) => {
    const status = sem >= 7 ? PAYMENT_STATUS.NOT_PAID : PAYMENT_STATUS.PAID_REVISED;
    const actualPaid = status === PAYMENT_STATUS.PAID_REVISED ? table[sem].revised : 0;
    return {
      sem,
      status,
      actualPaid,
      finePaid: 0,
      arrearPaid: 0,
    };
  });
}

/**
 * Pure server- & client-shared refund and 7th-semester settlement calculator.
 */
export function calculateRefundSummary(
  branchGroup,
  semesterInputs = [],
  { isTfw = false, customFees = null, customFeeNote = '' } = {}
) {
  const group = STREAM_GROUPS[branchGroup];
  if (!group) throw new Error(`Invalid branch group: ${branchGroup}`);
  const fees = getSemesterFees(branchGroup, isTfw, customFees);

  const inputBySem = new Map();
  for (const row of semesterInputs) {
    inputBySem.set(Number(row.sem), row);
  }

  let grossRefundable = 0;
  const breakdown = SEMESTERS.map(({ sem, label, session }) => {
    const master = fees[sem];
    const input = inputBySem.get(sem) || {};
    const status = Object.values(PAYMENT_STATUS).includes(input.status)
      ? input.status
      : PAYMENT_STATUS.NOT_PAID;

    let actualPaid = 0;
    if (status === PAYMENT_STATUS.PAID_REVISED) {
      const parsed = Number(input.actualPaid);
      actualPaid =
        input.actualPaid !== undefined &&
        input.actualPaid !== '' &&
        Number.isFinite(parsed) &&
        parsed >= 0
          ? Math.min(500000, Math.round(parsed))
          : master.revised;
    } else if (status === PAYMENT_STATUS.PAID_ORIGINAL) {
      const parsed = Number(input.actualPaid);
      actualPaid =
        input.actualPaid !== undefined &&
        input.actualPaid !== '' &&
        Number.isFinite(parsed) &&
        parsed >= 0
          ? Math.min(500000, Math.round(parsed))
          : master.original;
    }

    const fineParsed = Number(input.finePaid);
    const finePaid =
      Number.isFinite(fineParsed) && fineParsed >= 0
        ? Math.min(100000, Math.round(fineParsed))
        : 0;

    const arrearParsed = Number(input.arrearPaid);
    const arrearPaid =
      Number.isFinite(arrearParsed) && arrearParsed >= 0
        ? Math.min(300000, Math.round(arrearParsed))
        : 0;

    const feeExcess =
      status === PAYMENT_STATUS.PAID_REVISED || status === PAYMENT_STATUS.PAID_ORIGINAL
        ? Math.max(0, actualPaid - master.original)
        : 0;
    const totalRefundable = feeExcess + finePaid + arrearPaid;
    grossRefundable += totalRefundable;

    return {
      sem,
      label,
      session,
      status,
      originalFee: master.original,
      revisedFee: master.revised,
      actualPaid,
      feeExcess,
      finePaid,
      arrearPaid,
      totalRefundable,
    };
  });

  const seventhRow = breakdown.find((b) => b.sem === 7);
  const eighthRow = breakdown.find((b) => b.sem === 8);
  const seventhSemStatus = seventhRow ? seventhRow.status : PAYMENT_STATUS.NOT_PAID;
  const eighthSemStatus = eighthRow ? eighthRow.status : PAYMENT_STATUS.NOT_PAID;

  // Adjust against the earliest unpaid upcoming semester (7th first, else 8th)
  let adjustedSem = null;
  let adjustedSemOriginalFee = 0;
  if (seventhSemStatus === PAYMENT_STATUS.NOT_PAID) {
    adjustedSem = 7;
    adjustedSemOriginalFee = fees[7].original;
  } else if (eighthSemStatus === PAYMENT_STATUS.NOT_PAID) {
    adjustedSem = 8;
    adjustedSemOriginalFee = fees[8].original;
  }

  let adjustedForSeventhSem = 0;
  let remainingSeventhSemPayable = 0;
  let netCashRefundDue = grossRefundable;

  if (adjustedSem !== null) {
    adjustedForSeventhSem = Math.min(grossRefundable, adjustedSemOriginalFee);
    remainingSeventhSemPayable = Math.max(0, adjustedSemOriginalFee - grossRefundable);
    netCashRefundDue = Math.max(0, grossRefundable - adjustedSemOriginalFee);
  }

  return {
    branchGroup: group.id,
    branchGroupLabel: group.label,
    isTfw: Boolean(isTfw),
    hasCustomFees: Boolean(customFees),
    customFeeNote: customFees ? String(customFeeNote || '').trim() : '',
    breakdown,
    grossRefundable,
    seventhSemStatus,
    eighthSemStatus,
    adjustedSem,
    originalSeventhSemFee: adjustedSemOriginalFee || fees[7].original,
    adjustedForSeventhSem,
    remainingSeventhSemPayable,
    netCashRefundDue,
  };
}

/**
 * Compares final submitted breakdown against PDF-parsed verifiedReceipts
 * to detect which semesters and fields were edited (and reverts cleanly if restored).
 */
export function computeEditDiff(breakdown = [], verifiedReceipts = {}) {
  const bySem = {};
  const list = [];

  for (const row of breakdown) {
    const parsed = verifiedReceipts?.[row.sem];
    if (!parsed) continue;

    const changes = [];
    if (parsed.status && row.status !== parsed.status) {
      changes.push({ field: 'status', from: parsed.status, to: row.status });
    }
    if (row.actualPaid !== Number(parsed.academicPaid ?? 0)) {
      changes.push({ field: 'actualPaid', from: Number(parsed.academicPaid ?? 0), to: row.actualPaid });
    }
    if (row.finePaid !== Number(parsed.finePaid ?? 0)) {
      changes.push({ field: 'finePaid', from: Number(parsed.finePaid ?? 0), to: row.finePaid });
    }
    if ((row.arrearPaid || 0) !== Number(parsed.arrearPaid ?? 0)) {
      changes.push({ field: 'arrearPaid', from: Number(parsed.arrearPaid ?? 0), to: row.arrearPaid || 0 });
    }

    if (changes.length > 0) {
      bySem[row.sem] = changes.map((c) => c.field);
      list.push({ sem: row.sem, changes });
    }
  }

  return { bySem, list };
}
