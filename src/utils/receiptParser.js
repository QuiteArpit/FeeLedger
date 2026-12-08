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

let patchedWorkerBlobUrl = null;

function applyPdfJsCompatPolyfills() {
  let applied = false;

  if (typeof Promise !== 'undefined' && typeof Promise.withResolvers !== 'function') {
    applied = true;
    Object.defineProperty(Promise, 'withResolvers', {
      configurable: true,
      writable: true,
      value: function () {
        let resolve;
        let reject;
        const promise = new Promise((res, rej) => {
          resolve = res;
          reject = rej;
        });
        return { promise, resolve, reject };
      },
    });
  }

  if (typeof Map !== 'undefined') {
    if (typeof Map.prototype.getOrInsert !== 'function') {
      applied = true;
      Object.defineProperty(Map.prototype, 'getOrInsert', {
        configurable: true,
        writable: true,
        value: function (key, defaultValue) {
          if (this.has(key)) return this.get(key);
          this.set(key, defaultValue);
          return defaultValue;
        },
      });
    }
    if (typeof Map.prototype.getOrInsertComputed !== 'function') {
      applied = true;
      Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
        configurable: true,
        writable: true,
        value: function (key, callbackfn) {
          if (this.has(key)) return this.get(key);
          const val = callbackfn(key);
          this.set(key, val);
          return val;
        },
      });
    }
  }

  if (typeof Array !== 'undefined' && typeof Array.prototype.findLast !== 'function') {
    applied = true;
    Object.defineProperty(Array.prototype, 'findLast', {
      configurable: true,
      writable: true,
      value: function (predicate, thisArg) {
        for (let i = this.length - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) return this[i];
        }
        return undefined;
      },
    });
  }

  if (typeof Uint8Array !== 'undefined') {
    if (typeof Uint8Array.prototype.toHex !== 'function') {
      applied = true;
      Object.defineProperty(Uint8Array.prototype, 'toHex', {
        configurable: true,
        writable: true,
        value: function () {
          let out = '';
          for (let i = 0; i < this.length; i++) {
            out += this[i].toString(16).padStart(2, '0');
          }
          return out;
        },
      });
    }
    if (typeof Uint8Array.fromBase64 !== 'function') {
      applied = true;
      Object.defineProperty(Uint8Array, 'fromBase64', {
        configurable: true,
        writable: true,
        value: function (b64) {
          const bin = atob(String(b64).replace(/\s+/g, ''));
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return bytes;
        },
      });
    }
  }

  return applied;
}

/**
 * Extracts all text lines from a browser File/Blob PDF using pdfjs-dist.
 */
export async function extractLinesFromPdfFile(file) {
  const isPdf = file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');
  if (!isPdf) {
    throw new Error('Only downloaded PDF (.pdf) receipts are allowed.');
  }

  const needsPolyfill = applyPdfJsCompatPolyfills();
  const pdfjsLib = await import('pdfjs-dist');
  const rawWorkerUrl = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  if (needsPolyfill && typeof Blob !== 'undefined' && typeof URL?.createObjectURL === 'function') {
    if (!patchedWorkerBlobUrl) {
      const shim = `(${applyPdfJsCompatPolyfills.toString()})();\nawait import(${JSON.stringify(rawWorkerUrl)});\n`;
      patchedWorkerBlobUrl = URL.createObjectURL(
        new Blob([shim], { type: 'application/javascript' })
      );
    }
    pdfjsLib.GlobalWorkerOptions.workerSrc = patchedWorkerBlobUrl;
  } else {
    pdfjsLib.GlobalWorkerOptions.workerSrc = rawWorkerUrl;
  }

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

function getMasterForSem(branchGroup, sem, isTfw = false, customFees = null) {
  const fees = getSemesterFees(branchGroup, isTfw, customFees);
  // 8th sem (out-of-scope) mirrors 7th sem revised/original for splitting combined receipts
  return fees[sem] || fees[7];
}

/**
 * Splits a combined academic total across startSem..endSem using master fee tables,
 * then returns only the in-scope (2nd-7th) semester allocations.
 */
function allocateAcrossSemesters(
  startSem,
  endSem,
  academicPaid,
  finePaid,
  arrearPaid,
  branchGroup,
  isTfw = false,
  customFees = null
) {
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

  const totalRevised = allSems.reduce(
    (sum, s) => sum + getMasterForSem(branchGroup, s, isTfw, customFees).revised,
    0
  );
  const totalOriginal = allSems.reduce(
    (sum, s) => sum + getMasterForSem(branchGroup, s, isTfw, customFees).original,
    0
  );

  let perSemPaid = new Map();

  if (Math.abs(academicPaid - totalRevised) <= 10) {
    for (const s of allSems) perSemPaid.set(s, getMasterForSem(branchGroup, s, isTfw, customFees).revised);
  } else if (Math.abs(academicPaid - totalOriginal) <= 10) {
    for (const s of allSems) perSemPaid.set(s, getMasterForSem(branchGroup, s, isTfw, customFees).original);
  } else {
    // Proportional allocation weighted by each semester's revised fee
    let remaining = academicPaid;
    allSems.forEach((s, idx) => {
      if (idx === allSems.length - 1) {
        perSemPaid.set(s, Math.max(0, Math.round(remaining)));
      } else {
        const share =
          totalRevised > 0
            ? Math.round(
                (academicPaid * getMasterForSem(branchGroup, s, isTfw, customFees).revised) / totalRevised
              )
            : Math.round(academicPaid / allSems.length);
        perSemPaid.set(s, share);
        remaining -= share;
      }
    });
  }

  return inScopeSems.map((sem, idx) => {
    const master = getMasterForSem(branchGroup, sem, isTfw, customFees);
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

const RECEIPT_HEADER_RE = /\b(?:MONEY\s+RECEIPT|ADJUSTMENT\s+DOCUMENT)\b/i;

function parseSingleReceiptChunk(lines, branchGroup = 'GROUP_A', options = {}) {
  const fullText = lines.join('\n');

  if (!RECEIPT_HEADER_RE.test(fullText) || !/B\.?\s*C\.?\s*ROY/i.test(fullText)) {
    throw new Error('Not a valid Dr. B.C. Roy Engineering College Money Receipt.');
  }

  const receiptNoMatch = fullText.match(/Receipt\s*No\s+([A-Z0-9-]+)/i);
  const rollMatch = fullText.match(/Roll\s*Number\s+(\d+)/i);
  const uniRollMatch = fullText.match(/University\s*Roll\s+(\d+)/i);

  const rangeMatch = fullText.match(/Semester\s+(\d+)\s*(?:st|nd|rd|th)?\s*to\s*(\d+)\s*(?:st|nd|rd|th)?/i);
  const singleMatch = fullText.match(/Semester\s+(\d+)(?:st|nd|rd|th)?(?:\s*Semester)?\b/i);

  if (!rangeMatch && !singleMatch) {
    throw new Error('Could not detect Semester number on this receipt.');
  }

  const startSem = rangeMatch ? Number(rangeMatch[1]) : Number(singleMatch[1]);
  const endSem = rangeMatch ? Number(rangeMatch[2]) : startSem;

  if (endSem < startSem) {
    throw new Error(`Invalid semester range (${startSem} to ${endSem}) on receipt.`);
  }

  let inParticulars = false;
  let isSemAmountFormat = false;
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
      isSemAmountFormat = /^PARTICULARS\s+SEM\s+AMOUNT\b/i.test(line);
      continue;
    }
    if (!inParticulars) continue;

    const totalMatch = line.match(/^Total\s+([\d,]+\.\d{2})/i);
    if (totalMatch) {
      receiptTotal = parseAmount(totalMatch[1]);
      break;
    }

    const itemMatch = isSemAmountFormat
      ? line.match(/^([A-Z0-9 .&/()-]+?)\s+\d{1,2}\s+([\d,]+\.\d{2})\b/i) ||
        line.match(/^([A-Z0-9 .&/()-]+?)\s+([\d,]+\.\d{2})\b/i)
      : line.match(/^([A-Z0-9 .&/()-]+?)\s+([\d,]+\.\d{2})\b/i);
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
    isTfw,
    options.customFees || null
  );

  return {
    receiptNo: receiptNoMatch?.[1] || '',
    collegeRoll: rollMatch?.[1] || '',
    universityRoll: uniRollMatch?.[1] || '',
    startSem,
    endSem,
    isCombined: endSem > startSem,
    hasTuition,
    isTfw,
    academicPaid: roundedAcademic,
    finePaid: roundedFine,
    arrearPaid: roundedArrear,
    hostelExcluded: Math.round(hostelExcluded),
    receiptTotal: Math.round(receiptTotal || academicPaid + arrearPaid + hostelExcluded + finePaid),
    allocations,
    items,
  };
}

/**
 * Parses a BCREC Money Receipt PDF (single-page or multi-page/multi-receipt).
 * Separates Academic Fees, Hostel Charges (excluded), and Late Fines (100% refundable),
 * and tallies amounts across all receipt pages by semester.
 */
export function parseBcrecReceipt(input, branchGroup = 'GROUP_A', options = {}) {
  const lines = Array.isArray(input) ? input : String(input || '').split(/\r?\n/);
  const fullText = lines.join('\n');

  if (!RECEIPT_HEADER_RE.test(fullText) || !/B\.?\s*C\.?\s*ROY/i.test(fullText)) {
    throw new Error('Not a valid Dr. B.C. Roy Engineering College Money Receipt.');
  }

  const receiptChunks = [];
  let currentChunk = [];
  for (const line of lines) {
    if (RECEIPT_HEADER_RE.test(line) && currentChunk.some((l) => l.trim().length > 0)) {
      receiptChunks.push(currentChunk);
      currentChunk = [line];
    } else {
      currentChunk.push(line);
    }
  }
  if (currentChunk.some((l) => l.trim().length > 0)) {
    receiptChunks.push(currentChunk);
  }

  const parsedChunks = receiptChunks.map((chunk) =>
    parseSingleReceiptChunk(chunk, branchGroup, options)
  );

  if (parsedChunks.length === 1) {
    const single = parsedChunks[0];
    return {
      receiptNo: single.receiptNo,
      collegeRoll: single.collegeRoll,
      universityRoll: single.universityRoll,
      startSem: single.startSem,
      endSem: single.endSem,
      isCombined: single.isCombined,
      receiptCount: 1,
      isTfw: single.isTfw,
      sem: single.allocations[0].sem,
      academicPaid: single.allocations[0].academicPaid,
      finePaid: single.finePaid,
      arrearPaid: single.arrearPaid,
      totalAcademicOnReceipt: single.academicPaid,
      hostelExcluded: single.hostelExcluded,
      receiptTotal: single.receiptTotal,
      status: single.allocations[0].status,
      allocations: single.allocations,
      items: single.items,
    };
  }

  const collegeRolls = [...new Set(parsedChunks.map((c) => c.collegeRoll).filter(Boolean))];
  if (collegeRolls.length > 1) {
    throw new Error(
      `Multiple different College Roll Numbers found across receipt pages (${collegeRolls.join(', ')}).`
    );
  }

  const totalAcademic = parsedChunks.reduce((s, c) => s + c.academicPaid, 0);
  const anyTuition = parsedChunks.some((c) => c.hasTuition);
  const effectiveIsTfw =
    typeof options.isTfw === 'boolean' ? options.isTfw : totalAcademic > 0 && !anyTuition;

  const bySem = new Map();
  for (const chunk of parsedChunks) {
    for (const alloc of chunk.allocations) {
      const existing = bySem.get(alloc.sem) || {
        sem: alloc.sem,
        academicPaid: 0,
        finePaid: 0,
        arrearPaid: 0,
      };
      existing.academicPaid += alloc.academicPaid;
      existing.finePaid += alloc.finePaid;
      existing.arrearPaid += alloc.arrearPaid;
      bySem.set(alloc.sem, existing);
    }
  }

  const allocations = Array.from(bySem.values())
    .sort((a, b) => a.sem - b.sem)
    .map((entry) => {
      const master = getMasterForSem(
        branchGroup,
        entry.sem,
        effectiveIsTfw,
        options.customFees || null
      );
      const status =
        entry.academicPaid <= master.original
          ? PAYMENT_STATUS.PAID_ORIGINAL
          : PAYMENT_STATUS.PAID_REVISED;
      return {
        sem: entry.sem,
        status,
        academicPaid: entry.academicPaid,
        finePaid: entry.finePaid,
        arrearPaid: entry.arrearPaid,
      };
    });

  const receiptNos = [...new Set(parsedChunks.map((c) => c.receiptNo).filter(Boolean))];
  const uniRolls = [...new Set(parsedChunks.map((c) => c.universityRoll).filter(Boolean))];

  return {
    receiptNo: receiptNos.join(', '),
    collegeRoll: collegeRolls[0] || '',
    universityRoll: uniRolls[0] || '',
    startSem: Math.min(...parsedChunks.map((c) => c.startSem)),
    endSem: Math.max(...parsedChunks.map((c) => c.endSem)),
    isCombined: allocations.length > 1 || parsedChunks.some((c) => c.isCombined),
    receiptCount: parsedChunks.length,
    isTfw: effectiveIsTfw,
    sem: allocations[0].sem,
    academicPaid: allocations[0].academicPaid,
    finePaid: parsedChunks.reduce((s, c) => s + c.finePaid, 0),
    arrearPaid: parsedChunks.reduce((s, c) => s + c.arrearPaid, 0),
    totalAcademicOnReceipt: totalAcademic,
    hostelExcluded: parsedChunks.reduce((s, c) => s + c.hostelExcluded, 0),
    receiptTotal: parsedChunks.reduce((s, c) => s + c.receiptTotal, 0),
    status: allocations[0].status,
    allocations,
    items: parsedChunks.flatMap((c) => c.items),
  };
}
