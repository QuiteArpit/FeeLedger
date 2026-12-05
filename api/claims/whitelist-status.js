import {
  findCustomFeeEntry,
  findReceiptBypassEntry,
  findWhitelistEntry,
  getAdminServices,
  loadPetitionerByUid,
  verifyBearerToken,
} from '../_lib/firebaseAdmin.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const decoded = await verifyBearerToken(req);
    const { db } = getAdminServices();
    const userRecord = await loadPetitionerByUid(db, decoded.uid, decoded.email);
    const email =
      userRecord?.email ||
      userRecord?.Email ||
      userRecord?.['Contact Email'] ||
      userRecord?.authEmail ||
      decoded.email ||
      '';

    const lookup = { uid: decoded.uid, docId: userRecord?.id, email };
    const [entry, bypassEntry, customFeeEntry] = await Promise.all([
      findWhitelistEntry(db, lookup),
      typeof findReceiptBypassEntry === 'function' ? findReceiptBypassEntry(db, lookup) : null,
      typeof findCustomFeeEntry === 'function' ? findCustomFeeEntry(db, lookup) : null,
    ]);

    return res.status(200).json({
      whitelisted: Boolean(entry),
      entry: entry ? { reason: entry.reason || '', whitelistedAt: entry.whitelistedAt || '' } : null,
      receiptBypass: Boolean(bypassEntry),
      receiptBypassEntry: bypassEntry
        ? { reason: bypassEntry.reason || '', addedAt: bypassEntry.addedAt || '' }
        : null,
      customFeeProfile: customFeeEntry
        ? {
            waiverPct: Number(customFeeEntry.waiverPct) || 0,
            fromSem: Number(customFeeEntry.fromSem) || 2,
            flatDiscount: Number(customFeeEntry.flatDiscount) || 0,
            discountScope: customFeeEntry.discountScope || 'BOTH',
            semOverrides: customFeeEntry.semOverrides || {},
            note: customFeeEntry.note || '',
          }
        : null,
    });
  } catch (err) {
    return res.status(401).json({ error: err.message || 'Unauthorized' });
  }
}
