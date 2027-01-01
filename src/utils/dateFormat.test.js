import { describe, expect, it } from 'vitest';
import { formatDateDdMmYyyy } from './dateFormat.js';

describe('formatDateDdMmYyyy', () => {
  it('converts Excel serial numbers (number and string) to DD-MM-YYYY', () => {
    expect(formatDateDdMmYyyy(37579)).toBe('19-11-2002');
    expect(formatDateDdMmYyyy('37579')).toBe('19-11-2002');
    expect(formatDateDdMmYyyy('37579.0')).toBe('19-11-2002');
    expect(formatDateDdMmYyyy(45048)).toBe('02-05-2023');
  });

  it('normalizes ISO and slash/dot dates to DD-MM-YYYY', () => {
    expect(formatDateDdMmYyyy('2004-05-14')).toBe('14-05-2004');
    expect(formatDateDdMmYyyy('2004-05-14T00:00:00.000Z')).toBe('14-05-2004');
    expect(formatDateDdMmYyyy('2/5/2023')).toBe('02-05-2023');
    expect(formatDateDdMmYyyy('02.05.2023')).toBe('02-05-2023');
    expect(formatDateDdMmYyyy('02-05-2023')).toBe('02-05-2023');
    expect(formatDateDdMmYyyy('11/19/2002')).toBe('19-11-2002');
  });

  it('normalizes 2-digit year and textual dates', () => {
    expect(formatDateDdMmYyyy('19-11-02')).toBe('19-11-2002');
    expect(formatDateDdMmYyyy('19 Nov 2002')).toBe('19-11-2002');
  });

  it('handles Firestore Timestamp-like objects and Date instances', () => {
    expect(formatDateDdMmYyyy(new Date('2002-11-19T00:00:00Z'))).toBe('19-11-2002');
    expect(formatDateDdMmYyyy({ seconds: 1037664000, nanoseconds: 0 })).toBe('19-11-2002');
    expect(formatDateDdMmYyyy({ toDate: () => new Date('2002-11-19T00:00:00Z') })).toBe('19-11-2002');
  });

  it('returns empty string for empty or dash values', () => {
    expect(formatDateDdMmYyyy('')).toBe('');
    expect(formatDateDdMmYyyy(null)).toBe('');
    expect(formatDateDdMmYyyy(undefined)).toBe('');
    expect(formatDateDdMmYyyy('-')).toBe('');
  });
});
