import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { STREAM_GROUPS, formatDepartmentAbbrev } from '../constants/feeTables.js';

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

  const hasCashRefund = Number(summary.netCashRefundDue || 0) > 0;
  const remainingPayable = Number(summary.remainingSeventhSemPayable || 0);

  let y = 15;

  // Formal Submission Header (Printer-friendly, no third-party branding)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text(
    hasCashRefund
      ? 'STATEMENT OF EXCESS FEE REFUND & SEMESTER ADJUSTMENT'
      : 'STATEMENT OF EXCESS FEE ADJUSTMENT & PORTAL SETTLEMENT',
    margin,
    y
  );

  y += 5.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Dr. B.C. Roy Engineering College, Durgapur · B.Tech 2023–2027 Batch', margin, y);

  y += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(30, 30, 30);
  doc.text(
    'Pursuant to Hon\'ble Supreme Court Judgment in Civil Appeal @ SLP (C) No. 13237 of 2026 (2026 INSC 1120, dated 14.10.2026)',
    margin,
    y
  );
  y += 4;
  doc.text(
    'and Hon\'ble Calcutta High Court Division Bench Order in MAT 268/2026 (dated 23.03.2026).',
    margin,
    y
  );

  y += 4;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.5);
  doc.line(margin, y, pageW - margin, y);

  // Student Dossier (2-column grid)
  y += 7;
  const isTfw = Boolean(summary?.isTfw ?? existingClaim?.isTfw);
  const hasCustomFees = Boolean(summary?.hasCustomFees ?? existingClaim?.hasCustomFees);
  const col2X = margin + contentW / 2 + 2;
  const rows = [
    ['Name:', studentName, 'Department:', dept],
    ['College Roll:', String(colRoll), 'University Roll:', String(uniRoll)],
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

  doc.setFontSize(9);
  for (const [l1, v1, l2, v2] of rows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text(l1, margin, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(String(v1).slice(0, 40), margin + 25, y);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 60, 60);
    doc.text(l2, col2X, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(0, 0, 0);
    doc.text(String(v2).slice(0, 40), col2X + 29, y);
    y += 6;
  }

  y += 2;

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
      fontSize: 8.5,
      cellPadding: 2.8,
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

  y = doc.lastAutoTable.finalY + 7;

  // Settlement Summary: Full-width emphasized outline card + 2 breakdown cards below (B&W printer-friendly)
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.6);
  doc.rect(margin, y, contentW, 17, 'S');
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('TOTAL EXCESS AMOUNT (2ND–8TH SEM)', margin + 4, y + 5.5);
  doc.setFontSize(13);
  doc.text(rs(summary.grossRefundable), margin + 4, y + 12.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(50, 50, 50);
  doc.text(
    'Includes fines & arrears; to be adjusted against next unpaid sem with remainder refunded.',
    pageW - margin - 4,
    y + 12,
    { align: 'right' }
  );

  y += 19.5;
  const halfW = (contentW - 4) / 2;
  doc.setLineWidth(0.3);

  // Left Card: Next Sem Adjustment
  doc.setDrawColor(80, 80, 80);
  doc.rect(margin, y, halfW, 17, 'S');
  doc.setTextColor(60, 60, 60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  const adjLabel = summary.adjustedSem
    ? `${summary.adjustedSem}th Sem Fee Adjustment`
    : 'Next Sem Adjustment';
  doc.text(adjLabel, margin + 4, y + 5.5);
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(11.5);
  doc.text(
    summary.adjustedSem ? rs(summary.adjustedForSeventhSem) : 'Rs. 0 (All Sems Paid)',
    margin + 4,
    y + 12.5
  );

  // Right Card: Net Remainder Eligible OR Portal Balance / Settlement Status
  const rightX = margin + halfW + 4;
  doc.setDrawColor(80, 80, 80);
  doc.rect(rightX, y, halfW, 17, 'S');
  doc.setTextColor(60, 60, 60);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  if (hasCashRefund) {
    doc.text('Net Remainder Eligible for Refund / Further Adjustment', rightX + 4, y + 5.5);
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(11.5);
    doc.text(rs(summary.netCashRefundDue), rightX + 4, y + 12.5);
  } else if (remainingPayable > 0) {
    doc.text(
      `Remaining ${summary.adjustedSem ? `${summary.adjustedSem}th Sem ` : ''}Payable on Portal`,
      rightX + 4,
      y + 5.5
    );
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(11.5);
    doc.text(rs(remainingPayable), rightX + 4, y + 12.5);
  } else {
    doc.text('College Portal Settlement Status', rightX + 4, y + 5.5);
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(10.5);
    doc.text('Settled (Nil Refund / Nil Dues)', rightX + 4, y + 12.5);
  }

  y += 23;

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

    y += bankBoxH + 6;
  }

  // Declaration / Application Body
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 30, 30);
  let declText;
  if (hasCashRefund) {
    declText =
      'Declaration: I hereby request the College Accounts Department to verify the above semester-wise academic fee details against my enclosed/official fee receipts and process the applicable adjustment/refund pursuant to Hon\'ble Supreme Court Judgment 2026 INSC 1120 and Hon\'ble Calcutta High Court Order in MAT 268/2026.';
  } else if (remainingPayable > 0) {
    const semLabel = summary.adjustedSem ? `${summary.adjustedSem}th Semester` : 'next unpaid semester';
    declText = `Application / Request: I hereby request the College Accounts Department to verify the above semester-wise academic fee details against my enclosed/official fee receipts, adjust the excess amount of ${rs(summary.grossRefundable)} towards my ${semLabel} fee, and update the college fee portal to reflect the remaining payable balance of ${rs(remainingPayable)} so that I may complete the payment, pursuant to Hon'ble Supreme Court Judgment 2026 INSC 1120 and Hon'ble Calcutta High Court Order in MAT 268/2026.`;
  } else if (summary.adjustedSem) {
    declText = `Application / Request: I hereby request the College Accounts Department to verify the above semester-wise academic fee details against my enclosed/official fee receipts, adjust the excess amount of ${rs(summary.grossRefundable)} against my ${summary.adjustedSem}th Semester fee, and update my ${summary.adjustedSem}th Semester fee status on the college portal as Fully Settled (Nil Balance), pursuant to Hon'ble Supreme Court Judgment 2026 INSC 1120 and Hon'ble Calcutta High Court Order in MAT 268/2026.`;
  } else {
    declText =
      'Application / Request: I hereby request the College Accounts Department to verify the above semester-wise academic fee details against my enclosed/official fee receipts and update my fee ledger on the college portal as Fully Settled (No Pending Dues / Nil Refund), pursuant to Hon\'ble Supreme Court Judgment 2026 INSC 1120 and Hon\'ble Calcutta High Court Order in MAT 268/2026.';
  }
  const decl = doc.splitTextToSize(declText, contentW);
  doc.text(decl, margin, y);

  // Signature Block: Student Signature on left, blank Date dash on right
  const sigY = Math.max(y + 22, 252);
  doc.setDrawColor(80, 80, 80);
  doc.line(margin, sigY - 8, pageW - margin, sigY - 8);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(0, 0, 0);
  doc.text(`Submitted by: ${studentName}`, margin, sigY);

  doc.setFont('helvetica', 'normal');
  doc.text('Signature: ________________________', margin, sigY + 11);
  doc.text('Date: ________________________', pageW - margin, sigY + 11, {
    align: 'right',
  });

  const fileRoll = uniRoll !== '-' ? uniRoll : colRoll !== '-' ? colRoll : 'Statement';
  return { doc, filename: `Fee-Refund-Statement-${fileRoll}.pdf` };
}

export function downloadOfficialClaimPdf(params) {
  const { doc, filename } = buildOfficialClaimPdfDoc(params);
  doc.save(filename);
}
