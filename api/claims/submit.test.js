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
}));

import submitHandler, { sanitizeVerifiedReceipts, validateBankDetails } from './submit.js';
import adminHandler from '../admin/claims.js';
import whitelistHandler from '../admin/whitelist.js';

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
          2: { status: 'PAID_REVISED', academicPaid: 72025, finePaid: 0, arrearPaid: 0 },
        },
        semesterInputs: [
          { sem: 2, status: 'PAID_REVISED', actualPaid: 80000, finePaid: 0, arrearPaid: 0 },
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
          6: { status: 'PAID_REVISED', academicPaid: 74025, finePaid: 0, arrearPaid: 0 },
        },
        semesterInputs: [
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
        semesterInputs: [],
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
    await submitHandler({ method: 'POST', body: { bankDetails: VALID_BANK, semesterInputs: [] } }, res200);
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
    mockFindReceiptBypassEntry.mockResolvedValueOnce(null);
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
          verifiedReceipts: { 2: { status: 'PAID_REVISED', academicPaid: 59925 } },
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
});
