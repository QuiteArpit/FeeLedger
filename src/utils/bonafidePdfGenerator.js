import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDepartmentFull, getOriginalBonafideBreakdown } from '../constants/feeTables.js';

const SEM_ORDINAL = {
  2: '2ND',
  3: '3RD',
  4: '4TH',
  5: '5TH',
  6: '6TH',
  7: '7TH',
  8: '8TH',
};

const SEM_SESSION = {
  2: 'JANUARY 2024 - JUNE 2024',
  3: 'JULY 2024 - DECEMBER 2024',
  4: 'JANUARY 2025 - JUNE 2025',
  5: 'JULY 2025 - DECEMBER 2025',
  6: 'JANUARY 2026 - JUNE 2026',
  7: 'JULY 2026 - DECEMBER 2026',
  8: 'JANUARY 2027 - JUNE 2027',
};

const formatRs2 = (n) =>
  Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function loadImageBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to load template asset: ${url}`);
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

export async function loadBonafideAssets() {
  const [header, signStamp, footer] = await Promise.all([
    loadImageBytes('/bonafide/header.png'),
    loadImageBytes('/bonafide/sign-stamp.png'),
    loadImageBytes('/bonafide/footer.png'),
  ]);
  return { header, signStamp, footer };
}

/**
 * Builds the official BCREC Bonafide / Certificate of Expenditure PDF
 * using the Old (Original) fee structure + optional custom fine row.
 */
export function buildBonafidePdfDoc(
  {
    studentName = '',
    parentName = '',
    relation = 'son', // 'son' | 'daughter'
    collegeRoll = '',
    department = '',
    branchGroup = 'GROUP_A',
    sem = 7,
    isTfw = false,
    customFees = null,
    includeFine = false,
    fineLabel = 'LATE FINE',
    fineAmount = 0,
    includeHostel = false,
    hostelMessCharge = 33000,
    hostelSeatRent = 10000,
    hostelFollowingFee = 37500,
    followingSemMode = 'NEW',
    refNo = '',
    dateStr = '',
  },
  assets
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 15;
  const contentW = pageW - margin * 2;

  const cleanName = String(studentName || 'STUDENT NAME').trim().toUpperCase();
  const cleanParent = String(parentName || 'PARENT NAME').trim().toUpperCase();
  const isDaughter = String(relation || '').toLowerCase() === 'daughter';
  const relWord = isDaughter ? 'daughter' : 'son';
  const possPronoun = isDaughter ? 'her' : 'his';
  const s = Math.max(2, Math.min(8, Number(sem) || 7));
  const semLabel = `${SEM_ORDINAL[s] || `${s}TH`} SEMESTER`;
  const sessionLabel = SEM_SESSION[s] || 'JULY 2026 - DECEMBER 2026';
  const deptFull = formatDepartmentFull(department);

  const now = new Date();
  const todayStr = `${String(now.getDate()).padStart(2, '0')}/${String(
    now.getMonth() + 1
  ).padStart(2, '0')}/${now.getFullYear()}`;
  const finalDate = String(dateStr || '').trim() || todayStr;
  const cleanRoll = String(collegeRoll || '').trim();
  const finalRefNo =
    String(refNo || '').trim() || `BCR/BNK/2026-2027/${cleanRoll || '0000000'}`;

  // 1. Official Header Image (aspect ratio 2210 x 400)
  let y = 10;
  if (assets?.header) {
    const headerW = contentW;
    const headerH = headerW * (400 / 2210);
    doc.addImage(assets.header, 'PNG', margin, y, headerW, headerH);
    y += headerH + 6;
  } else {
    y = 42;
  }

  // 2. Ref No. and Date
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(0, 0, 0);
  doc.text(`Ref No. :${finalRefNo}`, margin, y);
  doc.text(`Date :   ${finalDate}`, pageW - margin, y, { align: 'right' });

  // 3. Subject
  y += 8;
  const subText = `Sub : Certificate of expenditure of ${cleanName} for ${semLabel} (${sessionLabel}).`;
  const subLines = doc.splitTextToSize(subText, contentW);
  doc.text(subLines, margin, y);
  y += subLines.length * 4.5 + 5;

  // 4. Certification Body (justified, matching official BCREC spacing e.g. "4 YEAR(")
  const bodyText = `Certified that ${cleanName} ${relWord} of ${cleanParent} is a bonafide student of ${semLabel} of the 4 YEAR(Academic Session : JULY 2023-JUNE 2027) B.Tech course in ${deptFull} department of this college. The statement of ${possPronoun} expenditure for studies for ${semLabel} (${sessionLabel}) is given below:`;
  const bodyLines = doc.splitTextToSize(bodyText, contentW);
  doc.text(bodyText, margin, y, { maxWidth: contentW, align: 'justify' });
  y += bodyLines.length * 4.6 + 5;

  // 5. Old Fee Structure Breakdown Table (tight spacing, unbold Total, right-aligned Amount (Rs.) & Total)
  const { items, total, followingSemFee, followingSemHostelFee } = getOriginalBonafideBreakdown(
    branchGroup,
    s,
    {
      isTfw,
      customFees,
      includeFine,
      fineLabel,
      fineAmount,
      includeHostel,
      hostelMessCharge,
      hostelSeatRent,
      hostelFollowingFee,
      followingSemMode,
    }
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: 'plain',
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: { top: 0.9, right: 1.5, bottom: 0.9, left: 1.5 },
      textColor: [0, 0, 0],
    },
    headStyles: {
      fontStyle: 'bold',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.35, bottom: 0.35, left: 0, right: 0 },
    },
    footStyles: {
      fontStyle: 'normal',
      lineColor: [0, 0, 0],
      lineWidth: { top: 0.35, bottom: 0.35, left: 0, right: 0 },
    },
    head: [['Head', 'Amount (Rs.)']],
    body: items.map((it) => [it.head, formatRs2(it.amount)]),
    foot: [['          Total', formatRs2(total)]],
    columnStyles: {
      0: { halign: 'left' },
      1: { halign: 'right' },
    },
    didParseCell(data) {
      if (data.column.index === 1) {
        data.cell.styles.halign = 'right';
      } else if (data.section === 'head' && data.column.index === 0) {
        data.cell.styles.halign = 'center';
      }
    },
  });

  y = doc.lastAutoTable.finalY + 5.5;

  // 6. Following Semester Section (when sem < 8)
  if (s < 8 && followingSemFee > 0) {
    const nextSemLabel = `${SEM_ORDINAL[s + 1] || `${s + 1}TH`} SEMESTER`;
    const heading = 'TO PAY IN FOLLOWING SEMESTER / YEARS';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(heading, pageW / 2, y, { align: 'center' });
    const hw = doc.getTextWidth(heading);
    doc.setLineWidth(0.35);
    doc.line(pageW / 2 - hw / 2, y + 0.9, pageW / 2 + hw / 2, y + 0.9);

    y += 6.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(nextSemLabel, margin + 2, y);
    if (followingSemHostelFee > 0) {
      doc.text(
        `${formatRs2(followingSemFee)}    +    ${formatRs2(followingSemHostelFee)}`,
        margin + contentW * 0.68,
        y,
        { align: 'center' }
      );
    } else {
      doc.text(formatRs2(followingSemFee), margin + contentW * 0.62, y, { align: 'right' });
    }
    y += 8.5;
  }

  // 7. Computer & Books Note
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('He / She may purchase a computer & books for his / her study and', margin, y);
  y += 4.5;
  doc.text('the total cost may come to 60000/- (approx)', margin, y);
  y += 8;

  // 8. Demand Draft + College Bank Details (Left) & Sign/Stamp (Right)
  const blockStartY = y;
  const leftMaxW = contentW * 0.62;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  const ddLines = doc.splitTextToSize(
    'Please issue a Demand Draft in favour of : DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR, payable at Durgapur',
    leftMaxW
  );
  doc.text(ddLines, margin, y);
  y += ddLines.length * 4.5 + 4;

  const bankRows = [
    ['Account Name', 'DR.B.C.ROY ENGINEERING COLLEGE, DURGAPUR'],
    ['Account Number', '213010100111263'],
    ['Bank Name', 'AXIS BANK LTD'],
    ['IFSC Code', 'UTIB0000213'],
    ['Branch', 'DURGAPUR CITY CENTRE BRANCH'],
  ];
  doc.setFontSize(9);
  for (const [k, v] of bankRows) {
    doc.setFont('helvetica', 'normal');
    doc.text(k, margin, y);
    doc.setFont('helvetica', k === 'Branch' ? 'bold' : 'normal');
    doc.text(v, margin + 35, y);
    y += 5.2;
  }

  // Official Signature & Stamp on Right (aspect ratio 654 x 577)
  if (assets?.signStamp) {
    const signW = 54;
    const signH = signW * (577 / 654);
    const signX = pageW - margin - signW + 2;
    const signY = Math.max(blockStartY - 6, y - signH - 2);
    doc.addImage(assets.signStamp, 'PNG', signX, signY, signW, signH);
  }

  // 9. NB Note (justified)
  y = Math.max(y + 4, blockStartY + 46);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  const nbText =
    'NB : Banks/govt. authorities providing education loan are being requested to provide - Student Name, College Roll No, Stream, Semester Number, UTR Number, payment date, amount to the official mail ID : accounts@bcrec.ac.in (Tel Ph. - 0343 2503985 for further communication)';
  doc.text(nbText, margin, y, { maxWidth: contentW, align: 'justify' });

  // 10. Official Footer Image (aspect ratio 1333 x 60)
  if (assets?.footer) {
    const footerW = 115;
    const footerH = footerW * (60 / 1333);
    doc.addImage(assets.footer, 'PNG', (pageW - footerW) / 2, pageH - 16, footerW, footerH);
  }

  const safeSlug = cleanName.replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'Student';
  const safeRoll = cleanRoll.replace(/[^A-Za-z0-9]+/g, '') || 'Roll';
  return {
    doc,
    filename: `Bonafide-${safeSlug}-${safeRoll}-Sem${s}.pdf`,
  };
}

export async function downloadBonafidePdf(params) {
  const assets = await loadBonafideAssets();
  const { doc, filename } = buildBonafidePdfDoc(params, assets);
  doc.save(filename);
}
