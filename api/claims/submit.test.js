import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockCreate = vi.fn();
const mockGetAdminServices = vi.fn();
const mockLoadPetitionerByUid = vi.fn();
const mockVerifyBearerToken = vi.fn();
const mockIsAdminUser = vi.fn();
const mockIsFounderUser = vi.fn();
const mockFindWhitelistEntry = vi.fn();
const mockFindReceiptBypassEntry = vi.fn();
const mockFindCustomFeeEntry = vi.fn();
const mockGetActiveUserCollections = vi.fn();
const mockLoadAllPetitioners = vi.fn();

vi.mock('../_lib/firebaseAdmin.js', () => ({
  getAdminServices: (...args) => mockGetAdminServices(...args),
  loadPetitionerByUid: (...args) => mockLoadPetitionerByUid(...args),
  verifyBearerToken: (...args) => mockVerifyBearerToken(...args),
  isAdminUser: (...args) => mockIsAdminUser(...args),
  isFounderUser: (...args) => mockIsFounderUser(...args),
  findWhitelistEntry: (...args) => mockFindWhitelistEntry(...args),
  findReceiptBypassEntry: (...args) => mockFindReceiptBypassEntry(...args),
  findCustomFeeEntry: (...args) => mockFindCustomFeeEntry(...args),
  getActiveUserCollections: (...args) => mockGetActiveUserCollections(...args),
  getParentGroupsMap: () => Promise.resolve(new Map()),
  loadAllPetitioners: (...args) => mockLoadAllPetitioners(...args),
  normalizePetitionerRecord: (data = {}) => ({
    id: data.id,
    uid: String(data.uid || data.id || ''),
    name: data.fullName || data.name || 'Petitioner',
    email: String(
      data.email || data.Email || data['Contact Email'] || data.authEmail || ''
    ).trim(),
    phone: String(data.phone || data.contactNo || data.mobile || ''),
    collegeRoll: String(data.collegeRoll || ''),
    universityRoll: String(data.universityRoll || data.rollNo || ''),
    department: String(data.department || data.dept || data.branch || ''),
    petitionGroup: String(
      data.group || data.phase || data.petitionNumber || data.collectionName || ''
    ),
    caseSerialNumber: data.caseSerialNumber || data.serialNumber || '',
  }),
}));

import submitHandler, { sanitizeVerifiedReceipts, validateBankDetails } from './submit.js';
import adminHandler, { enrichClaimsWithPetitionerInfo } from '../admin/claims.js';
import whitelistHandler from '../admin/whitelist.js';
import customFeesHandler from '../admin/custom-fees.js';
import receiptBypassHandler from '../admin/receipt-bypass.js';
import whitelistStatusHandler from './whitelist-status.js';

function createRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(c) {
      res.statusCode = c;
      return res;
    },
    json(d) {
      res.body = d;
      return res;
    },
  };
  return res;
}

const VALID_BANK = {
  accountName: 'Student One',
  accountNumber: '123456789012',
  confirmAccountNumber: '123456789012',
  bankName: 'State Bank of India',
  ifsc: 'sbin0001234',
  branch: 'Durgapur',
  accountType: 'Savings',
};

const VALID_RECEIPTS = {
  2: { status: 'PAID_REVISED', academicPaid: 72025, finePaid: 0, arrearPaid: 0 },
  3: { status: 'PAID_REVISED', academicPaid: 72025, finePaid: 0, arrearPaid: 0 },
  4: { status: 'PAID_REVISED', academicPaid: 72025, finePaid: 0, arrearPaid: 0 },
  5: { status: 'PAID_REVISED', academicPaid: 74025, finePaid: 0, arrearPaid: 0 },
  6: { status: 'PAID_REVISED', academicPaid: 72025, finePaid: 0, arrearPaid: 0 },
};

const VALID_SEMESTER_INPUTS = [
  { sem: 2, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
  { sem: 3, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
  { sem: 4, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
  { sem: 5, status: 'PAID_REVISED', actualPaid: 74025, finePaid: 0, arrearPaid: 0 },
  { sem: 6, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
];

describe('validateBankDetails', () => {
  it('accepts valid bank details and uppercases IFSC', () => {
    const res = validateBankDetails(VALID_BANK);
    expect(res.ifsc).toBe('SBIN0001234');
    expect(res.accountType).toBe('Savings');
  });

  it('rejects mismatched account numbers or invalid IFSC', () => {
    expect(() =>
      validateBankDetails({ ...VALID_BANK, confirmAccountNumber: '999999999999' })
    ).toThrow(/do not match/i);
    expect(() =>
      validateBankDetails({ ...VALID_BANK, ifsc: 'INVALID' })
    ).toThrow(/IFSC/i);
  });
});

describe('POST /api/claims/submit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u1', email: 'u1@example.com' });
    mockGetAdminServices.mockReturnValue({
      db: {
        collection: () => ({
          doc: () => ({ create: mockCreate }),
        }),
      },
    });
  });

  it('returns 400 when department is missing on Firestore profile', async () => {
    mockLoadPetitionerByUid.mockResolvedValue({ name: 'Test', collections: {} });
    const req = { method: 'POST', body: { bankDetails: VALID_BANK } };
    const res = createRes();
    await submitHandler(req, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Department\/Branch is missing/i);
  });

  it('returns 400 when edited vs verifiedReceipts without editReason even if wasEdited=false', async () => {
    mockLoadPetitionerByUid.mockResolvedValue({
      name: 'Test',
      department: 'CSE',
      collections: {},
    });
    const req = {
      method: 'POST',
      body: {
        bankDetails: VALID_BANK,
        wasEdited: false,
        editReason: '',
        verifiedReceipts: {
          ...VALID_RECEIPTS,
          2: { status: 'PAID_REVISED', academicPaid: 72025, finePaid: 0, arrearPaid: 0 },
        },
        semesterInputs: [
          { sem: 2, status: 'PAID_REVISED', actualPaid: 80000, finePaid: 0, arrearPaid: 0 },
          { sem: 3, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
          { sem: 4, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
          { sem: 5, status: 'PAID_REVISED', actualPaid: 74025, finePaid: 0, arrearPaid: 0 },
          { sem: 6, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
        ],
      },
    };
    const res = createRes();
    await submitHandler(req, res);
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/reason for editing/i);
  });

  it('allows unedited PDF-verified amounts that exceed master revisedFee without editReason', async () => {
    mockLoadPetitionerByUid.mockResolvedValue({
      name: 'Test',
      department: 'CSE',
      collections: {},
    });
    mockCreate.mockResolvedValue({});
    const req = {
      method: 'POST',
      body: {
        bankDetails: VALID_BANK,
        wasEdited: false,
        editReason: '',
        verifiedReceipts: {
          ...VALID_RECEIPTS,
          6: { status: 'PAID_REVISED', academicPaid: 74025, finePaid: 0, arrearPaid: 0 },
        },
        semesterInputs: [
          { sem: 2, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
          { sem: 3, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
          { sem: 4, status: 'PAID_REVISED', actualPaid: 72025, finePaid: 0, arrearPaid: 0 },
          { sem: 5, status: 'PAID_REVISED', actualPaid: 74025, finePaid: 0, arrearPaid: 0 },
          { sem: 6, status: 'PAID_REVISED', actualPaid: 74025, finePaid: 0, arrearPaid: 0 },
        ],
      },
    };
    const res = createRes();
    await submitHandler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.claim.wasEdited).toBe(false);
  });

  it('returns 409 on ALREADY_EXISTS from atomic create()', async () => {
    mockLoadPetitionerByUid.mockResolvedValue({
      name: 'Test',
      department: 'CSE',
      collections: {},
    });
    mockCreate.mockRejectedValue(Object.assign(new Error('ALREADY_EXISTS'), { code: 6 }));
    const req = {
      method: 'POST',
      body: {
        bankDetails: VALID_BANK,
        verifiedReceipts: VALID_RECEIPTS,
        semesterInputs: VALID_SEMESTER_INPUTS,
      },
    };
    const res = createRes();
    await submitHandler(req, res);
    expect(res.statusCode).toBe(409);
  });

  it('computes and stores TFW refund summary from Firestore "TFW Status": "Yes"', async () => {
    mockLoadPetitionerByUid.mockResolvedValue({
      name: 'Student Four',
      department: 'ECE',
      phone: '9876543210',
      group: 'Phase 1',
      caseSerialNumber: '42',
      'TFW Status': 'Yes',
      collections: {},
    });
    mockCreate.mockResolvedValue({});
    const req = {
      method: 'POST',
      body: {
        bankDetails: VALID_BANK,
        verifiedReceipts: {
          2: { status: 'PAID_REVISED', academicPaid: 11525, finePaid: 0, arrearPaid: 0 },
          3: { status: 'PAID_ORIGINAL', academicPaid: 2450, finePaid: 0, arrearPaid: 0 },
          4: { status: 'PAID_ORIGINAL', academicPaid: 2450, finePaid: 5000, arrearPaid: 0 },
          5: { status: 'PAID_ORIGINAL', academicPaid: 4450, finePaid: 2000, arrearPaid: 0 },
          6: { status: 'PAID_REVISED', academicPaid: 11525, finePaid: 0, arrearPaid: 0 },
        },
        semesterInputs: [
          { sem: 2, status: 'PAID_REVISED', actualPaid: 11525, finePaid: 0, arrearPaid: 0 },
          { sem: 3, status: 'PAID_ORIGINAL', actualPaid: 2450, finePaid: 0, arrearPaid: 0 },
          { sem: 4, status: 'PAID_ORIGINAL', actualPaid: 2450, finePaid: 5000, arrearPaid: 0 },
          { sem: 5, status: 'PAID_ORIGINAL', actualPaid: 4450, finePaid: 2000, arrearPaid: 0 },
          { sem: 6, status: 'PAID_REVISED', actualPaid: 11525, finePaid: 0, arrearPaid: 0 },
          { sem: 7, status: 'NOT_PAID', actualPaid: 0, finePaid: 0, arrearPaid: 0 },
          { sem: 8, status: 'NOT_PAID', actualPaid: 0, finePaid: 0, arrearPaid: 0 },
        ],
      },
    };
    const res = createRes();
    await submitHandler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.claim.isTfw).toBe(true);
    expect(res.body.claim.phone).toBe('9876543210');
    expect(res.body.claim.petitionGroup).toBe('Phase 1');
    expect(res.body.claim.caseSerialNumber).toBe('42');
    expect(res.body.claim.grossRefundable).toBe(25150);
    expect(res.body.claim.adjustedForSeventhSem).toBe(2450);
    expect(res.body.claim.netCashRefundDue).toBe(22700);
  });
});

describe('/api/admin/claims', () => {
  it('returns 403 for non-admin users', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u2', email: 'student@example.com' });
    mockGetAdminServices.mockReturnValue({ db: {} });
    mockLoadPetitionerByUid.mockResolvedValue({ role: 'student' });
    mockIsAdminUser.mockReturnValue(false);

    const req = { method: 'GET' };
    const res = createRes();
    await adminHandler(req, res);
    expect(res.statusCode).toBe(403);
  });

  it('returns 400 when DELETE receives an invalid uid path', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'admin1', email: 'core0legalteam@gmail.com' });
    mockGetAdminServices.mockReturnValue({ db: {} });
    mockLoadPetitionerByUid.mockResolvedValue({ role: 'founder' });
    mockIsAdminUser.mockReturnValue(true);

    const req = { method: 'DELETE', body: { uid: 'bad/path' } };
    const res = createRes();
    await adminHandler(req, res);
    expect(res.statusCode).toBe(400);
  });
});

describe('sanitizeVerifiedReceipts', () => {
  it('strips unexpected keys and caps numeric fields', () => {
    const clean = sanitizeVerifiedReceipts({
      2: { receiptNo: 'R1', academicPaid: 9999999, extraEvilKey: 'drop' },
      99: { academicPaid: 1000 },
    });
    expect(clean['99']).toBeUndefined();
    expect(clean['2'].extraEvilKey).toBeUndefined();
    expect(clean['2'].academicPaid).toBe(500000);
  });
});

describe('Defaulter Whitelist access & override', () => {
  it('blocks non-whitelisted defaulter with 403 and allows whitelisted defaulter to submit', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u_def', email: 'def@example.com' });
    mockGetAdminServices.mockReturnValue({
      db: { collection: () => ({ doc: () => ({ create: mockCreate }) }) },
    });
    mockLoadPetitionerByUid.mockResolvedValue({
      id: 'u_def',
      name: 'Defaulter Student',
      department: 'CSE',
      isDefaulter: true,
      collections: {},
    });

    mockFindWhitelistEntry.mockResolvedValueOnce(null);
    const res403 = createRes();
    await submitHandler({ method: 'POST', body: { bankDetails: VALID_BANK } }, res403);
    expect(res403.statusCode).toBe(403);

    mockFindWhitelistEntry.mockResolvedValueOnce({ id: 'u_def', reason: 'Approved' });
    mockCreate.mockResolvedValue({});
    const res200 = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: { bankDetails: VALID_BANK, verifiedReceipts: VALID_RECEIPTS, semesterInputs: VALID_SEMESTER_INPUTS },
      },
      res200
    );
    expect(res200.statusCode).toBe(200);
    expect(res200.body.claim.whitelistedOverride).toBe(true);
  });

  it('rejects non-founder admin on /api/admin/whitelist with 403', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'adm1', email: 'admin@example.com' });
    mockGetAdminServices.mockReturnValue({ db: {} });
    mockLoadPetitionerByUid.mockResolvedValue({ role: 'admin' });
    mockIsFounderUser.mockReturnValue(false);

    const res = createRes();
    await whitelistHandler({ method: 'GET', query: {} }, res);
    expect(res.statusCode).toBe(403);
  });

  it('records receiptBypassOverride and requires reason when bypassed user has missing receipts', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u_bp', email: 'bp@example.com' });
    mockGetAdminServices.mockReturnValue({
      db: { collection: () => ({ doc: () => ({ create: mockCreate }) }) },
    });
    mockLoadPetitionerByUid.mockResolvedValue({
      id: 'u_bp',
      name: 'Bypass User',
      department: 'CSE',
      collections: {},
    });
    mockFindReceiptBypassEntry.mockResolvedValue({ id: 'u_bp', reason: '4th paid twice' });
    mockCreate.mockResolvedValue({});

    const res400 = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: {
          bankDetails: VALID_BANK,
          verifiedReceipts: { 2: { status: 'PAID_REVISED', academicPaid: 72025 } },
          semesterInputs: [{ sem: 5, status: 'PAID_ORIGINAL', actualPaid: 50650 }],
          editReason: '',
        },
      },
      res400
    );
    expect(res400.statusCode).toBe(400);

    const res200 = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: {
          bankDetails: VALID_BANK,
          verifiedReceipts: { 2: { status: 'PAID_REVISED', academicPaid: 72025 } },
          semesterInputs: [{ sem: 5, status: 'PAID_ORIGINAL', actualPaid: 50650 }],
          editReason: '4th sem paid twice, adjusted in 5th sem',
        },
      },
      res200
    );
    expect(res200.statusCode).toBe(200);
    expect(res200.body.claim.receiptBypassOverride).toBe(true);
  });

  it('applies custom fee concession from Firestore on submit', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u_cf', email: 'cf@example.com' });
    mockGetAdminServices.mockReturnValue({
      db: { collection: () => ({ doc: () => ({ create: mockCreate }) }) },
    });
    mockLoadPetitionerByUid.mockResolvedValue({
      id: 'u_cf',
      name: 'Concession Student',
      department: 'CSE',
      collections: {},
    });
    mockFindReceiptBypassEntry.mockResolvedValueOnce({ id: 'u_cf', reason: 'test' });
    mockFindCustomFeeEntry.mockResolvedValueOnce({
      waiverPct: 20,
      fromSem: 2,
      note: '20% Merit Concession',
    });
    mockCreate.mockResolvedValue({});

    const res = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: {
          bankDetails: VALID_BANK,
          verifiedReceipts: {
            2: { status: 'PAID_REVISED', academicPaid: 59925, finePaid: 0, arrearPaid: 0 },
          },
          editReason: 'test',
          semesterInputs: [
            { sem: 2, status: 'PAID_REVISED', actualPaid: 59925, finePaid: 0 },
            { sem: 7, status: 'NOT_PAID', actualPaid: 0, finePaid: 0 },
          ],
        },
      },
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.claim.hasCustomFees).toBe(true);
    expect(res.body.claim.customFeeNote).toBe('20% Merit Concession');
    expect(res.body.claim.originalSeventhSemFee).toBe(40290);
    expect(res.body.claim.grossRefundable).toBe(59925 - 37650);
  });

  it('rejects non-bypassed submit with 400 when required 2nd-6th sem receipts are missing', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u_norec', email: 'norec@example.com' });
    mockGetAdminServices.mockReturnValue({
      db: { collection: () => ({ doc: () => ({ create: mockCreate }) }) },
    });
    mockLoadPetitionerByUid.mockResolvedValue({
      id: 'u_norec',
      name: 'No Receipts Student',
      department: 'CSE',
      collections: {},
    });
    mockFindReceiptBypassEntry.mockResolvedValue(null);

    const res = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: {
          bankDetails: VALID_BANK,
          verifiedReceipts: { 2: { status: 'PAID_REVISED', academicPaid: 72025 } },
          semesterInputs: [{ sem: 3, status: 'PAID_REVISED', actualPaid: 65625 }],
        },
      },
      res
    );
    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Semesters 2 to 6/i);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe('Admin custom-fees, receipt-bypass, whitelist-status, and claim enrichment', () => {
  it('validates and saves custom fee profiles on /api/admin/custom-fees', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'founder1', email: 'founder@example.com' });
    mockLoadPetitionerByUid.mockResolvedValue({ role: 'admin', name: 'Founder' });
    mockIsFounderUser.mockReturnValue(true);

    const mockSet = vi.fn().mockResolvedValue({});
    const mockGetDoc = vi.fn().mockResolvedValue({ exists: false });
    mockGetAdminServices.mockReturnValue({
      db: {
        collection: () => ({
          doc: () => ({ set: mockSet, get: mockGetDoc, delete: vi.fn() }),
        }),
      },
    });

    // Rejects POST with no discount or semOverrides
    const res400 = createRes();
    await customFeesHandler(
      {
        method: 'POST',
        query: {},
        body: { petitioner: { uid: 'u1', name: 'Student One' }, waiverPct: 0, flatDiscount: 0, semOverrides: {} },
      },
      res400
    );
    expect(res400.statusCode).toBe(400);

    // Saves valid POST with waiverPct, fromSem, discountScope, semOverrides
    const res200 = createRes();
    await customFeesHandler(
      {
        method: 'POST',
        query: {},
        body: {
          petitioner: { uid: 'u1', name: 'Student One', email: 's1@example.com' },
          waiverPct: 20,
          fromSem: 3,
          discountScope: 'BOTH',
          semOverrides: { 4: { revised: 55000 } },
          note: '20% Merit',
        },
      },
      res200
    );
    expect(res200.statusCode).toBe(200);
    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        uid: 'u1',
        semOverrides: { 4: { revised: 55000 } },
      })
    );
    expect(res200.body.entry).toMatchObject({
      uid: 'u1',
      waiverPct: 20,
      fromSem: 3,
      discountScope: 'BOTH',
      semOverrides: { 4: { revised: 55000 } },
    });

    // Rejects DELETE with invalid id
    const resDel400 = createRes();
    await customFeesHandler({ method: 'DELETE', query: { id: 'bad/id!' }, body: {} }, resDel400);
    expect(resDel400.statusCode).toBe(400);
  });

  it('validates POST and DELETE on /api/admin/receipt-bypass', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'founder1', email: 'founder@example.com' });
    mockLoadPetitionerByUid.mockResolvedValue({ role: 'admin', name: 'Founder' });
    mockIsFounderUser.mockReturnValue(true);
    mockGetAdminServices.mockReturnValue({
      db: { collection: () => ({ doc: () => ({ set: vi.fn(), get: vi.fn(), delete: vi.fn() }) }) },
    });

    const res400 = createRes();
    await receiptBypassHandler({ method: 'POST', query: {}, body: { petitioners: [] } }, res400);
    expect(res400.statusCode).toBe(400);

    const resDel400 = createRes();
    await receiptBypassHandler({ method: 'DELETE', query: { id: '' }, body: {} }, resDel400);
    expect(resDel400.statusCode).toBe(400);
  });

  it('returns whitelist, receiptBypass, and customFeeProfile from /api/claims/whitelist-status', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u_status', email: 'st@example.com' });
    mockGetAdminServices.mockReturnValue({ db: {} });
    mockLoadPetitionerByUid.mockResolvedValue({ id: 'u_status', name: 'Status Student' });
    mockFindWhitelistEntry.mockResolvedValue({ id: 'u_status', reason: 'Cleared' });
    mockFindReceiptBypassEntry.mockResolvedValue({ id: 'u_status', reason: 'Missing 4th' });
    mockFindCustomFeeEntry.mockResolvedValue({ id: 'u_status', waiverPct: 50, fromSem: 3, discountScope: 'revised' });

    const res = createRes();
    await whitelistStatusHandler({ method: 'GET' }, res);
    expect(res.statusCode).toBe(200);
    expect(res.body.whitelisted).toBe(true);
    expect(res.body.receiptBypass).toBe(true);
    expect(res.body.customFeeProfile).toMatchObject({ waiverPct: 50, fromSem: 3, discountScope: 'revised' });
  });

  it('enrichClaimsWithPetitionerInfo fills missing fields from loadAllPetitioners', async () => {
    mockLoadAllPetitioners.mockResolvedValue([
      {
        id: 'u_enrich',
        uid: 'u_enrich',
        email: 'enriched@example.com',
        phone: '9876543210',
        group: 'BTech 2022',
        caseSerialNumber: 42,
      },
    ]);

    const enriched = await enrichClaimsWithPetitionerInfo({}, [
      { id: 'u_enrich', uid: 'u_enrich', name: 'Student', email: '', phone: '' },
      { id: 'u_full', uid: 'u_full', email: 'already@example.com', phone: '1111111111', petitionGroup: 'G1', caseSerialNumber: 7 },
    ]);

    expect(enriched[0]).toMatchObject({
      email: 'enriched@example.com',
      phone: '9876543210',
      petitionGroup: 'BTech 2022',
      caseSerialNumber: 42,
    });
    expect(enriched[1]).toMatchObject({
      email: 'already@example.com',
      phone: '1111111111',
      petitionGroup: 'G1',
      caseSerialNumber: 7,
    });
  });

  it('preserves TFW baseline when TFW petitioner also has a custom fee entry on submit', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u_tfw_cf', email: 'tfwcf@example.com' });
    mockGetAdminServices.mockReturnValue({
      db: { collection: () => ({ doc: () => ({ create: mockCreate }) }) },
    });
    mockLoadPetitionerByUid.mockResolvedValue({
      id: 'u_tfw_cf',
      name: 'TFW Custom Student',
      department: 'CSE',
      'TFW Status': 'Yes',
      collections: {},
    });
    mockFindReceiptBypassEntry.mockResolvedValueOnce({ id: 'u_tfw_cf', reason: 'test' });
    mockFindCustomFeeEntry.mockResolvedValueOnce({
      waiverPct: 20,
      fromSem: 2,
      note: 'Custom TFW Note',
    });
    mockCreate.mockResolvedValue({});

    const res = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: {
          bankDetails: VALID_BANK,
          verifiedReceipts: { 2: { status: 'PAID_REVISED', academicPaid: 11525, finePaid: 0, arrearPaid: 0 } },
          editReason: 'test',
          semesterInputs: [
            { sem: 2, status: 'PAID_REVISED', actualPaid: 11525, finePaid: 0 },
            { sem: 7, status: 'NOT_PAID', actualPaid: 0, finePaid: 0 },
          ],
        },
      },
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.claim.isTfw).toBe(true);
    expect(res.body.claim.breakdown[0].originalFee).toBe(2450);
    expect(res.body.claim.grossRefundable).toBe(11525 - 2450);
  });

  it('allows submit without bankDetails when netCashRefundDue === 0 and stores bankDetails: null', async () => {
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u_nobank', email: 'nobank@example.com' });
    mockGetAdminServices.mockReturnValue({
      db: { collection: () => ({ doc: () => ({ create: mockCreate }) }) },
    });
    mockLoadPetitionerByUid.mockResolvedValue({
      id: 'u_nobank',
      name: 'Original Payer',
      department: 'CSE',
      collections: {},
    });
    mockFindReceiptBypassEntry.mockResolvedValueOnce(null);
    mockFindCustomFeeEntry.mockResolvedValueOnce(null);
    mockCreate.mockResolvedValue({});

    const res = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: {
          verifiedReceipts: {
            2: { status: 'PAID_ORIGINAL', academicPaid: 46450, finePaid: 0, arrearPaid: 0 },
            3: { status: 'PAID_ORIGINAL', academicPaid: 47550, finePaid: 0, arrearPaid: 0 },
            4: { status: 'PAID_ORIGINAL', academicPaid: 47550, finePaid: 0, arrearPaid: 0 },
            5: { status: 'PAID_ORIGINAL', academicPaid: 50650, finePaid: 0, arrearPaid: 0 },
            6: { status: 'PAID_ORIGINAL', academicPaid: 48650, finePaid: 0, arrearPaid: 0 },
          },
          semesterInputs: [
            { sem: 2, status: 'PAID_ORIGINAL', actualPaid: 46450, finePaid: 0 },
            { sem: 3, status: 'PAID_ORIGINAL', actualPaid: 47550, finePaid: 0 },
            { sem: 4, status: 'PAID_ORIGINAL', actualPaid: 47550, finePaid: 0 },
            { sem: 5, status: 'PAID_ORIGINAL', actualPaid: 50650, finePaid: 0 },
            { sem: 6, status: 'PAID_ORIGINAL', actualPaid: 48650, finePaid: 0 },
            { sem: 7, status: 'NOT_PAID', actualPaid: 0, finePaid: 0 },
          ],
        },
      },
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.claim.netCashRefundDue).toBe(0);
    expect(res.body.claim.remainingSeventhSemPayable).toBe(49750);
    expect(res.body.claim.bankDetails).toBeNull();
  });
});

describe('Unlock for edit, auto re-lock, and Sem 7/8 updates', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockVerifyBearerToken.mockResolvedValue({ uid: 'u1', email: 'u1@example.com' });
    mockLoadPetitionerByUid.mockResolvedValue({
      name: 'Test Student',
      department: 'CSE',
      collections: {},
    });
    mockFindWhitelistEntry.mockResolvedValue(null);
    mockFindReceiptBypassEntry.mockResolvedValue(null);
    mockFindCustomFeeEntry.mockResolvedValue(null);
  });

  it('allows full edit when unlockedForEdit=true and automatically re-locks on resubmit', async () => {
    const mockSet = vi.fn().mockResolvedValue({});
    const mockGet = vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({
        uid: 'u1',
        unlockedForEdit: true,
        submittedAt: '2026-12-01T00:00:00.000Z',
        verifiedReceipts: VALID_RECEIPTS,
        breakdown: VALID_SEMESTER_INPUTS,
        bankDetails: VALID_BANK,
      }),
    });
    mockGetAdminServices.mockReturnValue({
      db: {
        collection: () => ({
          doc: () => ({ get: mockGet, set: mockSet, create: mockCreate }),
        }),
      },
    });

    const res = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: {
          bankDetails: VALID_BANK,
          verifiedReceipts: VALID_RECEIPTS,
          semesterInputs: VALID_SEMESTER_INPUTS,
        },
      },
      res
    );

    expect(res.statusCode).toBe(200);
    expect(mockSet).toHaveBeenCalledTimes(1);
    expect(res.body.claim.unlockedForEdit).toBe(false);
    expect(res.body.claim.submittedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('allows Sem 7/8 receipt update on a locked claim while preserving Sem 2–6', async () => {
    const mockSet = vi.fn().mockResolvedValue({});
    const mockGet = vi.fn().mockResolvedValue({
      exists: true,
      data: () => ({
        uid: 'u1',
        unlockedForEdit: false,
        submittedAt: '2026-12-01T00:00:00.000Z',
        verifiedReceipts: VALID_RECEIPTS,
        breakdown: VALID_SEMESTER_INPUTS,
        bankDetails: VALID_BANK,
      }),
    });
    mockGetAdminServices.mockReturnValue({
      db: {
        collection: () => ({
          doc: () => ({ get: mockGet, set: mockSet, create: mockCreate }),
        }),
      },
    });

    const res = createRes();
    await submitHandler(
      {
        method: 'POST',
        body: {
          mode: 'update_sem_7_8',
          verifiedReceipts: {
            ...VALID_RECEIPTS,
            7: { receiptNo: 'R-7', status: 'PAID_ORIGINAL', academicPaid: 49750, finePaid: 0, arrearPaid: 0 },
          },
          semesterInputs: [
            { sem: 2, status: 'PAID_ORIGINAL', actualPaid: 0, finePaid: 0 }, // tampered sem 2 should be ignored
            { sem: 7, status: 'PAID_ORIGINAL', actualPaid: 49750, finePaid: 0, arrearPaid: 0 },
            { sem: 8, status: 'NOT_PAID', actualPaid: 0, finePaid: 0, arrearPaid: 0 },
          ],
        },
      },
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.body.claim.unlockedForEdit).toBe(false);
    const sem2 = res.body.claim.breakdown.find((b) => b.sem === 2);
    const sem7 = res.body.claim.breakdown.find((b) => b.sem === 7);
    expect(sem2.actualPaid).toBe(72025);
    expect(sem7.actualPaid).toBe(49750);
  });

  it('PATCH /api/admin/claims unlocks a single user and unlocks all users', async () => {
    mockIsAdminUser.mockReturnValue(true);
    const mockUpdate = vi.fn().mockResolvedValue({});
    const mockBatchUpdate = vi.fn();
    const mockBatchCommit = vi.fn().mockResolvedValue({});
    mockGetAdminServices.mockReturnValue({
      db: {
        batch: () => ({ update: mockBatchUpdate, commit: mockBatchCommit }),
        collection: () => ({
          get: async () => ({ docs: [{ ref: 'ref1' }, { ref: 'ref2' }] }),
          doc: () => ({
            get: async () => ({ exists: true }),
            update: mockUpdate,
          }),
        }),
      },
    });

    const resSingle = createRes();
    await adminHandler({ method: 'PATCH', body: { action: 'unlock', uid: 'u1' } }, resSingle);
    expect(resSingle.statusCode).toBe(200);
    expect(resSingle.body.unlockedForEdit).toBe(true);
    expect(mockUpdate).toHaveBeenCalledTimes(1);

    const resAll = createRes();
    await adminHandler({ method: 'PATCH', body: { action: 'unlock_all' } }, resAll);
    expect(resAll.statusCode).toBe(200);
    expect(resAll.body.count).toBe(2);
    expect(resAll.body.unlockedForEdit).toBe(true);
    expect(mockBatchUpdate).toHaveBeenCalledTimes(2);
    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
  });
});
