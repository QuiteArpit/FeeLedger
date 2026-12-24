import { describe, it, expect } from 'vitest';
import {
  PAYMENT_STATUS,
  buildDefaultSemesterInputs,
  calculateRefundSummary,
  computeCustomSemesterFees,
  computeEditDiff,
  formatDepartmentAbbrev,
  getOriginalBonafideBreakdown,
  isTfwPetitioner,
  mapDeptToStreamGroup,
} from './feeTables.js';

describe('mapDeptToStreamGroup', () => {
  it('maps Group A branches correctly', () => {
    expect(mapDeptToStreamGroup('CSE')).toBe('GROUP_A');
    expect(mapDeptToStreamGroup('Computer Science and Engineering')).toBe('GROUP_A');
    expect(mapDeptToStreamGroup('Information Technology')).toBe('GROUP_A');
    expect(mapDeptToStreamGroup('ECE')).toBe('GROUP_A');
  });

  it('maps Group B branches including CSE sub-branches correctly', () => {
    expect(mapDeptToStreamGroup('CSE(AIML)')).toBe('GROUP_B');
    expect(mapDeptToStreamGroup('CSE (DS)')).toBe('GROUP_B');
    expect(mapDeptToStreamGroup('CSD')).toBe('GROUP_B');
    expect(mapDeptToStreamGroup('Electrical Engineering')).toBe('GROUP_B');
    expect(mapDeptToStreamGroup('ME')).toBe('GROUP_B');
    expect(mapDeptToStreamGroup('Civil Engineering')).toBe('GROUP_B');
  });
});

describe('calculateRefundSummary', () => {
  it('computes Group A with Sems 2-6 Paid Revised and 7th Sem Not Paid', () => {
    const inputs = buildDefaultSemesterInputs('GROUP_A');
    const res = calculateRefundSummary('GROUP_A', inputs);

    // 25575 + 24475 + 24475 + 23375 + 23375 = 121275
    expect(res.grossRefundable).toBe(121275);
    expect(res.seventhSemStatus).toBe(PAYMENT_STATUS.NOT_PAID);
    expect(res.adjustedForSeventhSem).toBe(49750);
    expect(res.remainingSeventhSemPayable).toBe(0);
    expect(res.netCashRefundDue).toBe(71525);
  });

  it('computes Group B with Sems 2-7 Paid Revised and 8th Sem Not Paid (adjusts against 8th Sem)', () => {
    const inputs = [
      { sem: 2, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 500 },
      { sem: 3, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 4, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 5, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 67700, finePaid: 1000 },
      { sem: 6, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 7, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 8, status: PAYMENT_STATUS.NOT_PAID, finePaid: 0 },
    ];
    const res = calculateRefundSummary('GROUP_B', inputs);

    // Excess: 23250 + 22250 + 22250 + 21250 + 21250 + 20250 = 130500; fines = 1500 -> 132000
    expect(res.grossRefundable).toBe(132000);
    expect(res.adjustedSem).toBe(8);
    expect(res.adjustedForSeventhSem).toBe(45450);
    expect(res.remainingSeventhSemPayable).toBe(0);
    expect(res.netCashRefundDue).toBe(132000 - 45450);
  });

  it('refunds full excess when Sems 2-8 are all Paid Revised', () => {
    const inputs = [
      { sem: 2, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 3, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 4, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 5, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 67700, finePaid: 0 },
      { sem: 6, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 7, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
      { sem: 8, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 65700, finePaid: 0 },
    ];
    const res = calculateRefundSummary('GROUP_B', inputs);

    // 130500 + 20250 = 150750
    expect(res.grossRefundable).toBe(150750);
    expect(res.adjustedSem).toBeNull();
    expect(res.adjustedForSeventhSem).toBe(0);
    expect(res.netCashRefundDue).toBe(150750);
  });

  it('handles 7th Sem Not Paid when gross refundable is less than 7th sem original fee', () => {
    const inputs = [
      { sem: 2, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 72025, finePaid: 0 },
      { sem: 3, status: PAYMENT_STATUS.PAID_ORIGINAL, finePaid: 0 },
      { sem: 4, status: PAYMENT_STATUS.PAID_ORIGINAL, finePaid: 0 },
      { sem: 5, status: PAYMENT_STATUS.PAID_ORIGINAL, finePaid: 0 },
      { sem: 6, status: PAYMENT_STATUS.PAID_ORIGINAL, finePaid: 0 },
      { sem: 7, status: PAYMENT_STATUS.NOT_PAID, finePaid: 0 },
    ];
    const res = calculateRefundSummary('GROUP_A', inputs);

    expect(res.grossRefundable).toBe(25575);
    expect(res.adjustedForSeventhSem).toBe(25575);
    expect(res.remainingSeventhSemPayable).toBe(49750 - 25575);
    expect(res.netCashRefundDue).toBe(0);
  });

  it('tracks per-semester edited fields and clears diff when reverted to parsed values', () => {
    const verified = {
      4: { status: PAYMENT_STATUS.PAID_ORIGINAL, academicPaid: 47550, finePaid: 5000, arrearPaid: 0 },
    };
    const edited = [{ sem: 4, status: PAYMENT_STATUS.PAID_ORIGINAL, actualPaid: 47550, finePaid: 6000, arrearPaid: 0 }];
    const diff1 = computeEditDiff(edited, verified);
    expect(diff1.bySem[4]).toEqual(['finePaid']);
    expect(diff1.list[0].changes[0]).toEqual({ field: 'finePaid', from: 5000, to: 6000 });

    const reverted = [{ sem: 4, status: PAYMENT_STATUS.PAID_ORIGINAL, actualPaid: 47550, finePaid: 5000, arrearPaid: 0 }];
    const diff2 = computeEditDiff(reverted, verified);
    expect(diff2.bySem[4]).toBeUndefined();
    expect(diff2.list).toEqual([]);
  });

  it('computes TFW Group A refund & 7th-sem adjustment using non-tuition original fees and development excess', () => {
    const inputs = [
      { sem: 2, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 11525, finePaid: 0 },
      { sem: 3, status: PAYMENT_STATUS.PAID_ORIGINAL, actualPaid: 2450, finePaid: 0 },
      { sem: 4, status: PAYMENT_STATUS.PAID_ORIGINAL, actualPaid: 2450, finePaid: 5000 },
      { sem: 5, status: PAYMENT_STATUS.PAID_ORIGINAL, actualPaid: 4450, finePaid: 2000 },
      { sem: 6, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 11525, finePaid: 0 },
      { sem: 7, status: PAYMENT_STATUS.NOT_PAID, actualPaid: 0, finePaid: 0 },
      { sem: 8, status: PAYMENT_STATUS.NOT_PAID, actualPaid: 0, finePaid: 0 },
    ];
    const res = calculateRefundSummary('GROUP_A', inputs, { isTfw: true });

    expect(res.isTfw).toBe(true);
    expect(res.grossRefundable).toBe(25150);
    expect(res.originalSeventhSemFee).toBe(2450);
    expect(res.adjustedForSeventhSem).toBe(2450);
    expect(res.remainingSeventhSemPayable).toBe(0);
    expect(res.netCashRefundDue).toBe(22700);
  });

  it('detects TFW Status from Firestore userRecord ("Yes"/"No")', () => {
    expect(isTfwPetitioner({ 'TFW Status': 'Yes' })).toBe(true);
    expect(isTfwPetitioner({ 'TFW Status': 'yes' })).toBe(true);
    expect(isTfwPetitioner({ 'TFW Status': 'No' })).toBe(false);
    expect(isTfwPetitioner({})).toBe(false);
  });

  it('abbreviates department names after B.Tech.', () => {
    expect(formatDepartmentAbbrev('B.Tech Electronics & Communication Engineering')).toBe('B.Tech. ECE');
    expect(formatDepartmentAbbrev('Computer Science and Engineering')).toBe('B.Tech. CSE');
    expect(formatDepartmentAbbrev('CSE (DS)')).toBe('B.Tech. CSE(DS)');
    expect(formatDepartmentAbbrev('Information Technology')).toBe('B.Tech. IT');
    expect(formatDepartmentAbbrev('-')).toBe('-');
  });

  it('preserves edited actualPaid under PAID_ORIGINAL while defaulting to original when omitted', () => {
    const res = calculateRefundSummary(
      'GROUP_A',
      [
        { sem: 2, status: PAYMENT_STATUS.PAID_ORIGINAL, actualPaid: 3000, finePaid: 0 },
        { sem: 3, status: PAYMENT_STATUS.PAID_ORIGINAL, finePaid: 0 },
      ],
      { isTfw: true }
    );
    expect(res.breakdown[0].actualPaid).toBe(3000);
    expect(res.breakdown[0].feeExcess).toBe(550);
    expect(res.breakdown[1].actualPaid).toBe(2450);
    expect(res.breakdown[1].feeExcess).toBe(0);
  });

  it('computes 20% tuition waiver and 50% from 3rd Sem custom fee profiles including 7th Sem adjustment', () => {
    const waiver20 = computeCustomSemesterFees('GROUP_A', { waiverPct: 20, fromSem: 2 });
    // Sem 2: original 80% of 44000 (35200) + 2450 = 37650; revised: 80% of 60500 (48400) + 9075 dev + 2450 = 59925
    expect(waiver20[2].original).toBe(37650);
    expect(waiver20[2].revised).toBe(59925);
    expect(waiver20[7].original).toBe(40290);

    const halfFromSem3 = computeCustomSemesterFees('GROUP_A', { waiverPct: 50, fromSem: 3 });
    // Sem 2 remains 100% (46450), Sem 3 is 50% of 45100 (22550) + 2450 = 25000, Sem 7 is 50% of 47300 (23650) + 2450 = 26100
    expect(halfFromSem3[2].original).toBe(46450);
    expect(halfFromSem3[3].original).toBe(25000);
    expect(halfFromSem3[7].original).toBe(26100);

    const summary = calculateRefundSummary(
      'GROUP_A',
      [
        { sem: 2, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 72025, finePaid: 0 },
        { sem: 3, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 39325, finePaid: 0 },
        { sem: 7, status: PAYMENT_STATUS.NOT_PAID, actualPaid: 0, finePaid: 0 },
      ],
      { customFees: halfFromSem3, customFeeNote: '50% off from 3rd Sem' }
    );
    expect(summary.hasCustomFees).toBe(true);
    expect(summary.breakdown[0].feeExcess).toBe(72025 - 46450);
    expect(summary.breakdown[1].feeExcess).toBe(39325 - 25000);
    expect(summary.originalSeventhSemFee).toBe(26100);
    expect(summary.adjustedForSeventhSem).toBe(26100);
  });

  it('supports discountScope (ORIGINAL_ONLY, REVISED_ONLY) and per-sem { original, revised } overrides', () => {
    const origOnly = computeCustomSemesterFees('GROUP_A', {
      waiverPct: 50,
      fromSem: 2,
      discountScope: 'ORIGINAL_ONLY',
    });
    expect(origOnly[2].original).toBe(24450); // 50% of 44000 + 2450
    expect(origOnly[2].revised).toBe(72025); // regular revised unchanged

    const revOnly = computeCustomSemesterFees('GROUP_A', {
      waiverPct: 20,
      fromSem: 2,
      discountScope: 'REVISED_ONLY',
      semOverrides: { 4: { original: 30000, revised: 55000 } },
    });
    expect(revOnly[2].original).toBe(46450); // regular original unchanged
    expect(revOnly[2].revised).toBe(59925); // 20% off revised tuition (48400) + 9075 dev + 2450
    expect(revOnly[4]).toEqual({ original: 30000, revised: 55000 });
  });

  it('preserves TFW fee baselines when computeCustomSemesterFees is called with isTfw = true', () => {
    const tfwCustom = computeCustomSemesterFees(
      'GROUP_A',
      { waiverPct: 20, fromSem: 2, semOverrides: { 5: { revised: 12000 } } },
      true
    );
    expect(tfwCustom[2]).toEqual({ original: 2450, revised: 11525 });
    expect(tfwCustom[5]).toEqual({ original: 4450, revised: 12000 });
  });

  it('updates originalSeventhSemFee to Sem 8 custom original when adjustedSem === 8', () => {
    const custom = computeCustomSemesterFees('GROUP_A', {
      semOverrides: { 8: { original: 30000, revised: 50000 } },
    });
    const res = calculateRefundSummary(
      'GROUP_A',
      [
        { sem: 2, status: PAYMENT_STATUS.PAID_REVISED, actualPaid: 72025 },
        { sem: 7, status: PAYMENT_STATUS.PAID_ORIGINAL, actualPaid: 49750 },
        { sem: 8, status: PAYMENT_STATUS.NOT_PAID },
      ],
      { customFees: custom }
    );
    expect(res.adjustedSem).toBe(8);
    expect(res.originalSeventhSemFee).toBe(30000);
    expect(res.adjustedForSeventhSem).toBe(25575);
  });

  it('computes Old (Original) Bonafide breakdown with optional custom fine, hostel, and followingSemMode', () => {
    const b7 = getOriginalBonafideBreakdown('GROUP_A', 7, {
      includeFine: true,
      fineLabel: 'LATE FINE',
      fineAmount: 1500,
    });
    expect(b7.total).toBe(49750 + 1500);
    expect(b7.followingSemFee).toBe(72025); // defaults to NEW
    expect(b7.items.find((i) => i.head === 'TUITION FEES')?.amount).toBe(47300);
    expect(b7.items.find((i) => i.head === 'LATE FINE')?.amount).toBe(1500);

    const b7HostelOld = getOriginalBonafideBreakdown('GROUP_B', 7, {
      includeHostel: true,
      followingSemMode: 'OLD',
    });
    expect(b7HostelOld.total).toBe(45450 + 33000 + 10000);
    expect(b7HostelOld.followingSemFee).toBe(45450);
    expect(b7HostelOld.followingSemHostelFee).toBe(37500);

    const b5Tfw = getOriginalBonafideBreakdown('GROUP_B', 5, { isTfw: true });
    expect(b5Tfw.total).toBe(4450);
    expect(b5Tfw.items.find((i) => i.head === 'PROFESSIONAL TRAINING FEES')?.amount).toBe(2000);
    expect(b5Tfw.items.find((i) => i.head === 'TUITION FEES')).toBeUndefined();
  });
});
