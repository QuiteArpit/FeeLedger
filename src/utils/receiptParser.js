import { PAYMENT_STATUS, getSemesterFees } from '../constants/feeTables.js';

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
  const isPdf = file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');
  if (!isPdf) {
    throw new Error('Only downloaded PDF (.pdf) receipts are allowed.');
  }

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

  if (allLines.length === 0) {
    throw new Error(
      'This PDF has no selectable text (scanned/image PDFs are not allowed). Please upload the original PDF downloaded from the BCREC portal.'
    );
  }
  return allLines;
}

const parseAmount = (str) => Number(String(str || '0').replace(/,/g, ''));

function getMasterForSem(branchGroup, sem, isTfw = false) {
  const fees = getSemesterFees(branchGroup, isTfw);
  // 8th sem (out-of-scope) mirrors 7th sem revised/original for splitting combined receipts
  return fees[sem] || fees[7];
}

/**
 * Splits a combined academic total across startSem..endSem using master fee tables,
 * then returns only the in-scope (2nd-7th) semester allocations.
 */
function allocateAcrossSemesters(startSem, endSem, academicPaid, finePaid, arrearPaid, branchGroup, isTfw = false) {
  const allSems = [];
  for (let s = startSem; s <= endSem; s++) allSems.push(s);

  const inScopeSems = allSems.filter((s) => s >= 2 && s <= 8);
  if (inScopeSems.length === 0) {
    throw new Error(
      startSem === endSem
        ? `Semester ${startSem} is outside the 2nd–8th Semester refund scope.`
        : `Semesters ${startSem} to ${endSem} are outside the 2nd–8th Semester refund scope.`
    );
  }

  const totalRevised = allSems.reduce((sum, s) => sum + getMasterForSem(branchGroup, s, isTfw).revised, 0);
  const totalOriginal = allSems.reduce((sum, s) => sum + getMasterForSem(branchGroup, s, isTfw).original, 0);

  let perSemPaid = new Map();

  if (Math.abs(academicPaid - totalRevised) <= 10) {
    for (const s of allSems) perSemPaid.set(s, getMasterForSem(branchGroup, s, isTfw).revised);
  } else if (Math.abs(academicPaid - totalOriginal) <= 10) {
    for (const s of allSems) perSemPaid.set(s, getMasterForSem(branchGroup, s, isTfw).original);
  } else {
    // Proportional allocation weighted by each semester's revised fee
    let remaining = academicPaid;
    allSems.forEach((s, idx) => {
      if (idx === allSems.length - 1) {
        perSemPaid.set(s, Math.max(0, Math.round(remaining)));
      } else {
        const share = Math.round((academicPaid * getMasterForSem(branchGroup, s, isTfw).revised) / totalRevised);
        perSemPaid.set(s, share);
        remaining -= share;
      }
    });
  }

  return inScopeSems.map((sem, idx) => {
    const master = getMasterForSem(branchGroup, sem, isTfw);
    const paid = perSemPaid.get(sem) || 0;
    const status = paid <= master.original ? PAYMENT_STATUS.PAID_ORIGINAL : PAYMENT_STATUS.PAID_REVISED;
    return {
      sem,
      status,
      academicPaid: paid,
      finePaid: idx === 0 ? finePaid : 0,
      arrearPaid: idx === 0 ? arrearPaid : 0,
    };
  });
}

/**
 * Parses a BCREC Money Receipt (single semester or combined "X to Y" semesters).
 * Separates Academic Fees, Hostel Charges (excluded), and Late Fines (100% refundable).
 */
export function parseBcrecReceipt(input, branchGroup = 'GROUP_A', options = {}) {
  const lines = Array.isArray(input) ? input : String(input || '').split(/\r?\n/);
  const fullText = lines.join('\n');

  if (!/MONEY RECEIPT/i.test(fullText) || !/B\.?\s*C\.?\s*ROY/i.test(fullText)) {
    throw new Error('Not a valid Dr. B.C. Roy Engineering College Money Receipt.');
  }

  const receiptNoMatch = fullText.match(/Receipt\s*No\s+([A-Z0-9-]+)/i);
  const rollMatch = fullText.match(/Roll\s*Number\s+(\d+)/i);
  const uniRollMatch = fullText.match(/University\s*Roll\s+(\d+)/i);

  const rangeMatch = fullText.match(/Semester\s+(\d+)\s*(?:st|nd|rd|th)?\s*to\s*(\d+)\s*(?:st|nd|rd|th)?/i);
  const singleMatch = fullText.match(/Semester\s+(\d+)(?:st|nd|rd|th)?\s*Semester/i);

  if (!rangeMatch && !singleMatch) {
    throw new Error('Could not detect Semester number on this receipt.');
  }

  const startSem = rangeMatch ? Number(rangeMatch[1]) : Number(singleMatch[1]);
  const endSem = rangeMatch ? Number(rangeMatch[2]) : startSem;

  if (endSem < startSem) {
    throw new Error(`Invalid semester range (${startSem} to ${endSem}) on receipt.`);
  }

  let inParticulars = false;
  let academicPaid = 0;
  let hostelExcluded = 0;
  let finePaid = 0;
  let arrearPaid = 0;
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
    } else if (label.includes('ARREAR')) {
      arrearPaid += amount;
      items.push({ label, amount, category: 'ARREAR' });
    } else {
      academicPaid += amount;
      items.push({ label, amount, category: 'ACADEMIC' });
    }
  }

  if (academicPaid === 0 && finePaid === 0 && arrearPaid === 0 && hostelExcluded === 0) {
    throw new Error('Could not find fee particulars on this receipt.');
  }

  const roundedAcademic = Math.round(academicPaid);
  const roundedFine = Math.round(finePaid);
  const roundedArrear = Math.round(arrearPaid);
  const hasTuition = items.some((it) => it.category === 'ACADEMIC' && /TUITION/i.test(it.label));
  const isTfw =
    typeof options.isTfw === 'boolean'
      ? options.isTfw
      : roundedAcademic > 0 && !hasTuition;

  const allocations = allocateAcrossSemesters(
    startSem,
    endSem,
    roundedAcademic,
    roundedFine,
    roundedArrear,
    branchGroup,
    isTfw
  );

  return {
    receiptNo: receiptNoMatch?.[1] || '',
    collegeRoll: rollMatch?.[1] || '',
    universityRoll: uniRollMatch?.[1] || '',
    startSem,
    endSem,
    isCombined: endSem > startSem,
    isTfw,
    sem: allocations[0].sem,
    academicPaid: allocations[0].academicPaid,
    finePaid: roundedFine,
    arrearPaid: roundedArrear,
    totalAcademicOnReceipt: roundedAcademic,
    hostelExcluded: Math.round(hostelExcluded),
    receiptTotal: Math.round(receiptTotal || academicPaid + arrearPaid + hostelExcluded + finePaid),
    status: allocations[0].status,
    allocations,
    items,
  };
}
