import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { STREAM_GROUPS, formatDepartmentAbbrev } from '../constants/feeTables.js';
import { formatDateDdMmYyyy } from './dateFormat.js';

const rs = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`;

/**
 * Generates and downloads a printer-friendly, black-and-white A4 Statement of Excess Fees
 * for submission to the College Accounts Department (no third-party branding or heavy fills).
 */
export function buildOfficialClaimPdfDoc({ petitioner, summary, existingClaim, bank }) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 14;
  const contentW = pageW - margin * 2;

  const studentName = petitioner.fullName || petitioner.name || 'Petitioner';
  const uniRoll = petitioner.universityRoll || petitioner.rollNo || '-';
  const colRoll = petitioner.collegeRoll || '-';
  const dept = formatDepartmentAbbrev(petitioner.department || petitioner.dept || petitioner.branch || '-');
  const phone = petitioner.phone || petitioner.contactNo || petitioner.mobile || '-';
  const email = petitioner.email || '-';
  const petitionGroup =
    petitioner.petitionGroup ||
    petitioner.group ||
    petitioner.phase ||
    petitioner.petitionNumber ||
    petitioner.collectionName ||
    '-';
  const caseSerial = petitioner.caseSerialNumber || petitioner.serialNumber || '-';
  const collegeName =
    petitioner.collegeName ||
    existingClaim?.collegeName ||
    petitioner.college ||
    '-';
  const studentAddress =
    petitioner.address ||
    petitioner.Address ||
    petitioner.addressDetails?.full ||
    petitioner.addressDetails?.street ||
    existingClaim?.address ||
    '-';
  const dob =
    formatDateDdMmYyyy(
      petitioner.dob ||
        petitioner['Date of Birth'] ||
        petitioner.dateOfBirth ||
        existingClaim?.dob
    ) || '-';
  const dateOfAdmission =
    formatDateDdMmYyyy(
      petitioner.dateOfAdmission ||
        petitioner.admissionDate ||
        petitioner['Date of Admission'] ||
        existingClaim?.dateOfAdmission
    ) || '-';

  const hasCashRefund = Number(summary.netCashRefundDue || 0) > 0;
  const remainingPayable = Number(summary.remainingSeventhSemPayable || 0);

  let y = 13;

  // Formal Submission Header (Printer-friendly, no third-party branding)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(0, 0, 0);
  doc.text(
    hasCashRefund
      ? 'STATEMENT OF EXCESS FEE REFUND & SEMESTER ADJUSTMENT'
      : 'STATEMENT OF EXCESS FEE ADJUSTMENT & PORTAL SETTLEMENT',
    margin,
    y
  );

  y += 4.8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('B.Tech 2023–2027 Batch', margin, y);

  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 30, 30);
  doc.text(
    'Pursuant to Hon\'ble Supreme Court Judgment in Civil Appeal @ SLP (C) No. 13237 of 2026 (2026 INSC 1120, dated 14.10.2026)',
    margin,
    y
  );
  y += 3.8;
  doc.text(
    'and Hon\'ble Calcutta High Court Division Bench Order in MAT 268/2026 (dated 23.03.2026).',
    margin,
    y
  );

  y += 3.2;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(margin, y, pageW - margin, y);

  // Student Dossier (2-column grid)
  y += 5.5;
  const isTfw = Boolean(summary?.isTfw ?? existingClaim?.isTfw);
  const hasCustomFees = Boolean(summary?.hasCustomFees ?? existingClaim?.hasCustomFees);
  const col2X = margin + contentW / 2 + 2;
  const rows = [
    ['Name:', studentName, 'Department:', dept],
    ['College Roll:', String(colRoll), 'University Roll:', String(uniRoll)],
    ['DOB:', String(dob), 'Date of Admission:', String(dateOfAdmission)],
    ['Email:', email, 'Phone:', String(phone)],
    [
      'Fee Stream:',
      `${STREAM_GROUPS[summary.branchGroup]?.label || summary.branchGroup}${
        isTfw ? ' (TFW)' : hasCustomFees ? ' (Custom Concession)' : ''
      }`,
      'Petition / Group:',
      `${petitionGroup}${caseSerial !== '-' ? ` (#${caseSerial})` : ''}`,
    ],
  ];

  const leftColValX = margin + 27;
  const leftColMaxW = col2X - leftColValX - 3;
  const rightColValX = col2X + 31;
  const rightColMaxW = pageW - margin - rightColValX;

  doc.setFontSize(9.5);
  for (const [l1, v1, l2, v2] of rows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text(l1, margin, y);
    doc.text(l2, col2X, y);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    const leftLines = doc.splitTextToSize(String(v1 ?? '-'), leftColMaxW);
    const rightLines = doc.splitTextToSize(String(v2 ?? '-'), rightColMaxW);
    doc.text(leftLines, leftColValX, y);
    doc.text(rightLines, rightColValX, y);

    const maxLines = Math.max(leftLines.length, rightLines.length);
    y += maxLines === 1 ? 5.4 : maxLines * 4.2 + 1.5;
  }

  // College Name (left) & Address (right, text-wrapped) on the same row

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(60, 60, 60);
  doc.text('College Name:', margin, y);
  doc.text('Address:', col2X, y);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  const collegeLines = doc.splitTextToSize(String(collegeName || '-'), leftColMaxW);
  const addressLines = doc.splitTextToSize(String(studentAddress || '-'), rightColMaxW);
  doc.text(collegeLines, leftColValX, y);
  doc.text(addressLines, rightColValX, y);

  y += Math.max(collegeLines.length, addressLines.length) * 4.2 + 2.5;

  // Academic Fee Ledger Table (Crisp B&W, no heavy ink fills)
  const totalPaid = summary.breakdown.reduce((s, r) => s + r.actualPaid, 0);
  const totalFine = summary.breakdown.reduce((s, r) => s + r.finePaid, 0);
  const totalArrear = summary.breakdown.reduce((s, r) => s + (r.arrearPaid || 0), 0);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.3,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [80, 80, 80],
      lineWidth: 0.25,
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      lineWidth: 0.35,
    },
    footStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      lineWidth: 0.35,
    },
    head: [['Semester', 'Original Fee', 'Status', 'Actual Paid', 'Late Fine', 'Arrear Paid', 'Excess Amount']],
    body: summary.breakdown.map((r) => [
      `${r.label} · ${r.session}`,
      rs(r.originalFee),
      String(r.status || '').replace('_', ' '),
      rs(r.actualPaid),
      rs(r.finePaid),
      rs(r.arrearPaid || 0),
      rs(r.totalRefundable),
    ]),
    foot: [[
      'Total (2nd - 8th Sem)',
      '',
      '',
      rs(totalPaid),
      rs(totalFine),
      rs(totalArrear),
      rs(summary.grossRefundable),
    ]],
    columnStyles: {
      1: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
  });

  y = doc.lastAutoTable.finalY + 6;

  // Settlement Summary: Full-width emphasized outline card + 2 breakdown cards below (B&W printer-friendly)
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.6);
  doc.rect(margin, y, contentW, 14.5, 'S');
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('TOTAL EXCESS AMOUNT (2ND–8TH SEM)', margin + 4, y + 4.8);
  doc.setFontSize(12);
  doc.text(rs(summary.grossRefundable), margin + 4, y + 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.2);
  doc.setTextColor(50, 50, 50);
  doc.text(
    'Includes fines & arrears; to be adjusted against next unpaid sem with remainder refunded.',
    pageW - margin - 4,
    y + 10.5,
    { align: 'right' }
  );

  y += 16.5;
  const halfW = (contentW - 4) / 2;
  doc.setLineWidth(0.3);

  // Left Card: Next Sem Adjustment
  doc.setDrawColor(80, 80, 80);
  doc.rect(margin, y, halfW, 14.5, 'S');
  doc.setTextColor(60, 60, 60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  const adjLabel = summary.adjustedSem
    ? `${summary.adjustedSem}th Sem Fee Adjustment`
    : 'Next Sem Adjustment';
  doc.text(adjLabel, margin + 4, y + 4.8);
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(11);
  doc.text(
    summary.adjustedSem ? rs(summary.adjustedForSeventhSem) : 'Rs. 0 (All Sems Paid)',
    margin + 4,
    y + 11
  );

  // Right Card: Net Remainder Eligible OR Portal Balance / Settlement Status
  const rightX = margin + halfW + 4;
  doc.setDrawColor(80, 80, 80);
  doc.rect(rightX, y, halfW, 14.5, 'S');
  doc.setTextColor(60, 60, 60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  if (hasCashRefund) {
    doc.text('Net Remainder Eligible for Refund / Further Adjustment', rightX + 4, y + 4.8);
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(11);
    doc.text(rs(summary.netCashRefundDue), rightX + 4, y + 11);
  } else if (remainingPayable > 0) {
    doc.text(
      `Remaining ${summary.adjustedSem ? `${summary.adjustedSem}th Sem ` : ''}Payable on Portal`,
      rightX + 4,
      y + 4.8
    );
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(11);
    doc.text(rs(remainingPayable), rightX + 4, y + 11);
  } else {
    doc.text('College Portal Settlement Status', rightX + 4, y + 4.8);
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(10);
    doc.text('Settled (Nil Refund / Nil Dues)', rightX + 4, y + 11);
  }

  y += 20;

  // Edit Audit Note (if edited)
  if (existingClaim?.wasEdited) {
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text('Discrepancy / Adjustment Note:', margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(existingClaim.editReason || '-').slice(0, 90), margin + 46, y);
    y += 7;
  }

  // Bank Details Box only when a cash refund is due
  if (hasCashRefund) {
    const bankData = existingClaim?.bankDetails || bank || {};
    doc.setFontSize(8.5);
    const leftValX = margin + 33;
    const rightValX = col2X + 24;
    const leftValMaxW = col2X - leftValX - 3;
    const rightValMaxW = pageW - margin - 4 - rightValX;
    const lineStep = 4.0;

    const bRows = [
      ['Account Holder:', bankData.accountName || '-', 'Account Type:', bankData.accountType || '-'],
      ['Account Number:', bankData.accountNumber || '-', 'IFSC Code:', bankData.ifsc || '-'],
      ['Bank Name:', bankData.bankName || '-', 'Branch:', bankData.branch || '-'],
    ].map(([bl1, bv1, bl2, bv2]) => {
      doc.setFont('helvetica', 'bold');
      const lines1 = doc.splitTextToSize(String(bv1), leftValMaxW);
      const lines2 = doc.splitTextToSize(String(bv2), rightValMaxW);
      const rowH = Math.max(lines1.length, lines2.length) * lineStep + 1.5;
      return { bl1, lines1, bl2, lines2, rowH };
    });

    const bankBoxH = 11.5 + bRows.reduce((s, r) => s + r.rowH, 0) + 1.5;
    doc.setDrawColor(80, 80, 80);
    doc.setLineWidth(0.3);
    doc.rect(margin, y, contentW, bankBoxH, 'S');
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text('BANK ACCOUNT DETAILS FOR REFUND DISBURSEMENT', margin + 4, y + 6);

    doc.setFontSize(8.5);
    let by = y + 12;
    for (const { bl1, lines1, bl2, lines2, rowH } of bRows) {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(60, 60, 60);
      doc.text(bl1, margin + 4, by);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(lines1, leftValX, by);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(60, 60, 60);
      doc.text(bl2, col2X, by);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(0, 0, 0);
      doc.text(lines2, rightValX, by);
      by += rowH;
    }

    y += bankBoxH + 7;
  } else {
    y += 2;
  }

  // Declaration / Application Body (Bold heading, justified body, one-line space after above box)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  doc.text('Declaration:', margin, y);
  y += 4.3;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 30, 30);
  const formalDeclaration =
    'I hereby declare that this statement is true, correct, and accurate to the best of my knowledge and belief.';
  let declText;
  if (hasCashRefund) {
    declText = `${formalDeclaration} I further request the College Accounts Department to verify the above semester-wise academic fee details against my enclosed/official fee receipts and process the applicable adjustment/refund pursuant to Hon'ble Supreme Court Judgment 2026 INSC 1120 and Hon'ble Calcutta High Court Order in MAT 268/2026.`;
  } else if (remainingPayable > 0) {
    const semLabel = summary.adjustedSem ? `${summary.adjustedSem}th Semester` : 'next unpaid semester';
    declText = `${formalDeclaration} I further request the College Accounts Department to verify the above semester-wise academic fee details against my enclosed/official fee receipts, adjust the excess amount of ${rs(summary.grossRefundable)} towards my ${semLabel} fee, and update the college fee portal to reflect the remaining payable balance of ${rs(remainingPayable)} so that I may complete the payment, pursuant to Hon'ble Supreme Court Judgment 2026 INSC 1120 and Hon'ble Calcutta High Court Order in MAT 268/2026.`;
  } else if (summary.adjustedSem) {
    declText = `${formalDeclaration} I further request the College Accounts Department to verify the above semester-wise academic fee details against my enclosed/official fee receipts, adjust the excess amount of ${rs(summary.grossRefundable)} against my ${summary.adjustedSem}th Semester fee, and update my ${summary.adjustedSem}th Semester fee status on the college portal as Fully Settled (Nil Balance), pursuant to Hon'ble Supreme Court Judgment 2026 INSC 1120 and Hon'ble Calcutta High Court Order in MAT 268/2026.`;
  } else {
    declText = `${formalDeclaration} I further request the College Accounts Department to verify the above semester-wise academic fee details against my enclosed/official fee receipts and update my fee ledger on the college portal as Fully Settled (No Pending Dues / Nil Refund), pursuant to Hon'ble Supreme Court Judgment 2026 INSC 1120 and Hon'ble Calcutta High Court Order in MAT 268/2026.`;
  }
  const declLines = doc.splitTextToSize(declText, contentW);
  const declHeight = declLines.length * 3.6;
  doc.text(declText, margin, y, { maxWidth: contentW, align: 'justify' });

  // Signature Block: tight, clean spacing right below declaration
  const sigDividerY = y + declHeight + 4.5;
  const sigY = sigDividerY + 5.5;
  doc.setDrawColor(80, 80, 80);
  doc.line(margin, sigDividerY, pageW - margin, sigDividerY);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text(`Submitted by: ${studentName}`, margin, sigY);

  doc.setFont('helvetica', 'normal');
  doc.text('Signature: ________________________', margin, sigY + 8.5);
  doc.text('Date: ________________________', pageW - margin, sigY + 8.5, {
    align: 'right',
  });
  doc.text('Place: ____________________________', margin, sigY + 16.5);

  const fileRoll = uniRoll !== '-' ? uniRoll : colRoll !== '-' ? colRoll : 'Statement';
  return { doc, filename: `Fee-Refund-Statement-${fileRoll}.pdf` };
}

export function downloadOfficialClaimPdf(params) {
  const { doc, filename } = buildOfficialClaimPdfDoc(params);
  doc.save(filename);
}

/**
 * Generates an anonymized, court-presentable, auditable consolidated PDF ledger:
 * - No student names or association branding
 * - Page 1: Grand totals + Department-wise summary table
 * - Subsequent pages: Department-wise itemized schedules showing University/College Roll,
 *   Category, Total Paid, Academic Excess, Late Fine, Arrear, and Total Gross Excess (no adjustments).
 */
const GROUPING_META = {
  DEPARTMENT: {
    summaryHeading: 'DEPARTMENT-WISE SUMMARY (EXCLUDING ADJUSTMENTS)',
    colLabel: 'Department',
    includeDeptInSchedule: false,
    getKey: (c, dept, category) => dept,
  },
  PHASE: {
    summaryHeading: 'WPA / PETITION PHASE-WISE SUMMARY (EXCLUDING ADJUSTMENTS)',
    colLabel: 'WPA / Petition Phase',
    includeDeptInSchedule: true,
    getKey: (c) => String(c.petitionGroup || c.group || c.phase || 'Unassigned'),
  },
  DEPT_CATEGORY: {
    summaryHeading: 'DEPARTMENT & FEE CATEGORY SUMMARY (EXCLUDING ADJUSTMENTS)',
    colLabel: 'Department · Category',
    includeDeptInSchedule: false,
    getKey: (c, dept, category) => `${dept} · ${category}`,
  },
  CATEGORY: {
    summaryHeading: 'FEE CATEGORY-WISE SUMMARY (EXCLUDING ADJUSTMENTS)',
    colLabel: 'Fee Category',
    includeDeptInSchedule: true,
    getKey: (c, dept, category) => category,
  },
};

export function buildCourtLedgerPdfDoc(claims = [], options = {}) {
  const groupBy = GROUPING_META[options.groupBy] ? options.groupBy : 'DEPARTMENT';
  const meta = GROUPING_META[groupBy];

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;

  const groupMap = new Map();
  let grandCount = 0;
  let grandPaid = 0;
  let grandFeeExcess = 0;
  let grandFine = 0;
  let grandArrear = 0;
  let grandGross = 0;

  for (const c of claims) {
    const dept = formatDepartmentAbbrev(c.department || c.branchGroup || 'Unassigned');
    const breakdown = Array.isArray(c.breakdown) ? c.breakdown : [];
    const totalPaid = breakdown.reduce((s, b) => s + Number(b?.actualPaid || 0), 0);
    const feeExcess = breakdown.reduce((s, b) => s + Number(b?.feeExcess || 0), 0);
    const finePaid = breakdown.reduce((s, b) => s + Number(b?.finePaid || 0), 0);
    const arrearPaid = breakdown.reduce((s, b) => s + Number(b?.arrearPaid || 0), 0);
    const gross = Number(c.grossRefundable ?? feeExcess + finePaid + arrearPaid);
    const category = c.isTfw ? 'TFW' : c.hasCustomFees ? 'Concession' : 'Regular';
    const key = meta.getKey(c, dept, category);

    const row = {
      universityRoll: String(c.universityRoll || c.rollNo || '-'),
      collegeRoll: String(c.collegeRoll || '-'),
      dept,
      category,
      totalPaid,
      feeExcess,
      finePaid,
      arrearPaid,
      gross,
    };

    if (!groupMap.has(key)) {
      groupMap.set(key, {
        label: key,
        rows: [],
        totalPaid: 0,
        feeExcess: 0,
        finePaid: 0,
        arrearPaid: 0,
        gross: 0,
      });
    }
    const g = groupMap.get(key);
    g.rows.push(row);
    g.totalPaid += totalPaid;
    g.feeExcess += feeExcess;
    g.finePaid += finePaid;
    g.arrearPaid += arrearPaid;
    g.gross += gross;

    grandCount += 1;
    grandPaid += totalPaid;
    grandFeeExcess += feeExcess;
    grandFine += finePaid;
    grandArrear += arrearPaid;
    grandGross += gross;
  }

  const groups = Array.from(groupMap.values()).sort((a, b) =>
    a.label.localeCompare(b.label, undefined, { numeric: true })
  );
  for (const g of groups) {
    g.rows.sort((a, b) =>
      a.universityRoll.localeCompare(b.universityRoll, undefined, { numeric: true })
    );
  }

  // Page 1 Header (Strictly neutral, no association or student names)
  let y = 15;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(0, 0, 0);
  doc.text('CONSOLIDATED STATEMENT OF EXCESS ACADEMIC FEES & LATE FINES', margin, y);

  y += 5.5;
  doc.setFontSize(9.5);
  doc.text('Dr. B.C. Roy Engineering College, Durgapur · B.Tech 2023–2027 Cohort', margin, y);

  y += 4.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(40, 40, 40);
  doc.text(
    'Pursuant to Hon\'ble Supreme Court Judgment 2026 INSC 1120 (14.10.2026) & Hon\'ble Calcutta High Court Order in MAT 268/2026 (23.03.2026)',
    margin,
    y
  );

  y += 4;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(margin, y, pageW - margin, y);

  // Page 1 Summary Cards (4 KPI boxes in 2x2 grid)
  y += 6;
  const halfW = (contentW - 4) / 2;
  const kpis = [
    ['TOTAL VERIFIED CLAIMANTS', `${grandCount} Students`, margin, y],
    ['TOTAL GROSS EXCESS WITH COLLEGE', rs(grandGross), margin + halfW + 4, y],
    ['TOTAL ACADEMIC FEE EXCESS', rs(grandFeeExcess), margin, y + 19],
    ['TOTAL LATE FINE & ARREAR COLLECTED', rs(grandFine + grandArrear), margin + halfW + 4, y + 19],
  ];
  for (const [label, val, x, ky] of kpis) {
    doc.setDrawColor(60, 60, 60);
    doc.setLineWidth(0.35);
    doc.rect(x, ky, halfW, 16, 'S');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(70, 70, 70);
    doc.text(label, x + 3.5, ky + 5.5);
    doc.setFontSize(11.5);
    doc.setTextColor(0, 0, 0);
    doc.text(val, x + 3.5, ky + 12.5);
  }

  y += 41;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);
  doc.text(meta.summaryHeading, margin, y);

  autoTable(doc, {
    startY: y + 2.5,
    margin: { left: margin, right: margin },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: 8.5,
      cellPadding: 2.6,
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [80, 80, 80],
      lineWidth: 0.25,
    },
    headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.35 },
    footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.35 },
    head: [[meta.colLabel, 'Students', 'Total Paid', 'Academic Excess', 'Late Fine', 'Arrear', 'Gross Excess']],
    body: groups.map((g) => [
      g.label,
      String(g.rows.length),
      rs(g.totalPaid),
      rs(g.feeExcess),
      rs(g.finePaid),
      rs(g.arrearPaid),
      rs(g.gross),
    ]),
    foot: [[
      'GRAND TOTAL',
      String(grandCount),
      rs(grandPaid),
      rs(grandFeeExcess),
      rs(grandFine),
      rs(grandArrear),
      rs(grandGross),
    ]],
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
  });

  // Subsequent Pages: Categorized itemized schedules
  if (groups.length > 0) {
    doc.addPage();
    let cy = 15;

    for (let idx = 0; idx < groups.length; idx++) {
      const g = groups[idx];
      if (idx > 0 && cy > pageH - 48) {
        doc.addPage();
        cy = 15;
      }

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(0, 0, 0);
      doc.text(
        `Schedule ${idx + 1}: ${g.label} (${g.rows.length} Students · Gross Excess: ${rs(g.gross)})`,
        margin,
        cy
      );

      const schedHead = meta.includeDeptInSchedule
        ? ['S.No.', 'University Roll', 'College Roll', 'Department', 'Category', 'Total Paid', 'Academic Excess', 'Late Fine', 'Arrear', 'Gross Excess']
        : ['S.No.', 'University Roll', 'College Roll', 'Category', 'Total Paid', 'Academic Excess', 'Late Fine', 'Arrear', 'Gross Excess'];

      const schedBody = g.rows.map((r, rIdx) =>
        meta.includeDeptInSchedule
          ? [String(rIdx + 1), r.universityRoll, r.collegeRoll, r.dept, r.category, rs(r.totalPaid), rs(r.feeExcess), rs(r.finePaid), rs(r.arrearPaid), rs(r.gross)]
          : [String(rIdx + 1), r.universityRoll, r.collegeRoll, r.category, rs(r.totalPaid), rs(r.feeExcess), rs(r.finePaid), rs(r.arrearPaid), rs(r.gross)]
      );

      const schedFoot = meta.includeDeptInSchedule
        ? [['', 'Subtotal', `${g.rows.length} Records`, '', '', rs(g.totalPaid), rs(g.feeExcess), rs(g.finePaid), rs(g.arrearPaid), rs(g.gross)]]
        : [['', 'Subtotal', `${g.rows.length} Records`, '', rs(g.totalPaid), rs(g.feeExcess), rs(g.finePaid), rs(g.arrearPaid), rs(g.gross)]];

      const numColStart = meta.includeDeptInSchedule ? 5 : 4;
      const schedColStyles = {
        0: { halign: 'center', cellWidth: 10 },
        [numColStart]: { halign: 'right' },
        [numColStart + 1]: { halign: 'right' },
        [numColStart + 2]: { halign: 'right' },
        [numColStart + 3]: { halign: 'right' },
        [numColStart + 4]: { halign: 'right', fontStyle: 'bold' },
      };

      autoTable(doc, {
        startY: cy + 2.5,
        margin: { left: margin, right: margin, bottom: 16 },
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: meta.includeDeptInSchedule ? 7.5 : 8,
          cellPadding: 2.1,
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          lineColor: [90, 90, 90],
          lineWidth: 0.22,
        },
        headStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.3 },
        footStyles: { fillColor: [245, 245, 245], textColor: [0, 0, 0], fontStyle: 'bold', lineWidth: 0.3 },
        head: [schedHead],
        body: schedBody,
        foot: schedFoot,
        columnStyles: schedColStyles,
      });

      cy = doc.lastAutoTable.finalY + 9;
    }
  }

  // Auditable page footer (no association or personal names)
  const totalPages = doc.getNumberOfPages();
  const dateStr = new Date().toLocaleDateString('en-IN');
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(90, 90, 90);
    doc.text(`Auditable Fee & Fine Excess Ledger · Generated ${dateStr}`, margin, pageH - 8);
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 8, { align: 'right' });
  }

  return {
    doc,
    filename: `Court-Excess-Fee-Ledger-${new Date().toISOString().slice(0, 10)}.pdf`,
  };
}

export function downloadAdminCourtLedgerPdf(claims, options = {}) {
  const { doc, filename } = buildCourtLedgerPdfDoc(claims, options);
  doc.save(filename);
}
