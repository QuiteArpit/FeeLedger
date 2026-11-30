import { describe, it, expect, vi } from 'vitest';

vi.mock('../firebase.js', () => ({ auth: {}, db: {} }));

import { evaluatePetitionerEligibility, resolveAdminRole } from './vakalatnamaService.js';

describe('evaluatePetitionerEligibility', () => {
  it('unlocks when all phases are cleared and netDue is 0', () => {
    const res = evaluatePetitionerEligibility({
      collections: {
        Phase_1: {
          summary: { totalRequired: 1000 },
          installments: [{ amountPaid: 1000, status: 'success' }],
        },
        Phase_2: {
          summary: { totalRequired: 500 },
          installments: [{ amountPaid: 500, status: 'success' }],
        },
      },
    });
    expect(res.eligible).toBe(true);
    expect(res.netDue).toBe(0);
    expect(res.phases).toHaveLength(2);
    expect(res.phases.every((p) => p.cleared)).toBe(true);
  });

  it('locks when a phase has pending dues or rejected installments', () => {
    const res = evaluatePetitionerEligibility({
      collections: {
        Phase_1: {
          summary: { totalRequired: 1000 },
          installments: [{ amountPaid: 1000, status: 'rejected' }],
        },
      },
    });
    expect(res.eligible).toBe(false);
    expect(res.netDue).toBe(1000);
    expect(res.phases[0].cleared).toBe(false);
  });

  it('locks when isDefaulter flag is true or imposed fineHistory is unpaid', () => {
    const res = evaluatePetitionerEligibility({
      isDefaulter: false,
      collections: {
        Phase_1: {
          summary: { totalRequired: 500 },
          installments: [{ amountPaid: 500, status: 'success' }],
        },
      },
      fineHistory: [{ type: 'imposed', amount: 200 }],
    });
    expect(res.eligible).toBe(false);
    expect(res.netDue).toBe(200);
  });
  it('sorts phases in natural ascending sequence regardless of Firestore key order', () => {
    const res = evaluatePetitionerEligibility({
      collections: {
        Phase_3: { summary: { totalRequired: 100 }, installments: [{ amountPaid: 100, status: 'success' }] },
        Phase_10: { summary: { totalRequired: 100 }, installments: [{ amountPaid: 100, status: 'success' }] },
        Phase_1: { summary: { totalRequired: 100 }, installments: [{ amountPaid: 100, status: 'success' }] },
        Phase_2: { summary: { totalRequired: 100 }, installments: [{ amountPaid: 100, status: 'success' }] },
      },
    });
    expect(res.phases.map((p) => p.id)).toEqual(['Phase_1', 'Phase_2', 'Phase_3', 'Phase_10']);
  });
});

describe('resolveAdminRole', () => {
  it('identifies founder and admin roles accurately', () => {
    expect(resolveAdminRole({ email: 'core0legalteam@gmail.com' })).toBe('founder');
    expect(resolveAdminRole({ role: 'Core 0 Admin' })).toBe('admin');
    expect(resolveAdminRole({ role: 'student' })).toBe('student');
  });
});
