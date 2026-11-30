import { PAYMENT_STATUS, STREAM_GROUPS } from '../constants/feeTables.js';

/**
 * Reconstructs visual lines from pdfjs-dist text items using Y/X coordinates.
 */
export function groupPdfItemsIntoLines(items = []) {
  const rows = [];
  for (const item of items) {
    const str = (item.str || '').trim();
    if (!str) continue;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;

    let row = rows.find((r) => Math.abs(r.y - y) < 3);
    if (!row) {
      row = { y, items: [] };
      rows.push(row);
    }
    row.items.push({ x, str });
  }

  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) =>
    r.items
      .sort((a, b) => a.x - b.x)
      .map((i) => i.str)
      .join(' ')
  );
}

/**
 * Extracts all text lines from a browser File/Blob PDF using pdfjs-dist.
 */
export async function extractLinesFromPdfFile(file) {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const allLines = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    allLines.push(...groupPdfItemsIntoLines(content.items));
  }
  return allLines;
}

const parseAmount = (str) => Number(String(str || '0').replace(/,/g, ''));

/**
 * Parses a BCREC Money Receipt (from lines or raw text) into structured semester & fee components.
 * Separates Academic Fees, Hostel Charges (excluded), and Late Fines (100% refundable).
 */
export function parseBcrecReceipt(input, branchGroup = 'GROUP_A') {
  const lines = Array.isArray(input) ? input : String(input || '').split(/\r?\n/);
  const fullText = lines.join('\n');

  if (!/MONEY RECEIPT/i.test(fullText) || !/B\.?\s*C\.?\s*ROY/i.test(fullText)) {
    throw new Error('Not a valid Dr. B.C. Roy Engineering College Money Receipt.');
  }

  const receiptNoMatch = fullText.match(/Receipt\s*No\s+([A-Z0-9-]+)/i);
  const rollMatch = fullText.match(/Roll\s*Number\s+(\d+)/i);
  const uniRollMatch = fullText.match(/University\s*Roll\s+(\d+)/i);
  const semMatch = fullText.match(/Semester\s+(\d+)(?:st|nd|rd|th)?\s*Semester/i);

  if (!semMatch) {
    throw new Error('Could not detect Semester number on this receipt.');
  }

  const sem = Number(semMatch[1]);
  if (sem < 2 || sem > 7) {
    throw new Error(
      `Semester ${sem} is outside the 2nd–7th Semester refund scope.`
    );
  }

  // Parse PARTICULARS table lines until "Total"
  let inParticulars = false;
  let academicPaid = 0;
  let hostelExcluded = 0;
  let finePaid = 0;
  let receiptTotal = 0;
  const items = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^PARTICULARS\b/i.test(line)) {
      inParticulars = true;
      continue;
    }
    if (!inParticulars) continue;

    const totalMatch = line.match(/^Total\s+([\d,]+\.\d{2})/i);
    if (totalMatch) {
      receiptTotal = parseAmount(totalMatch[1]);
      break;
    }

    // Match: "<DESCRIPTION> <AMOUNT> <SEMESTER/ONE TIME>"
    const itemMatch = line.match(/^([A-Z0-9 .&/()-]+?)\s+([\d,]+\.\d{2})\b/i);
    if (!itemMatch) continue;

    const label = itemMatch[1].trim().toUpperCase();
    const amount = parseAmount(itemMatch[2]);

    if (label.includes('HOSTEL')) {
      hostelExcluded += amount;
      items.push({ label, amount, category: 'HOSTEL_EXCLUDED' });
    } else if (label.includes('FINE')) {
      finePaid += amount;
      items.push({ label, amount, category: 'FINE' });
    } else {
      academicPaid += amount;
      items.push({ label, amount, category: 'ACADEMIC' });
    }
  }

  if (academicPaid === 0 && finePaid === 0 && hostelExcluded === 0) {
    throw new Error('Could not find fee particulars on this receipt.');
  }

  const master = STREAM_GROUPS[branchGroup]?.fees?.[sem];
  const status =
    master && academicPaid <= master.original
      ? PAYMENT_STATUS.PAID_ORIGINAL
      : PAYMENT_STATUS.PAID_REVISED;

  return {
    receiptNo: receiptNoMatch?.[1] || '',
    collegeRoll: rollMatch?.[1] || '',
    universityRoll: uniRollMatch?.[1] || '',
    sem,
    academicPaid: Math.round(academicPaid),
    hostelExcluded: Math.round(hostelExcluded),
    finePaid: Math.round(finePaid),
    receiptTotal: Math.round(receiptTotal || academicPaid + hostelExcluded + finePaid),
    status,
    items,
  };
}
