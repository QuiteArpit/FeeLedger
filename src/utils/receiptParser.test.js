import { describe, it, expect } from 'vitest';
import { parseBcrecReceipt } from './receiptParser.js';
import { PAYMENT_STATUS } from '../constants/feeTables.js';

const SEM2_HOSTEL_TEXT = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-29022024-25 Date 29/02/2024
Student Name ARPIT MISHRA Roll Number 2303114
Semester 2nd Semester
Boarding Category DAY SCHOLAR
University Roll
PARTICULARS AMOUNT SEMESTER
DEVELOPMENT 9,075.00 01/01/2024 - 30/06/2024
EXAMINATION FEES OF MAKAUT 1,200.00 01/01/2024 - 30/06/2024
HOSTEL MESS CHARGE 24,000.00 01/01/2024 - 30/06/2024
HOSTEL SEAT RENT 9,000.00 01/01/2024 - 30/06/2024
LIBRARY FEES 750.00 01/01/2024 - 30/06/2024
STUDENT WELFARE FUND 500.00 01/01/2024 - 30/06/2024
TUITION FEES 60,500.00 01/01/2024 - 30/06/2024
Total 105,025.00
`;

const SEM4_FINE_ORIGINAL_TEXT = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-10022025-11 Date 10/02/2025
Student Name ARPIT MISHRA Roll Number 2303114
Semester 4th Semester
PARTICULARS AMOUNT SEMESTER
EXAMINATION FEES OF MAKAUT 1,200.00 01/01/2025 - 30/06/2025
FINE 5,000.00 ONE TIME
LIBRARY FEES 750.00 01/01/2025 - 30/06/2025
STUDENT WELFARE FUND 500.00 01/01/2025 - 30/06/2025
TUITION FEES 45,100.00 01/01/2025 - 30/06/2025
Total 52,550.00
`;

const SEM8_OUT_OF_SCOPE = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Roll Number 2303114
Semester 8th Semester
PARTICULARS AMOUNT SEMESTER
TUITION FEES 45,100.00 01/01/2027 - 30/06/2027
Total 45,100.00
`;

describe('parseBcrecReceipt', () => {
  it('excludes hostel mess & seat rent and detects PAID_REVISED on Sem 2', () => {
    const parsed = parseBcrecReceipt(SEM2_HOSTEL_TEXT, 'GROUP_A');
    expect(parsed.sem).toBe(2);
    expect(parsed.collegeRoll).toBe('2303114');
    expect(parsed.hostelExcluded).toBe(33000);
    expect(parsed.academicPaid).toBe(72025);
    expect(parsed.finePaid).toBe(0);
    expect(parsed.status).toBe(PAYMENT_STATUS.PAID_REVISED);
  });

  it('separates FINE from original academic fee and detects PAID_ORIGINAL on Sem 4', () => {
    const parsed = parseBcrecReceipt(SEM4_FINE_ORIGINAL_TEXT, 'GROUP_A');
    expect(parsed.sem).toBe(4);
    expect(parsed.academicPaid).toBe(47550);
    expect(parsed.finePaid).toBe(5000);
    expect(parsed.hostelExcluded).toBe(0);
    expect(parsed.status).toBe(PAYMENT_STATUS.PAID_ORIGINAL);
  });

  it('parses standalone 8th Semester receipts within 2nd-8th scope', () => {
    const parsed = parseBcrecReceipt(SEM8_OUT_OF_SCOPE, 'GROUP_A');
    expect(parsed.sem).toBe(8);
    expect(parsed.allocations).toEqual([
      { sem: 8, status: PAYMENT_STATUS.PAID_ORIGINAL, academicPaid: 45100, finePaid: 0, arrearPaid: 0 },
    ]);
  });

  it('splits combined "7 to 8" hostelier receipt into both 7th and 8th Sem academic fees and excludes hostel', () => {
    const COMBINED_7_TO_8 = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-17072026-47 Date 17/07/2026
Student Name ADITYA RAJ Roll Number 2307072
Semester 7 to 8
Boarding Category HOSTELIER
Stream Electrical Engineering
PARTICULARS AMOUNT SEMESTER
DEVELOPMENT 16,500.00 01/07/2026 - 30/06/2027
EXAMINATION FEES OF MAKAUT 2,400.00 01/07/2026 - 30/06/2027
HOSTEL MESS CHARGE 60,500.00 01/07/2026 - 30/06/2027
HOSTEL SEAT RENT 20,000.00 01/07/2026 - 30/06/2027
LIBRARY FEES 1,500.00 01/07/2026 - 30/06/2027
STUDENT WELFARE FUND 1,000.00 01/07/2026 - 30/06/2027
TUITION FEES 110,000.00 01/07/2026 - 30/06/2027
Total 211,900.00
`;
    const parsed = parseBcrecReceipt(COMBINED_7_TO_8, 'GROUP_B');
    expect(parsed.isCombined).toBe(true);
    expect(parsed.startSem).toBe(7);
    expect(parsed.endSem).toBe(8);
    expect(parsed.hostelExcluded).toBe(80500);
    expect(parsed.totalAcademicOnReceipt).toBe(131400);
    expect(parsed.allocations).toEqual([
      { sem: 7, status: PAYMENT_STATUS.PAID_REVISED, academicPaid: 65700, finePaid: 0, arrearPaid: 0 },
      { sem: 8, status: PAYMENT_STATUS.PAID_REVISED, academicPaid: 65700, finePaid: 0, arrearPaid: 0 },
    ]);
  });

  it('separates ARREAR DEVELOPMENT FEES and ARREAR TUITION FEES into arrearPaid on Sem 6', () => {
    const SAGNIK_SEM6_ARREAR = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-09022026-69 Date 09/02/2026
Student Name SAGNIK BERA Roll Number 2303083
Semester 6th Semester
PARTICULARS AMOUNT SEMESTER
ARREAR DEVELOPMENT FEES 27,225.00 01/01/2026 - 30/06/2026
ARREAR TUITION FEES 45,100.00 01/01/2026 - 30/06/2026
DEVELOPMENT 9,075.00 01/01/2026 - 30/06/2026
EXAMINATION FEES OF MAKAUT 1,200.00 01/01/2026 - 30/06/2026
LIBRARY FEES 750.00 01/01/2026 - 30/06/2026
STUDENT WELFARE FUND 500.00 01/01/2026 - 30/06/2026
TUITION FEES 60,500.00 01/01/2026 - 30/06/2026
Total 144,350.00
`;
    const parsed = parseBcrecReceipt(SAGNIK_SEM6_ARREAR, 'GROUP_A');
    expect(parsed.sem).toBe(6);
    expect(parsed.academicPaid).toBe(72025);
    expect(parsed.arrearPaid).toBe(72325);
    expect(parsed.finePaid).toBe(0);
    expect(parsed.status).toBe(PAYMENT_STATUS.PAID_REVISED);
  });

  it('auto-detects TFW receipts (no tuition fee) and marks Development Fee semesters as PAID_REVISED', () => {
    const TFW_SEM2_DEV = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-31012024-11 Date 31/01/2024
Student Name SUDIP SHOW Roll Number 2305121
Semester 2nd Semester
University Roll 7001104968
PARTICULARS AMOUNT SEMESTER
DEVELOPMENT 9,075.00 01/01/2024 - 30/06/2024
EXAMINATION FEES OF MAKAUT 1,200.00 01/01/2024 - 30/06/2024
LIBRARY FEES 750.00 01/01/2024 - 30/06/2024
STUDENT WELFARE FUND 500.00 01/01/2024 - 30/06/2024
Total 11,525.00
`;
    const TFW_SEM5_FINE = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-20112025-43 Date 20/11/2025
Student Name SUDIP SHOW Roll Number 2305121
Semester 5th Semester
PARTICULARS AMOUNT SEMESTER
EXAMINATION FEES OF MAKAUT 1,200.00 01/07/2025 - 31/12/2025
FINE 2,000.00 ONE TIME
LIBRARY FEES 750.00 01/07/2025 - 31/12/2025
PROFESSIONAL TRAINING FEES 2,000.00 01/07/2025 - 31/12/2025
STUDENT WELFARE FUND 500.00 01/07/2025 - 31/12/2025
Total 6,450.00
`;
    const parsed2 = parseBcrecReceipt(TFW_SEM2_DEV, 'GROUP_A');
    expect(parsed2.isTfw).toBe(true);
    expect(parsed2.sem).toBe(2);
    expect(parsed2.academicPaid).toBe(11525);
    expect(parsed2.status).toBe(PAYMENT_STATUS.PAID_REVISED);

    const parsed5 = parseBcrecReceipt(TFW_SEM5_FINE, 'GROUP_A');
    expect(parsed5.isTfw).toBe(true);
    expect(parsed5.sem).toBe(5);
    expect(parsed5.academicPaid).toBe(4450);
    expect(parsed5.finePaid).toBe(2000);
    expect(parsed5.status).toBe(PAYMENT_STATUS.PAID_ORIGINAL);
  });

  it('tallies multi-page PDFs containing multiple receipts for the same semester', () => {
    const MULTI_PAGE_SEM7 = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-18082026-8 Date 18/08/2026
Student Name APOORV RAJ Roll Number 2301011
Semester 7th Semester
PARTICULARS AMOUNT SEMESTER
DEVELOPMENT 8,250.00 01/07/2026 - 31/12/2026
EXAMINATION FEES OF MAKAUT 1,200.00 01/07/2026 - 31/12/2026
FINE 500.00 ONE TIME
HOSTEL MESS CHARGE 30,000.00 01/07/2026 - 31/12/2026
HOSTEL SEAT RENT 30,000.00 01/07/2026 - 31/12/2026
LIBRARY FEES 750.00 01/07/2026 - 31/12/2026
STUDENT WELFARE FUND 500.00 01/07/2026 - 31/12/2026
TUITION FEES 55,000.00 01/07/2026 - 31/12/2026
Total 126,200.00
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-21092026-2 Date 21/09/2026
Student Name APOORV RAJ Roll Number 2301011
Semester 7th Semester
PARTICULARS AMOUNT SEMESTER
DEVELOPMENT 825.00 01/07/2026 - 31/12/2026
HOSTEL MESS CHARGE 3,000.00 01/07/2026 - 31/12/2026
TUITION FEES 5,500.00 01/07/2026 - 31/12/2026
Total 9,325.00
`;
    const parsed = parseBcrecReceipt(MULTI_PAGE_SEM7, 'GROUP_A');
    expect(parsed.receiptCount).toBe(2);
    expect(parsed.sem).toBe(7);
    expect(parsed.academicPaid).toBe(72025);
    expect(parsed.finePaid).toBe(500);
    expect(parsed.hostelExcluded).toBe(63000);
    expect(parsed.status).toBe(PAYMENT_STATUS.PAID_REVISED);
    expect(parsed.receiptNo).toBe('JRN-18082026-8, JRN-21092026-2');
  });

  it('parses ADJUSTMENT DOCUMENT format (rptStudentMrOther.rpt) with "Semester <N>" and "PARTICULARS SEM AMOUNT"', () => {
    const ADJUSTMENT_DOC = `
ADJUSTMENT DOCUMENT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-21052025-12 Date 21/05/2025
Student Name SUSHMIT GHOSH Roll Number 2313073
Fathers Name SANTANU GHOSH Semester 4
Stream Computer Science and Design
PARTICULARS SEM AMOUNT
TUITION FEES 4 41000.00
FINE 4 5000.00
EXAMINATION FEES OF MAKAUT 4 1200.00
LIBRARY FEES 4 750.00
STUDENT WELFARE FUND 4 500.00
Total 48,450.00
`;
    const parsed = parseBcrecReceipt(ADJUSTMENT_DOC, 'GROUP_B');
    expect(parsed.sem).toBe(4);
    expect(parsed.collegeRoll).toBe('2313073');
    expect(parsed.academicPaid).toBe(43450);
    expect(parsed.finePaid).toBe(5000);
    expect(parsed.status).toBe(PAYMENT_STATUS.PAID_ORIGINAL);
    expect(parsed.isTfw).toBe(false);
  });

  it('tallies split common items (e.g. TUITION FEES across 2 pages) and re-evaluates status from combined total', () => {
    const RAKESH_MERGED_SEM6 = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-12062026-57 Date 12/06/2026
Student Name RAKESH MUKHERJEE Roll Number 2303024
Semester 6th Semester
PARTICULARS AMOUNT SEMESTER
DEVELOPMENT 9,075.00 01/01/2026 - 30/06/2026
TUITION FEES 14,300.00 01/01/2026 - 30/06/2026
Total 23,375.00
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-17042026-5 Date 17/04/2026
Student Name RAKESH MUKHERJEE Roll Number 2303024
Semester 6th Semester
PARTICULARS AMOUNT SEMESTER
EXAMINATION FEES OF MAKAUT 1,200.00 01/01/2026 - 30/06/2026
FINE 3,000.00 ONE TIME
LIBRARY FEES 750.00 01/01/2026 - 30/06/2026
STUDENT WELFARE FUND 500.00 01/01/2026 - 30/06/2026
TUITION FEES 46,200.00 01/01/2026 - 30/06/2026
Total 51,650.00
`;
    const parsed = parseBcrecReceipt(RAKESH_MERGED_SEM6, 'GROUP_A');
    expect(parsed.receiptCount).toBe(2);
    expect(parsed.sem).toBe(6);
    expect(parsed.academicPaid).toBe(72025);
    expect(parsed.finePaid).toBe(3000);
    expect(parsed.status).toBe(PAYMENT_STATUS.PAID_REVISED);
    expect(parsed.receiptNo).toBe('JRN-12062026-57, JRN-17042026-5');
  });

  it('guards against division by zero when customFees has totalRevised === 0 on combined receipt', () => {
    const COMBINED_2_3 = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-10012025-1 Date 10/01/2025
Student Name TEST STUDENT Roll Number 2301001
Semester 2 to 3
PARTICULARS AMOUNT SEMESTER
TUITION FEES 1,000.00 01/01/2024 - 31/12/2024
Total 1,000.00
`;
    const zeroFees = {
      2: { original: 0, revised: 0 },
      3: { original: 0, revised: 0 },
      4: { original: 0, revised: 0 },
      5: { original: 0, revised: 0 },
      6: { original: 0, revised: 0 },
      7: { original: 0, revised: 0 },
      8: { original: 0, revised: 0 },
    };
    const parsed = parseBcrecReceipt(COMBINED_2_3, 'GROUP_A', { customFees: zeroFees });
    expect(parsed.allocations).toHaveLength(2);
    expect(parsed.allocations[0].academicPaid).toBe(500);
    expect(parsed.allocations[1].academicPaid).toBe(500);
    expect(Number.isNaN(parsed.allocations[0].academicPaid)).toBe(false);
  });
});
