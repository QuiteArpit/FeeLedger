import { describe, it, expect } from 'vitest';
import { parseBcrecReceipt } from './receiptParser.js';
import { PAYMENT_STATUS } from '../constants/feeTables.js';

const SEM2_HOSTEL_TEXT = `
MONEY RECEIPT
DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR
Receipt No JRN-29022024-25 Date 29/02/2024
Student Name STUDENT ONE Roll Number 2300001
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
Student Name STUDENT ONE Roll Number 2300001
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
Roll Number 2300001
Semester 8th Semester
PARTICULARS AMOUNT SEMESTER
TUITION FEES 45,100.00 01/01/2027 - 30/06/2027
Total 45,100.00
`;

describe('parseBcrecReceipt', () => {
  it('excludes hostel mess & seat rent and detects PAID_REVISED on Sem 2', () => {
    const parsed = parseBcrecReceipt(SEM2_HOSTEL_TEXT, 'GROUP_A');
    expect(parsed.sem).toBe(2);
    expect(parsed.collegeRoll).toBe('2300001');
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
Student Name STUDENT TWO Roll Number 2300002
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
Student Name STUDENT THREE Roll Number 2300003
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
});
