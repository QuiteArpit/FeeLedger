const pad2 = (n) => String(n).padStart(2, '0');

function formatValidParts(day, month, year) {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (
    !Number.isInteger(d) ||
    !Number.isInteger(m) ||
    !Number.isInteger(y) ||
    d < 1 ||
    d > 31 ||
    m < 1 ||
    m > 12 ||
    y < 1900 ||
    y > 2150
  ) {
    return '';
  }
  return `${pad2(d)}-${pad2(m)}-${y}`;
}

function formatDateObjInIst(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const day = parts.find((p) => p.type === 'day')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const year = parts.find((p) => p.type === 'year')?.value;
  return day && month && year ? `${day}-${month}-${year}` : '';
}

function excelSerialToDdMmYyyy(serial) {
  const wholeDays = Math.floor(serial);
  if (wholeDays < 1 || wholeDays > 100000) return '';
  // Excel treats 1900 as a leap year (serial 60 = non-existent 1900-02-29).
  // For serial >= 61, 1899-12-30 + wholeDays days in UTC matches Excel's calendar date.
  const baseMs = Date.UTC(1899, 11, 30);
  const offsetDays = wholeDays < 60 ? wholeDays + 1 : wholeDays;
  const dt = new Date(baseMs + offsetDays * 86400000);
  return formatValidParts(dt.getUTCDate(), dt.getUTCMonth() + 1, dt.getUTCFullYear());
}

/**
 * Normalizes a date value (Excel serial number, ISO string, DD/MM/YYYY, Firestore Timestamp, Date, etc.)
 * into DD-MM-YYYY format. Returns '' for empty values, or the trimmed original string if unparseable.
 */
export function formatDateDdMmYyyy(value) {
  if (value === null || value === undefined || value === '') return '';

  // Firestore Timestamp or Date object
  if (typeof value === 'object') {
    if (value instanceof Date) {
      return formatDateObjInIst(value);
    }
    if (typeof value.toDate === 'function') {
      return formatDateObjInIst(value.toDate());
    }
    const secs = value.seconds ?? value._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return formatDateObjInIst(new Date(secs * 1000));
    }
    return '';
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '';
    // Excel serial dates (e.g. 37579 -> 19-11-2002)
    if (value >= 10000 && value <= 80000) {
      return excelSerialToDdMmYyyy(value) || String(value);
    }
    // Unix timestamp in ms
    if (value > 1e11) {
      return formatDateObjInIst(new Date(value)) || String(value);
    }
    return String(value);
  }

  const trimmed = String(value).trim();
  if (!trimmed || trimmed === '-') return trimmed === '-' ? '' : '';

  // Purely numeric string: Excel serial number (e.g. "37579", "37579.0")
  if (/^\d{4,6}(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (num >= 10000 && num <= 80000) {
      return excelSerialToDdMmYyyy(num) || trimmed;
    }
  }

  // YYYY-MM-DD or YYYY/MM/DD or YYYY.MM.DD (with optional ISO time)
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const formatted = formatValidParts(isoMatch[3], isoMatch[2], isoMatch[1]);
    if (formatted) return formatted;
  }

  // DD-MM-YYYY, DD/MM/YYYY, DD.MM.YYYY (or MM/DD/YYYY when second part > 12)
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const p1 = Number(dmyMatch[1]);
    const p2 = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const [day, month] = p2 > 12 && p1 <= 12 ? [p2, p1] : [p1, p2];
    const formatted = formatValidParts(day, month, year);
    if (formatted) return formatted;
  }

  // DD-MM-YY or DD/MM/YY
  const shortYearMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/);
  if (shortYearMatch) {
    const p1 = Number(shortYearMatch[1]);
    const p2 = Number(shortYearMatch[2]);
    const yy = Number(shortYearMatch[3]);
    const fullYear = yy > 30 ? 1900 + yy : 2000 + yy;
    const [day, month] = p2 > 12 && p1 <= 12 ? [p2, p1] : [p1, p2];
    const formatted = formatValidParts(day, month, fullYear);
    if (formatted) return formatted;
  }

  // Textual date like "19 Nov 2002" or "Nov 19, 2002"
  if (/[a-zA-Z]/.test(trimmed)) {
    const parsed = new Date(trimmed);
    const formatted = formatDateObjInIst(parsed);
    if (formatted) return formatted;
  }

  return trimmed;
}
