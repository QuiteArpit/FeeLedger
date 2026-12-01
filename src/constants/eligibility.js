const ROMAN_MAP = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

function phaseSortKey(name = '') {
  const s = String(name).trim().toLowerCase();
  const numMatch = s.match(/(\d+)/);
  if (numMatch) return Number(numMatch[1]);
  const romanMatch = s.match(/\b(x|ix|viii|vii|vi|v|iv|iii|ii|i)\b/);
  if (romanMatch) return ROMAN_MAP[romanMatch[1]] || 999;
  return 999;
}

/**
 * Pure eligibility evaluator (shared by client & Vercel Node API).
 * Mirrors portal/client.js _getFinancialDetailsImpl().
 */
export function evaluatePetitionerEligibility(userRecord) {
  if (!userRecord) {
    return {
      eligible: false,
      netDue: 0,
      totalRequired: 0,
      totalPaid: 0,
      phases: [],
      reason: 'Petitioner record not found.',
    };
  }

  const realCollections = {};
  if (userRecord.collections && typeof userRecord.collections === 'object') {
    for (const [key, val] of Object.entries(userRecord.collections)) {
      if (!key.startsWith('_')) realCollections[key] = val;
    }
  }

  let totalRequired = 0;
  let totalPaid = 0;
  let totalDiscount = 0;
  const phases = [];

  for (const [collName, data] of Object.entries(realCollections)) {
    let collPaid = 0;
    let collDiscount = 0;

    if (data && Array.isArray(data.installments)) {
      for (const inst of data.installments) {
        const p = Number(inst.amountPaid) || Number(inst.amount) || 0;
        const d = Number(inst.discount) || 0;
        const st = String(inst.status || 'success').toLowerCase();
        const isWaiver = d > 0 && p === 0;
        if (['rejected', 'failed', 'deleted'].includes(st)) continue;
        if (['pending', 'unverified'].includes(st) && !isWaiver) continue;
        const effectiveP = d > 0 && p < d ? p + d : p;
        collPaid += effectiveP;
        collDiscount += d;
      }
    }

    const hasSummary = data?.summary && data.summary.totalRequired !== undefined;
    const collRequired = hasSummary
      ? Number(data.summary.totalRequired || 0)
      : Number(data?.requiredAmount || 0);

    const effectivePaid =
      hasSummary && (!data.installments || data.installments.length === 0)
        ? Number(data.summary.totalPaid || 0)
        : collPaid;
    const effectiveDisc =
      hasSummary && (!data.installments || data.installments.length === 0)
        ? Number(data.summary.totalDiscount || 0)
        : collDiscount;

    totalRequired += collRequired;
    totalPaid += effectivePaid;
    totalDiscount += effectiveDisc;

    const phaseDue = Math.max(0, collRequired - (effectivePaid + effectiveDisc));
    phases.push({
      id: collName,
      label: collName.replace(/_/g, ' '),
      required: collRequired,
      paid: effectivePaid + effectiveDisc,
      due: phaseDue,
      cleared: phaseDue <= 0,
    });
  }

  phases.sort((a, b) => {
    const ka = phaseSortKey(a.id);
    const kb = phaseSortKey(b.id);
    if (ka !== kb) return ka - kb;
    return a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: 'base' });
  });

  if (Object.keys(realCollections).length === 0) {
    totalPaid = Number(userRecord.amountPaid || 0);
  }

  let manualFineNet = 0;
  if (Array.isArray(userRecord.fineHistory)) {
    for (const entry of userRecord.fineHistory) {
      const amt = Number(entry.amount) || 0;
      if (entry.type === 'imposed') manualFineNet += amt;
      else if (entry.type === 'removed') manualFineNet -= amt;
    }
  }

  const netDue = Math.max(0, totalRequired - (totalPaid + totalDiscount)) + Math.max(0, manualFineNet);
  const flaggedDefaulter = userRecord.isDefaulter === true || userRecord.is_defaulter === true;
  const eligible = !flaggedDefaulter && netDue <= 0;

  return {
    eligible,
    netDue,
    totalRequired,
    totalPaid: totalPaid + totalDiscount,
    phases,
    reason: flaggedDefaulter
      ? 'Account is marked as a defaulter in the association registry.'
      : netDue > 0
      ? `Pending contribution dues of ₹${netDue.toLocaleString('en-IN')} detected.`
      : null,
  };
}
